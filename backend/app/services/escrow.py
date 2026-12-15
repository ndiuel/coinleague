"""Solana Devnet USDC escrow integration.

The Anchor program is the authority for token custody and transfers. This module
builds and signs authority transactions (initialize, close entries, settle,
cancel), and verifies participant-submitted transactions (entry payment, prize
claim, refund) directly against confirmed Solana RPC transaction data before the
backend changes any payment or prize state.
"""
from __future__ import annotations

import base64
import calendar
import hashlib
import json
import struct
import time
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP

from flask import current_app

from ..extensions import db
from ..models import BlockchainTransaction, League, LeagueParticipant, PrizeDistribution
from ..utils import ApiError, as_float, iso, utcnow
from . import solana

USDC_DECIMALS = 6
USDC_BASE = 1_000_000

# Canonical Solana Devnet USDC (Circle). The Anchor program hardcodes the same
# mint and rejects every other token mint.
CANONICAL_DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
SYSTEM_PROGRAM_ID = "11111111111111111111111111111111"

LEAGUE_SEED = b"league"
VAULT_SEED = b"vault"
PAYMENT_SEED = b"payment"

PRIZE_SPLITS = {
    "winner_takes_all": [10_000],
    "top_two": [7_000, 3_000],
    "top_three": [6_000, 2_500, 1_500],
}

_DISCRIMINATORS = {
    name: hashlib.sha256(f"global:{name}".encode("utf-8")).digest()[:8]
    for name in (
        "initialize_league",
        "close_entries",
        "pay_entry",
        "settle_league",
        "claim_prize",
        "cancel_league",
        "refund_entry",
    )
}


# --------------------------------------------------------------------- config
def devnet_mode() -> bool:
    return (current_app.config.get("ENTRY_FEE_MODE") or "simulated").strip().lower() == "devnet"


def league_mode(league) -> str:
    rules = league.rules if league is not None else None
    return (rules.entry_fee_mode if rules else "simulated") or "simulated"


def league_requires_escrow(league) -> bool:
    return league_mode(league) == "devnet" and as_float(league.entry_fee_usd) > 0


def program_id_str() -> str:
    value = str(current_app.config.get("SOLANA_ESCROW_PROGRAM_ID") or "").strip()
    if not value:
        raise ApiError("SOLANA_ESCROW_PROGRAM_ID is not configured.", 503, "escrow_not_configured")
    return value


def usdc_mint() -> str:
    value = str(current_app.config.get("SOLANA_USDC_MINT") or CANONICAL_DEVNET_USDC_MINT).strip()
    if value != CANONICAL_DEVNET_USDC_MINT:
        raise ApiError(
            "Configured SOLANA_USDC_MINT is not the canonical Solana Devnet USDC mint.",
            503,
            "invalid_usdc_mint",
        )
    return value


def platform_fee_bps() -> int:
    try:
        value = int(current_app.config.get("PLATFORM_FEE_BPS", 500))
    except (TypeError, ValueError):
        value = 500
    if value < 0 or value > 1_000:
        raise ApiError("PLATFORM_FEE_BPS must be between 0 and 1000 (0–10%).", 503, "invalid_platform_fee")
    return value


def treasury_wallet() -> str:
    value = str(current_app.config.get("SOLANA_TREASURY_WALLET") or "").strip()
    if not value:
        raise ApiError("SOLANA_TREASURY_WALLET is not configured.", 503, "treasury_not_configured")
    _pubkey(value)
    return value


def authority_keypair():
    from solders.keypair import Keypair

    secret = str(current_app.config.get("SOLANA_SETTLEMENT_AUTHORITY_SECRET") or "").strip()
    if not secret:
        raise ApiError(
            "SOLANA_SETTLEMENT_AUTHORITY_SECRET is not configured.",
            503,
            "settlement_authority_not_configured",
        )
    try:
        if secret.startswith("["):
            return Keypair.from_bytes(bytes(json.loads(secret)))
        return Keypair.from_base58_string(secret)
    except Exception as exc:  # noqa: BLE001
        raise ApiError("SOLANA_SETTLEMENT_AUTHORITY_SECRET is not a valid keypair.", 503, "invalid_authority") from exc


def split_bps_for(structure: str | None) -> list[int]:
    return list(PRIZE_SPLITS.get(structure or "top_three", PRIZE_SPLITS["top_three"]))


def config_payload() -> dict:
    return {
        "mode": "devnet" if devnet_mode() else "simulated",
        "network": current_app.config.get("SOLANA_NETWORK", "devnet"),
        "program_id": str(current_app.config.get("SOLANA_ESCROW_PROGRAM_ID") or ""),
        "usdc_mint": str(current_app.config.get("SOLANA_USDC_MINT") or CANONICAL_DEVNET_USDC_MINT),
        "usdc_decimals": USDC_DECIMALS,
        "platform_fee_bps": platform_fee_bps() if devnet_mode() else 0,
        "treasury_wallet": str(current_app.config.get("SOLANA_TREASURY_WALLET") or "") or None,
        "explorer": current_app.config.get("SOLANA_EXPLORER_BASE", "https://explorer.solana.com"),
    }


# ----------------------------------------------------------------- unit maths
def base_units_for_usd(value) -> int:
    amount = Decimal(str(as_float(value))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int((amount * USDC_BASE).to_integral_value(rounding=ROUND_HALF_UP))


def usd_for_base_units(units) -> float:
    return float(Decimal(int(units or 0)) / USDC_BASE)


def platform_fee_units(gross_units: int, bps: int) -> int:
    gross = max(0, int(gross_units))
    return (gross * int(bps)) // 10_000


def allocate_prize_units(net_pool_units: int, split: list[int] | tuple[int, ...], winner_count: int) -> list[int]:
    """Deterministic largest-remainder allocation in integer USDC base units.

    Mirrors `expected_allocations` in the Anchor program exactly. The sum is
    always the net pool; no base units are created or lost.
    """
    net = max(0, int(net_pool_units))
    count = max(0, min(int(winner_count), len(split)))
    if count == 0 or net == 0:
        return [0] * count
    shares = [int(value) for value in split[:count]]
    total = sum(shares)
    if total <= 0:
        return [0] * count
    base: list[int] = []
    remainders: list[tuple[int, int]] = []
    for index, share in enumerate(shares):
        numerator = net * share
        base.append(numerator // total)
        remainders.append((index, numerator % total))
    leftover = net - sum(base)
    remainders.sort(key=lambda row: (-row[1], row[0]))
    for index, _ in remainders:
        if leftover <= 0:
            break
        base[index] += 1
        leftover -= 1
    if sum(base) != net or leftover != 0:
        raise ValueError("Prize allocation did not conserve base units.")
    return base


def normalised_pcts(split: list[int] | tuple[int, ...], winner_count: int) -> list[float]:
    count = max(0, min(int(winner_count), len(split)))
    if count == 0:
        return []
    shares = list(split[:count])
    total = sum(shares) or 1
    return [round(share / total * 100, 4) for share in shares]


# ------------------------------------------------------------------- addresses
def _pubkey(value: str):
    from solders.pubkey import Pubkey

    try:
        return Pubkey.from_string(value)
    except Exception as exc:  # noqa: BLE001
        raise ApiError(f"Invalid Solana public key: {value[:12]}…", 422, "invalid_wallet") from exc


def league_addresses(league_id: str) -> tuple[str, str]:
    from solders.pubkey import Pubkey

    program_id = _pubkey(program_id_str())
    league_pda, _ = Pubkey.find_program_address(
        [LEAGUE_SEED, str(league_id).encode("utf-8")], program_id
    )
    vault_pda, _ = Pubkey.find_program_address([VAULT_SEED, bytes(league_pda)], program_id)
    return str(league_pda), str(vault_pda)


def payment_address(league_key: str, wallet: str) -> str:
    from solders.pubkey import Pubkey

    program_id = _pubkey(program_id_str())
    payment, _ = Pubkey.find_program_address(
        [PAYMENT_SEED, bytes(_pubkey(league_key)), bytes(_pubkey(wallet))], program_id
    )
    return str(payment)


def associated_token_address(owner: str, mint: str | None = None) -> str:
    from solders.pubkey import Pubkey

    mint = mint or usdc_mint()
    ata, _ = Pubkey.find_program_address(
        [bytes(_pubkey(owner)), bytes(_pubkey(SPL_TOKEN_PROGRAM_ID)), bytes(_pubkey(mint))],
        _pubkey(ASSOCIATED_TOKEN_PROGRAM_ID),
    )
    return str(ata)


# ----------------------------------------------------------- instruction bytes
def _discriminator(name: str) -> bytes:
    return _DISCRIMINATORS[name]


def _u16(value: int) -> bytes:
    return struct.pack("<H", int(value))


def _u32(value: int) -> bytes:
    return struct.pack("<I", int(value))


def _i64(value: int) -> bytes:
    return struct.pack("<q", int(value))


def _u64(value: int) -> bytes:
    return struct.pack("<Q", int(value))


def _string(value: str) -> bytes:
    raw = str(value).encode("utf-8")
    return _u32(len(raw)) + raw


def _vec_u16(values: list[int]) -> bytes:
    return _u32(len(values)) + b"".join(_u16(v) for v in values)


def _vec_pubkey(values: list[str]) -> bytes:
    return _u32(len(values)) + b"".join(bytes(_pubkey(v)) for v in values)


def _vec_u64(values: list[int]) -> bytes:
    return _u32(len(values)) + b"".join(_u64(v) for v in values)


def _instruction(name: str, accounts: list[tuple[str, bool, bool]], data: bytes):
    from solders.instruction import AccountMeta, Instruction

    return Instruction(
        _pubkey(program_id_str()),
        _discriminator(name) + data,
        [AccountMeta(_pubkey(pubkey), signer, writable) for pubkey, signer, writable in accounts],
    )


# ------------------------------------------------------------- server tx send
def _rpc_result(method: str, params: list, timeout: int = 30):
    payload = solana.rpc(method, params, timeout=timeout)
    return payload.get("result")


def _latest_blockhash() -> str:
    result = _rpc_result("getLatestBlockhash", [{"commitment": "confirmed"}], timeout=15) or {}
    blockhash = ((result.get("value") or {}).get("blockhash"))
    if not blockhash:
        raise ApiError("Could not read a recent Solana blockhash.", 502, "solana_unavailable")
    return blockhash


def _confirm_signature(signature: str, timeout_seconds: int = 75) -> dict:
    deadline = time.time() + timeout_seconds
    last_status = None
    while time.time() < deadline:
        result = _rpc_result(
            "getSignatureStatuses",
            [[signature], {"searchTransactionHistory": True}],
            timeout=15,
        ) or {}
        values = result.get("value") or []
        status = values[0] if values else None
        if status:
            last_status = status
            if status.get("err") is not None:
                raise ApiError("The Solana transaction failed on-chain.", 422, "tx_failed")
            confirmation = status.get("confirmationStatus")
            if confirmation in ("confirmed", "finalized"):
                return status
        time.sleep(1.5)
    raise ApiError(
        "Solana transaction was not confirmed before the timeout. Check the explorer before retrying.",
        504,
        "tx_not_confirmed",
        {"signature": signature, "status": last_status},
    )


def send_instructions(instructions: list, signers: list, payer=None, skip_preflight: bool = False) -> str:
    """Sign and send a transaction from backend authority keys; wait for confirmation."""
    from solders.hash import Hash
    from solders.transaction import Transaction

    if not signers:
        raise ApiError("No Solana signer is configured.", 503, "solana_signer_missing")
    recent = _latest_blockhash()
    payer_key = payer or signers[0].pubkey()
    tx = Transaction.new_signed_with_payer(instructions, payer_key, signers, Hash.from_string(recent))
    encoded = base64.b64encode(bytes(tx)).decode("ascii")
    signature = _rpc_result(
        "sendTransaction",
        [
            encoded,
            {
                "encoding": "base64",
                "skipPreflight": bool(skip_preflight),
                "preflightCommitment": "confirmed",
                "maxRetries": 3,
            },
        ],
        timeout=30,
    )
    if isinstance(signature, dict):
        signature = signature.get("signature") or signature.get("result")
    if not isinstance(signature, str) or len(signature) < 60:
        raise ApiError("Solana RPC did not return a valid transaction signature.", 502, "solana_unavailable")
    _confirm_signature(signature)
    return signature


def _fetch_transaction(signature: str) -> dict:
    result = _rpc_result(
        "getTransaction",
        [
            signature,
            {
                "encoding": "jsonParsed",
                "maxSupportedTransactionVersion": 0,
                "commitment": "confirmed",
            },
        ],
        timeout=25,
    )
    if not result:
        raise ApiError(
            "Transaction not found on Solana Devnet yet. Confirm it in your wallet and retry.",
            404,
            "tx_not_found",
        )
    meta = result.get("meta") or {}
    if meta.get("err") is not None:
        raise ApiError("That Solana transaction failed on-chain.", 422, "tx_failed")
    return result


def _block_time_datetime(tx: dict):
    raw = tx.get("blockTime")
    if raw is None:
        return None
    return datetime.utcfromtimestamp(int(raw))


def _add_blockchain_tx(signature: str, kind: str, tx: dict | None = None, *, user_id=None,
                       league_id=None, meta=None) -> BlockchainTransaction:
    existing = BlockchainTransaction.query.filter_by(signature=signature).first()
    if existing:
        raise ApiError("That transaction has already been used.", 409, "duplicate_tx")
    tx = tx or _fetch_transaction(signature)
    record = BlockchainTransaction(
        user_id=user_id,
        league_id=league_id,
        signature=signature,
        kind=kind,
        network=current_app.config.get("SOLANA_NETWORK", "devnet"),
        status="confirmed",
        slot=tx.get("slot"),
        block_time=_block_time_datetime(tx),
        memo=None,
        meta=meta or {},
        verified_at=utcnow(),
    )
    db.session.add(record)
    return record


# ------------------------------------------------------------- authority actions
def initialize_league(league) -> dict:
    """Create the on-chain league escrow and vault using the backend authority."""
    if not league_requires_escrow(league):
        return {}
    authority = authority_keypair()
    authority_pub = str(authority.pubkey())
    mint = usdc_mint()
    treasury = treasury_wallet()
    bps = platform_fee_bps()
    split_bps = split_bps_for(league.rules.prize_structure if league.rules else "top_three")
    entry_fee = int(league.entry_fee_base_units or base_units_for_usd(league.entry_fee_usd))
    deadline = calendar.timegm(league.start_at.utctimetuple()) if league.start_at else int(time.time()) + 3600
    escrow_address, vault_address = league_addresses(league.id)
    accounts = [
        (authority_pub, True, True),
        (escrow_address, False, True),
        (vault_address, False, True),
        (mint, False, False),
        (SPL_TOKEN_PROGRAM_ID, False, False),
        (SYSTEM_PROGRAM_ID, False, False),
    ]
    data = (
        _string(league.id)
        + _u64(entry_fee)
        + _u16(bps)
        + _vec_u16(split_bps)
        + bytes(_pubkey(treasury))
        + _i64(deadline)
    )
    instruction = _instruction("initialize_league", accounts, data)
    signature = send_instructions([instruction], [authority])
    tx = _fetch_transaction(signature)
    _add_blockchain_tx(
        signature,
        "escrow_init",
        tx,
        league_id=league.id,
        meta={
            "escrow_address": escrow_address,
            "vault_address": vault_address,
            "entry_fee_base_units": entry_fee,
            "platform_fee_bps": bps,
            "split_bps": split_bps,
            "treasury": treasury,
            "authority": authority_pub,
        },
    )
    return {
        "signature": signature,
        "escrow_address": escrow_address,
        "vault_address": vault_address,
        "platform_fee_bps": bps,
        "treasury_wallet": treasury,
        "entry_fee_base_units": entry_fee,
        "slot": tx.get("slot"),
        "block_time": _block_time_datetime(tx),
    }


def close_entries(league) -> str | None:
    if not league_requires_escrow(league) or league.escrow_settle_signature or league.escrow_cancel_signature:
        return None
    authority = authority_keypair()
    accounts = [(str(authority.pubkey()), True, True), (league.escrow_address, False, True)]
    instruction = _instruction("close_entries", accounts, _string(league.id))
    signature = send_instructions([instruction], [authority])
    tx = _fetch_transaction(signature)
    _add_blockchain_tx(signature, "escrow_close", tx, league_id=league.id, meta={"instruction": "close_entries"})
    return signature


def settle_league(league, winner_wallets: list[str], allocations: list[int]) -> str:
    if not league_requires_escrow(league):
        raise ApiError("This league does not use the Devnet escrow.", 409, "not_escrow_league")
    authority = authority_keypair()
    authority_pub = str(authority.pubkey())
    mint = usdc_mint()
    treasury = treasury_wallet()
    treasury_ata = associated_token_address(treasury, mint)
    escrow_address = league.escrow_address or league_addresses(league.id)[0]
    vault_address = league.vault_address or league_addresses(league.id)[1]

    from solders.instruction import AccountMeta, Instruction

    instructions = []
    # Ensure the treasury ATA exists; idempotent so it is safe to include every time.
    ata_ix = Instruction(
        _pubkey(ASSOCIATED_TOKEN_PROGRAM_ID),
        bytes([1]),
        [
            AccountMeta(_pubkey(authority_pub), True, True),
            AccountMeta(_pubkey(treasury_ata), False, True),
            AccountMeta(_pubkey(treasury), False, False),
            AccountMeta(_pubkey(mint), False, False),
            AccountMeta(_pubkey(SYSTEM_PROGRAM_ID), False, False),
            AccountMeta(_pubkey(SPL_TOKEN_PROGRAM_ID), False, False),
        ],
    )
    instructions.append(ata_ix)

    accounts = [
        (authority_pub, True, True),
        (escrow_address, False, True),
        (vault_address, False, True),
        (treasury_ata, False, True),
        (SPL_TOKEN_PROGRAM_ID, False, False),
    ]
    for wallet in winner_wallets:
        accounts.append((payment_address(escrow_address, wallet), False, False))
    data = _string(league.id) + _vec_pubkey(winner_wallets) + _vec_u64(allocations)
    instructions.append(_instruction("settle_league", accounts, data))
    signature = send_instructions(instructions, [authority])
    tx = _fetch_transaction(signature)
    _add_blockchain_tx(
        signature,
        "escrow_settle",
        tx,
        league_id=league.id,
        meta={
            "winners": winner_wallets,
            "allocations_base_units": allocations,
            "treasury_token_account": treasury_ata,
        },
    )
    return signature


def cancel_league(league) -> str:
    if not league_requires_escrow(league):
        raise ApiError("This league does not use the Devnet escrow.", 409, "not_escrow_league")
    authority = authority_keypair()
    accounts = [(str(authority.pubkey()), True, True), (league.escrow_address, False, True)]
    instruction = _instruction("cancel_league", accounts, _string(league.id))
    signature = send_instructions([instruction], [authority])
    tx = _fetch_transaction(signature)
    _add_blockchain_tx(signature, "escrow_cancel", tx, league_id=league.id, meta={"instruction": "cancel_league"})
    return signature


# ------------------------------------------------------- client tx verification
def _account_keys(tx: dict) -> list[str]:
    message = (tx.get("transaction") or {}).get("message") or {}
    keys = []
    for key in message.get("accountKeys") or []:
        if isinstance(key, dict):
            keys.append(str(key.get("pubkey") or ""))
        else:
            keys.append(str(key))
    return keys


def _signers(tx: dict) -> set[str]:
    message = (tx.get("transaction") or {}).get("message") or {}
    result = set()
    for key in message.get("accountKeys") or []:
        if isinstance(key, dict) and key.get("signer"):
            result.add(str(key.get("pubkey")))
    if not result:
        header = message.get("header") or {}
        count = int(header.get("numRequiredSignatures") or 0)
        result.update(_account_keys(tx)[:count])
    return result


def _program_instructions(tx: dict, program_id: str) -> list[dict]:
    message = (tx.get("transaction") or {}).get("message") or {}
    meta = tx.get("meta") or {}
    raw = list(message.get("instructions") or [])
    for group in meta.get("innerInstructions") or []:
        raw.extend(group.get("instructions") or [])
    result = []
    for ix in raw:
        pid = ix.get("programId") or ix.get("program")
        if pid != program_id:
            continue
        data_b58 = ix.get("data")
        if not isinstance(data_b58, str):
            continue
        try:
            data = solana.b58decode(data_b58)
        except ApiError:
            continue
        accounts = ix.get("accounts")
        if not isinstance(accounts, list):
            accounts = []
        result.append({
            "accounts": [str(item) for item in accounts],
            "data": data,
            "discriminator": data[:8],
            "name": next((name for name, value in _DISCRIMINATORS.items() if value == data[:8]), None),
        })
    return result


def _token_balances(tx: dict) -> tuple[dict[str, dict], dict[str, dict]]:
    keys = _account_keys(tx)
    meta = tx.get("meta") or {}

    def build(rows):
        result = {}
        for row in rows or []:
            index = row.get("accountIndex")
            if index is None or index >= len(keys):
                continue
            ui = row.get("uiTokenAmount") or {}
            try:
                amount = int(ui.get("amount") or 0)
            except (TypeError, ValueError):
                amount = 0
            result[keys[index]] = {
                "mint": str(row.get("mint") or ""),
                "owner": str(row.get("owner") or ""),
                "amount": amount,
            }
        return result

    return build(meta.get("preTokenBalances")), build(meta.get("postTokenBalances"))


def _check_fresh(tx: dict, max_age_minutes: int = 60) -> None:
    block_time = tx.get("blockTime")
    if block_time is None:
        return
    age = utcnow() - datetime.utcfromtimestamp(int(block_time))
    if age > timedelta(minutes=max_age_minutes):
        raise ApiError("That transaction is too old to use as proof.", 422, "tx_expired")


def _check_instruction(tx: dict, name: str, expected_accounts: list[tuple[int, str]]) -> dict:
    program_id = program_id_str()
    instructions = _program_instructions(tx, program_id)
    match = next((ix for ix in instructions if ix["name"] == name), None)
    if not match:
        raise ApiError(
            f"The transaction does not call the CoinLeague escrow `{name}` instruction.",
            422,
            "instruction_mismatch",
        )
    accounts = match["accounts"]
    for index, expected in expected_accounts:
        if index >= len(accounts) or accounts[index] != expected:
            raise ApiError(
                "The transaction accounts do not match this league action.",
                422,
                "account_mismatch",
                {"instruction": name, "account_index": index},
            )
    return match


def _verify_token_transfer(tx: dict, mint: str, source: str, destination: str, amount: int,
                           source_owner: str | None = None, destination_owner: str | None = None,
                           require_source_delta: bool = True) -> None:
    pre, post = _token_balances(tx)
    src_pre = pre.get(source) or {"amount": 0, "mint": "", "owner": ""}
    src_post = post.get(source) or {"amount": 0, "mint": "", "owner": ""}
    dst_pre = pre.get(destination) or {"amount": 0, "mint": "", "owner": ""}
    dst_post = post.get(destination) or {"amount": 0, "mint": "", "owner": ""}
    for entry in (src_post, dst_post):
        if entry.get("mint") and entry["mint"] != mint:
            raise ApiError("The transaction used a different token mint.", 422, "invalid_mint")
    if dst_post.get("mint") != mint:
        raise ApiError("The destination token account is not the canonical USDC mint.", 422, "invalid_mint")
    if destination_owner and dst_post.get("owner") != destination_owner:
        raise ApiError("The destination token account owner does not match.", 422, "invalid_token_owner")
    received = int(dst_post.get("amount") or 0) - int(dst_pre.get("amount") or 0)
    if received != int(amount):
        raise ApiError(
            "The confirmed token transfer amount does not match the entry fee.",
            422,
            "amount_mismatch",
            {"expected": int(amount), "received": received},
        )
    if require_source_delta:
        if src_post.get("mint") != mint:
            raise ApiError("The source token account is not the canonical USDC mint.", 422, "invalid_mint")
        if source_owner and src_post.get("owner") != source_owner:
            raise ApiError("The source token account owner does not match the wallet.", 422, "invalid_token_owner")
        sent = int(src_pre.get("amount") or 0) - int(src_post.get("amount") or 0)
        if sent != int(amount):
            raise ApiError(
                "The confirmed token transfer amount does not match the entry fee.",
                422,
                "amount_mismatch",
                {"expected": int(amount), "sent": sent},
            )


def verify_entry_payment(league, signature: str, wallet_address: str, user) -> dict:
    if not league_requires_escrow(league):
        raise ApiError("This league does not accept Devnet USDC entry payments.", 409, "not_devnet_league")
    if not signature or len(signature) < 60:
        raise ApiError("A confirmed Solana payment transaction is required to join.", 422, "payment_required")
    wallet = str(wallet_address or "").strip()
    _pubkey(wallet)
    existing = BlockchainTransaction.query.filter_by(signature=signature).first()
    if existing:
        raise ApiError("That transaction has already been used.", 409, "duplicate_tx")
    tx = _fetch_transaction(signature)
    _check_fresh(tx)
    if wallet not in _signers(tx):
        raise ApiError("The payment transaction was not signed by the connected wallet.", 422, "signer_mismatch")
    escrow_address = league.escrow_address or league_addresses(league.id)[0]
    vault_address = league.vault_address or league_addresses(league.id)[1]
    payment = payment_address(escrow_address, wallet)
    instruction = _check_instruction(
        tx,
        "pay_entry",
        [
            (0, escrow_address),
            (1, vault_address),
            (2, wallet),
            (4, payment),
            (5, SPL_TOKEN_PROGRAM_ID),
            (6, SYSTEM_PROGRAM_ID),
        ],
    )
    participant_token_account = instruction["accounts"][3] if len(instruction["accounts"]) > 3 else ""
    if not participant_token_account:
        raise ApiError("The payment transaction is missing the participant token account.", 422, "account_mismatch")
    amount = int(league.entry_fee_base_units or base_units_for_usd(league.entry_fee_usd))
    mint = usdc_mint()
    _verify_token_transfer(
        tx,
        mint,
        participant_token_account,
        vault_address,
        amount,
        source_owner=wallet,
        destination_owner=escrow_address,
    )
    _add_blockchain_tx(
        signature,
        "entry_payment",
        tx,
        user_id=user.id if user else None,
        league_id=league.id,
        meta={
            "instruction": "pay_entry",
            "wallet": wallet,
            "amount_base_units": amount,
            "mint": mint,
            "escrow_address": escrow_address,
            "vault_address": vault_address,
            "payment_address": payment,
            "participant_token_account": participant_token_account,
        },
    )
    return {
        "signature": signature,
        "wallet_address": wallet,
        "amount_base_units": amount,
        "slot": tx.get("slot"),
        "block_time": _block_time_datetime(tx),
        "escrow_address": escrow_address,
        "vault_address": vault_address,
        "payment_address": payment,
    }


def verify_prize_claim(league, prize: PrizeDistribution, signature: str, wallet_address: str, user) -> dict:
    if not league_requires_escrow(league):
        raise ApiError("This league does not use Devnet USDC prizes.", 409, "not_devnet_league")
    if not signature or len(signature) < 60:
        raise ApiError("A confirmed Solana claim transaction is required.", 422, "claim_tx_required")
    wallet = str(wallet_address or "").strip()
    _pubkey(wallet)
    existing = BlockchainTransaction.query.filter_by(signature=signature).first()
    if existing:
        raise ApiError("That transaction has already been used.", 409, "duplicate_tx")
    amount = int(prize.amount_base_units or 0)
    if amount <= 0:
        raise ApiError("This prize has no allocated Devnet USDC amount.", 409, "zero_prize")
    tx = _fetch_transaction(signature)
    _check_fresh(tx)
    if wallet not in _signers(tx):
        raise ApiError("The claim transaction was not signed by the winner wallet.", 422, "signer_mismatch")
    escrow_address = league.escrow_address or league_addresses(league.id)[0]
    vault_address = league.vault_address or league_addresses(league.id)[1]
    payment = payment_address(escrow_address, wallet)
    instruction = _check_instruction(
        tx,
        "claim_prize",
        [
            (0, escrow_address),
            (1, vault_address),
            (2, wallet),
            (4, payment),
            (5, SPL_TOKEN_PROGRAM_ID),
        ],
    )
    winner_token_account = instruction["accounts"][3] if len(instruction["accounts"]) > 3 else ""
    if not winner_token_account:
        raise ApiError("The claim transaction is missing the winner token account.", 422, "account_mismatch")
    mint = usdc_mint()
    # Vault decreases by the exact prize; winner token account increases by the exact prize.
    pre, post = _token_balances(tx)
    vault_pre = pre.get(vault_address) or {"amount": 0, "mint": "", "owner": ""}
    vault_post = post.get(vault_address) or {"amount": 0, "mint": "", "owner": ""}
    win_pre = pre.get(winner_token_account) or {"amount": 0, "mint": "", "owner": ""}
    win_post = post.get(winner_token_account) or {"amount": 0, "mint": "", "owner": ""}
    if vault_post.get("mint") != mint or win_post.get("mint") != mint:
        raise ApiError("The claim used a different token mint.", 422, "invalid_mint")
    if win_post.get("owner") != wallet:
        raise ApiError("The winner token account owner does not match.", 422, "invalid_token_owner")
    vault_delta = int(vault_pre.get("amount") or 0) - int(vault_post.get("amount") or 0)
    win_delta = int(win_post.get("amount") or 0) - int(win_pre.get("amount") or 0)
    if vault_delta != amount or win_delta != amount:
        raise ApiError(
            "The confirmed prize transfer amount does not match the allocation.",
            422,
            "amount_mismatch",
            {"expected": amount, "vault_delta": vault_delta, "winner_delta": win_delta},
        )
    _add_blockchain_tx(
        signature,
        "prize_claim",
        tx,
        user_id=user.id if user else None,
        league_id=league.id,
        meta={
            "instruction": "claim_prize",
            "wallet": wallet,
            "amount_base_units": amount,
            "rank": prize.rank,
            "mint": mint,
            "escrow_address": escrow_address,
            "vault_address": vault_address,
            "winner_token_account": winner_token_account,
        },
    )
    return {"signature": signature, "wallet_address": wallet, "amount_base_units": amount, "slot": tx.get("slot")}


def verify_refund(league, participant: LeagueParticipant, signature: str, wallet_address: str, user) -> dict:
    if not league_requires_escrow(league):
        raise ApiError("This league does not use Devnet USDC refunds.", 409, "not_devnet_league")
    if not signature or len(signature) < 60:
        raise ApiError("A confirmed Solana refund transaction is required.", 422, "refund_tx_required")
    wallet = str(wallet_address or "").strip()
    _pubkey(wallet)
    existing = BlockchainTransaction.query.filter_by(signature=signature).first()
    if existing:
        raise ApiError("That transaction has already been used.", 409, "duplicate_tx")
    amount = int(participant.payment_amount_base_units or 0)
    if amount <= 0:
        raise ApiError("This participant has no confirmed entry payment to refund.", 409, "no_payment")
    tx = _fetch_transaction(signature)
    _check_fresh(tx)
    if wallet not in _signers(tx):
        raise ApiError("The refund transaction was not signed by the participant wallet.", 422, "signer_mismatch")
    escrow_address = league.escrow_address or league_addresses(league.id)[0]
    vault_address = league.vault_address or league_addresses(league.id)[1]
    payment = payment_address(escrow_address, wallet)
    instruction = _check_instruction(
        tx,
        "refund_entry",
        [
            (0, escrow_address),
            (1, vault_address),
            (2, wallet),
            (4, payment),
            (5, SPL_TOKEN_PROGRAM_ID),
        ],
    )
    participant_token_account = instruction["accounts"][3] if len(instruction["accounts"]) > 3 else ""
    if not participant_token_account:
        raise ApiError("The refund transaction is missing the participant token account.", 422, "account_mismatch")
    mint = usdc_mint()
    pre, post = _token_balances(tx)
    vault_pre = pre.get(vault_address) or {"amount": 0, "mint": "", "owner": ""}
    vault_post = post.get(vault_address) or {"amount": 0, "mint": "", "owner": ""}
    user_pre = pre.get(participant_token_account) or {"amount": 0, "mint": "", "owner": ""}
    user_post = post.get(participant_token_account) or {"amount": 0, "mint": "", "owner": ""}
    if vault_post.get("mint") != mint or user_post.get("mint") != mint:
        raise ApiError("The refund used a different token mint.", 422, "invalid_mint")
    if user_post.get("owner") != wallet:
        raise ApiError("The participant token account owner does not match.", 422, "invalid_token_owner")
    vault_delta = int(vault_pre.get("amount") or 0) - int(vault_post.get("amount") or 0)
    user_delta = int(user_post.get("amount") or 0) - int(user_pre.get("amount") or 0)
    if vault_delta != amount or user_delta != amount:
        raise ApiError(
            "The confirmed refund amount does not match the entry fee.",
            422,
            "amount_mismatch",
            {"expected": amount, "vault_delta": vault_delta, "user_delta": user_delta},
        )
    _add_blockchain_tx(
        signature,
        "refund",
        tx,
        user_id=user.id if user else None,
        league_id=league.id,
        meta={
            "instruction": "refund_entry",
            "wallet": wallet,
            "amount_base_units": amount,
            "mint": mint,
            "escrow_address": escrow_address,
            "vault_address": vault_address,
            "participant_token_account": participant_token_account,
        },
    )
    return {"signature": signature, "wallet_address": wallet, "amount_base_units": amount, "slot": tx.get("slot")}
