"""Solana Devnet integration: wallet sign-in proof, on-chain memo receipts.

The virtual portfolio is intentionally separate from the wallet. Devnet
transactions are used to prove participation and demonstrate clubhouse activity.
No transaction is ever shown as confirmed until Solana RPC confirms it.
"""
from __future__ import annotations

import base64
import binascii
import time
from datetime import timedelta

import requests
from flask import current_app

from ..extensions import db
from ..models import BlockchainTransaction, Wallet
from ..utils import ApiError, iso, utcnow

MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
B58_INDEX = {char: index for index, char in enumerate(B58_ALPHABET)}
_status_cache = {"at": 0.0, "key": None, "value": None, "ok": False}


def b58decode(value):
    try:
        number = 0
        for char in value:
            number = number * 58 + B58_INDEX[char]
        combined = number.to_bytes((number.bit_length() + 7) // 8, "big")
        padding = len(value) - len(value.lstrip("1"))
        return b"\x00" * padding + combined
    except (KeyError, ValueError, TypeError) as exc:
        raise ApiError("Invalid base58 value.", 422, "invalid_signature") from exc


def b58encode(raw):
    number = int.from_bytes(raw, "big")
    encoded = ""
    while number:
        number, remainder = divmod(number, 58)
        encoded = B58_ALPHABET[remainder] + encoded
    padding = len(raw) - len(raw.lstrip(b"\x00"))
    return "1" * padding + encoded


def rpc(method, params=None, timeout=20):
    url = current_app.config["SOLANA_RPC_URL"]
    payload = {"jsonrpc": "2.0", "id": int(time.time() * 1000), "method": method, "params": params or []}
    started = time.time()
    try:
        resp = requests.post(url, json=payload, timeout=timeout)
        resp.raise_for_status()
        data = resp.json()
    except requests.RequestException as exc:
        raise ApiError(f"Solana RPC unavailable: {exc}", 503, "solana_unavailable") from exc
    if data.get("error"):
        raise ApiError(
            f"Solana RPC error: {data['error'].get('message', 'unknown error')}",
            502,
            "solana_rpc_error",
            {"rpc": data["error"]},
        )
    data["_latency_ms"] = int((time.time() - started) * 1000)
    return data


def status():
    key = (current_app.config["SOLANA_RPC_URL"], current_app.config["SOLANA_NETWORK"])
    now = time.time()
    ttl = 120 if _status_cache["ok"] else 20
    if (
        _status_cache["key"] == key
        and _status_cache["value"] is not None
        and now - _status_cache["at"] < ttl
    ):
        return dict(_status_cache["value"])
    try:
        # A successful getVersion proves the RPC is reachable and gives us the
        # version and latency in a single call instead of blocking on two.
        version = rpc("getVersion", timeout=5)
        value = {
            "ok": True,
            "network": current_app.config["SOLANA_NETWORK"],
            "rpc": current_app.config["SOLANA_RPC_URL"],
            "version": version.get("result"),
            "latency_ms": version.get("_latency_ms"),
            "explorer": explorer_url(""),
        }
    except ApiError as exc:
        value = {
            "ok": False,
            "network": current_app.config["SOLANA_NETWORK"],
            "rpc": current_app.config["SOLANA_RPC_URL"],
            "error": exc.message,
        }
    _status_cache.update({"at": now, "key": key, "value": value, "ok": value["ok"]})
    return dict(value)


def explorer_url(signature):
    base = current_app.config["SOLANA_EXPLORER_BASE"].rstrip("/")
    suffix = f"?cluster={current_app.config['SOLANA_NETWORK']}"
    if signature:
        return f"{base}/tx/{signature}{suffix}"
    return f"{base}/{suffix}"


def wallet_balance(address):
    try:
        data = rpc("getBalance", [address, {"commitment": "confirmed"}], timeout=6)
        lamports = (data.get("result") or {}).get("value", 0)
        return {"lamports": lamports, "sol": round(lamports / 1_000_000_000, 6),
                "network": current_app.config["SOLANA_NETWORK"]}
    except ApiError as exc:
        return {"error": exc.message, "lamports": None, "sol": None,
                "network": current_app.config["SOLANA_NETWORK"]}


def verify_signature_message(address, signature_b64_or_b58, message):
    """Ed25519 signature verification for wallet sign-in."""
    from nacl.exceptions import BadSignatureError
    from nacl.signing import VerifyKey

    raw_key = b58decode(address)
    if len(raw_key) != 32:
        raise ApiError("Wallet address is not a valid Solana public key.", 422, "invalid_wallet")
    signature = None
    try:
        signature = b58decode(signature_b64_or_b58)
    except ApiError:
        try:
            signature = base64.b64decode(signature_b64_or_b58, validate=True)
        except (binascii.Error, ValueError, TypeError):
            raise ApiError("Signature must be base58 encoded.", 422, "invalid_signature")
    if len(signature) != 64:
        raise ApiError("Signature has the wrong length.", 422, "invalid_signature")
    try:
        VerifyKey(raw_key).verify(message.encode("utf-8"), signature)
    except BadSignatureError:
        raise ApiError("Wallet signature did not match the sign-in message.", 401, "signature_mismatch")
    return True


def _parse_memo(tx):
    memos = []
    signers = []
    result = tx.get("transaction") or {}
    message = result.get("message") or {}
    for key in message.get("accountKeys") or []:
        if isinstance(key, dict):
            if key.get("signer"):
                signers.append(key.get("pubkey"))
        else:
            signers.append(key)
    instructions = message.get("instructions") or []
    meta = tx.get("meta") or {}
    inner = meta.get("innerInstructions") or []
    all_instructions = list(instructions)
    for group in inner:
        all_instructions.extend(group.get("instructions") or [])
    for instruction in all_instructions:
        program = instruction.get("program") or instruction.get("programId")
        if program == MEMO_PROGRAM or program == "spl-memo":
            parsed = instruction.get("parsed")
            if isinstance(parsed, str):
                memos.append(parsed.strip())
            elif isinstance(parsed, dict) and parsed.get("memo"):
                memos.append(str(parsed["memo"]).strip())
            elif instruction.get("data"):
                try:
                    memos.append(base64.b64decode(instruction["data"]).decode("utf-8", "replace").strip())
                except (binascii.Error, ValueError):
                    pass
    return memos, signers


def verify_transaction(signature, expected_prefix, user=None, league=None, kind="participation",
                       required_signer=None, memo_pattern=None, max_age_minutes=60):
    if not signature or len(signature) < 60:
        raise ApiError("A valid Solana transaction signature is required.", 422, "invalid_tx")
    existing = BlockchainTransaction.query.filter_by(signature=signature).first()
    if existing:
        if existing.status == "confirmed" and existing.kind == kind:
            return existing
        raise ApiError("That transaction has already been used.", 409, "duplicate_tx")

    data = rpc(
        "getTransaction",
        [signature, {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 0,
                     "commitment": "confirmed"}],
        timeout=25,
    )
    tx = data.get("result")
    if not tx:
        raise ApiError(
            "Transaction not found on Solana Devnet yet. Confirm it in your wallet and retry.",
            404,
            "tx_not_found",
        )
    meta = tx.get("meta") or {}
    if meta.get("err") is not None:
        raise ApiError("That Solana transaction failed on-chain.", 422, "tx_failed")
    block_time = tx.get("blockTime")
    if block_time:
        age = utcnow() - __import__("datetime").datetime.utcfromtimestamp(block_time)
        if age > timedelta(minutes=max_age_minutes):
            raise ApiError("That transaction is too old to use as proof.", 422, "tx_expired")
    memos, signers = _parse_memo(tx)
    memo = memos[0] if memos else ""
    if not memo.startswith(expected_prefix):
        raise ApiError(
            f"Transaction memo does not contain the expected CoinLeague receipt ({expected_prefix}…).",
            422,
            "memo_mismatch",
        )
    if memo_pattern and not memo_pattern(memo):
        raise ApiError("Transaction memo does not match this league action.", 422, "memo_mismatch")
    if required_signer and required_signer not in signers:
        raise ApiError("Transaction was not signed by the connected wallet.", 422, "signer_mismatch")

    record = BlockchainTransaction(
        user_id=user.id if user else None,
        league_id=league.id if league else None,
        signature=signature,
        kind=kind,
        network=current_app.config["SOLANA_NETWORK"],
        status="confirmed",
        slot=tx.get("slot"),
        block_time=__import__("datetime").datetime.utcfromtimestamp(block_time) if block_time else None,
        memo=memo,
        meta={"signers": signers, "memos": memos, "fee": meta.get("fee")},
        verified_at=utcnow(),
    )
    db.session.add(record)
    db.session.commit()
    return record


def serialize_tx(tx):
    return {
        "id": tx.id,
        "signature": tx.signature,
        "kind": tx.kind,
        "network": tx.network,
        "status": tx.status,
        "slot": tx.slot,
        "block_time": iso(tx.block_time),
        "memo": tx.memo,
        "verified_at": iso(tx.verified_at),
        "league_id": tx.league_id,
        "explorer_url": explorer_url(tx.signature),
    }
