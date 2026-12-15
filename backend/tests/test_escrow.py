from datetime import timedelta

import pytest
from solders.keypair import Keypair as SolKeypair

from app.extensions import db
from app.models import League, PrizeDistribution, User, Wallet
from app.services import escrow
from app.services.solana import b58encode
from app.utils import ApiError, utcnow
from conftest import create_league, login_demo, new_client, start_league, submit_portfolio


def wallet_user(app, client, name):
    user = login_demo(client, name)
    address = str(SolKeypair().pubkey())
    with app.app_context():
        row = db.session.get(User, user["id"])
        row.is_demo = False
        db.session.add(Wallet(user_id=row.id, address=address, network="devnet", is_primary=True))
        db.session.commit()
    return user, address


def configure_devnet(app, monkeypatch, settle_calls=None, mock_verify=True):
    treasury = str(SolKeypair().pubkey())
    app.config.update(
        ENTRY_FEE_MODE="devnet",
        PLATFORM_FEE_BPS=500,
        SOLANA_TREASURY_WALLET=treasury,
        SOLANA_USDC_MINT=escrow.CANONICAL_DEVNET_USDC_MINT,
        SOLANA_ESCROW_PROGRAM_ID="G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF",
    )

    def fake_init(league):
        escrow_address, vault_address = escrow._pda_preview(league.id)
        return {
            "signature": "init" + "1" * 80,
            "escrow_address": escrow_address,
            "vault_address": vault_address,
            "platform_fee_bps": int(league.platform_fee_bps or 500),
            "treasury_wallet": treasury,
            "entry_fee_base_units": int(league.entry_fee_base_units),
            "block_time": utcnow(),
        }

    def fake_verify(league, signature, wallet, user):
        return {
            "signature": signature,
            "wallet_address": wallet,
            "amount_base_units": int(league.entry_fee_base_units),
            "slot": 1,
        }

    def fake_settle(league, winners, allocations):
        if settle_calls is not None:
            settle_calls.append({"league_id": league.id, "winners": list(winners), "allocations": list(allocations)})
        return "settle" + "2" * 80

    def fake_claim(league, prize, signature, wallet, user):
        return {"signature": signature, "wallet_address": wallet, "amount_base_units": int(prize.amount_base_units), "slot": 1}

    def fake_refund(league, participant, signature, wallet, user):
        return {"signature": signature, "wallet_address": wallet, "amount_base_units": int(participant.payment_amount_base_units), "slot": 1}

    monkeypatch.setattr(escrow, "initialize_league", fake_init)
    if mock_verify:
        monkeypatch.setattr(escrow, "verify_entry_payment", fake_verify)
    monkeypatch.setattr(escrow, "close_entries", lambda league: "close" + "3" * 80)
    monkeypatch.setattr(escrow, "settle_league", fake_settle)
    monkeypatch.setattr(escrow, "cancel_league", lambda league: "cancel" + "4" * 80)
    monkeypatch.setattr(escrow, "verify_prize_claim", fake_claim)
    monkeypatch.setattr(escrow, "verify_refund", fake_refund)
    return treasury


# Make PDA derivation available without a configured custom program in tests:
# the real escrow.league_addresses reads SOLANA_ESCROW_PROGRAM_ID, so alias it.
def _pda_preview(league_id):
    return escrow.league_addresses(league_id)


escrow._pda_preview = _pda_preview


def test_config_honors_entry_fee_mode_env(monkeypatch):
    import importlib
    from app import config as config_module

    monkeypatch.setenv("ENTRY_FEE_MODE", "devnet")
    importlib.reload(config_module)
    assert config_module.Config.ENTRY_FEE_MODE == "devnet"
    monkeypatch.delenv("ENTRY_FEE_MODE")
    importlib.reload(config_module)
    assert config_module.Config.ENTRY_FEE_MODE == "simulated"


def test_platform_fee_and_integer_prize_splits():
    gross = 100_000_000  # 100 USDC in base units
    fee = escrow.platform_fee_units(gross, 500)
    net = gross - fee
    assert fee == 5_000_000
    assert net == 95_000_000
    assert escrow.allocate_prize_units(net, escrow.PRIZE_SPLITS["winner_takes_all"], 3) == [95_000_000]
    assert escrow.allocate_prize_units(net, escrow.PRIZE_SPLITS["top_two"], 2) == [66_500_000, 28_500_000]
    assert escrow.allocate_prize_units(net, escrow.PRIZE_SPLITS["top_three"], 3) == [57_000_000, 23_750_000, 14_250_000]

    # Rounding conserves every base unit and matches the on-chain largest-remainder rule.
    for net_pool in (1, 2, 7, 1_900_002, 99_999_999):
        for structure in ("winner_takes_all", "top_two", "top_three"):
            split = escrow.PRIZE_SPLITS[structure]
            for winners in range(1, len(split) + 1):
                allocations = escrow.allocate_prize_units(net_pool, split, winners)
                assert sum(allocations) == net_pool
                assert all(value >= 0 for value in allocations)
    assert escrow.allocate_prize_units(1_900_002, [7000, 3000], 2) == [1_330_001, 570_001]


def test_creator_is_not_auto_enrolled_and_must_pay_to_join(app, client, monkeypatch):
    configure_devnet(app, monkeypatch)
    creator, creator_wallet = wallet_user(app, client, "Owner")
    league = create_league(client, name="Devnet Owner Cup", auto_join=False)
    assert league["entry_fee_mode"] == "devnet"
    assert league["is_member"] is False
    assert league["participant_count"] == 0
    assert league["escrow"]["escrow_address"]
    assert league["escrow"]["vault_address"]

    # Creator joining without payment is rejected.
    no_pay = client.post(f"/api/leagues/{league['id']}/join", json={"wallet_address": creator_wallet})
    assert no_pay.status_code == 422
    assert no_pay.get_json()["error"]["code"] == "payment_required"

    # Wrong wallet is rejected.
    wrong_wallet = str(SolKeypair().pubkey())
    wrong = client.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "5" * 80, "wallet_address": wrong_wallet},
    )
    assert wrong.status_code == 403
    assert wrong.get_json()["error"]["code"] == "wallet_mismatch"

    # Correct explicit payment registers the creator.
    paid = client.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "6" * 80, "wallet_address": creator_wallet},
    )
    assert paid.status_code == 201, paid.get_json()
    assert paid.get_json()["participant"]["payment_status"] == "confirmed"
    assert paid.get_json()["participant"]["payment_amount_base_units"] == 10_000_000
    assert paid.get_json()["league"]["participant_count"] == 1
    assert paid.get_json()["league"]["is_member"] is True

    duplicate = client.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "7" * 80, "wallet_address": creator_wallet},
    )
    assert duplicate.status_code == 409
    assert duplicate.get_json()["error"]["code"] == "already_joined"

    # A second wallet participant can join and pay through the same flow.
    second, second_user = new_client(app, "Second Wallet")
    # new_client returns a demo account; promote it to a wallet user.
    with app.app_context():
        row = db.session.get(User, second_user["user"]["id"] if "user" in second_user else second_user["id"])
        row.is_demo = False
        wallet_address = str(SolKeypair().pubkey())
        db.session.add(Wallet(user_id=row.id, address=wallet_address, network="devnet", is_primary=True))
        db.session.commit()
        second_wallet = wallet_address
    joined = second.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "8" * 80, "wallet_address": second_wallet},
    )
    assert joined.status_code == 201, joined.get_json()
    assert joined.get_json()["league"]["participant_count"] == 2

    # Demo accounts cannot join a Devnet paid league.
    demo_client, _ = new_client(app, "Demo Only")
    demo_join = demo_client.post(f"/api/leagues/{league['id']}/join", json={})
    assert demo_join.status_code == 403
    assert demo_join.get_json()["error"]["code"] == "wallet_required"


def test_devnet_settlement_fee_allocations_and_prize_claim(app, client, monkeypatch, mock_market):
    calls = []
    configure_devnet(app, monkeypatch, settle_calls=calls)
    creator, creator_wallet = wallet_user(app, client, "Devnet Trader")
    league = create_league(client, name="Devnet Settlement Cup", auto_join=False, prize_structure="top_three")
    paid = client.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "9" * 80, "wallet_address": creator_wallet},
    )
    assert paid.status_code == 201, paid.get_json()
    submit_portfolio(client, league["id"], [("alpha", 100)])

    second, second_user = new_client(app, "Devnet Rival")
    with app.app_context():
        row = db.session.get(User, second_user["id"])
        row.is_demo = False
        wallet_address = str(SolKeypair().pubkey())
        db.session.add(Wallet(user_id=row.id, address=wallet_address, network="devnet", is_primary=True))
        db.session.commit()
    second_join = second.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "a" * 80, "wallet_address": wallet_address},
    )
    assert second_join.status_code == 201, second_join.get_json()
    assert submit_portfolio(second, league["id"], [("alpha", 100)]).status_code == 200

    started = start_league(client, league["id"])
    assert started["status"] == "live"
    mock_market["prices"]["alpha"]["price"] = 12.0
    with app.app_context():
        row = db.session.get(League, league["id"])
        row.end_at = utcnow() - timedelta(minutes=1)
        db.session.commit()

    settled = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert settled.status_code == 200, settled.get_json()
    assert settled.get_json()["league"]["status"] == "completed"
    assert len(calls) == 1
    call = calls[0]
    # Gross = 2 x 10 USDC = 20 USDC; 5% fee = 1 USDC; net = 19 USDC.
    assert sum(call["allocations"]) == 19_000_000
    assert len(call["winners"]) == 2
    # Top three with only two players normalises 60/25 to 70.588.../29.411...
    assert call["allocations"] == escrow.allocate_prize_units(19_000_000, [6000, 2500, 1500], 2)
    assert sorted(call["winners"]) == sorted([creator_wallet, wallet_address])

    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()
    prizes = board["prizes"]
    assert len(prizes) == 2
    assert sum(p["amount_base_units"] for p in prizes) == 19_000_000
    assert all(p["status"] == "allocated" for p in prizes)
    assert board["prize"]["mode"] == "devnet"
    assert board["prize"]["platform_fee_usd"] == pytest.approx(1.0)
    assert board["prize"]["net_pool_usd"] == pytest.approx(19.0)

    # Duplicate settle is idempotent and does not call the chain again.
    again = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert again.status_code == 200
    assert again.get_json()["already_settled"] is True
    assert len(calls) == 1

    # Winner claims once; duplicate claim returns already_claimed.
    winner_client = client if any(p["user"]["id"] == creator["id"] for p in prizes) else second
    winner_wallet = creator_wallet if winner_client is client else wallet_address
    claim = winner_client.post(
        f"/api/leagues/{league['id']}/prize-claim",
        json={"tx_signature": "claim" + "b" * 80, "wallet_address": winner_wallet},
    )
    assert claim.status_code == 200, claim.get_json()
    assert claim.get_json()["prize"]["status"] == "claimed"
    assert claim.get_json()["prize"]["tx_signature"] == "claim" + "b" * 80
    duplicate = winner_client.post(
        f"/api/leagues/{league['id']}/prize-claim",
        json={"tx_signature": "claim" + "c" * 80, "wallet_address": winner_wallet},
    )
    assert duplicate.status_code == 200
    assert duplicate.get_json()["already_claimed"] is True

    # A non-winner cannot claim.
    outsider_client, _ = new_client(app, "No Prize")
    outsider = outsider_client.post(f"/api/leagues/{league['id']}/prize-claim", json={})
    assert outsider.status_code == 404


def test_devnet_cancellation_refund_and_simulated_claim_rejected(app, client, monkeypatch):
    configure_devnet(app, monkeypatch)
    creator, creator_wallet = wallet_user(app, client, "Refund Owner")
    league = create_league(client, name="Devnet Refund Cup", auto_join=False)
    joined = client.post(
        f"/api/leagues/{league['id']}/join",
        json={"tx_signature": "tx" + "d" * 80, "wallet_address": creator_wallet},
    )
    assert joined.status_code == 201
    cancelled = client.delete(f"/api/leagues/{league['id']}", json={"reason": "Testing refunds"})
    assert cancelled.status_code == 200, cancelled.get_json()
    assert cancelled.get_json()["refunds"] is True
    assert cancelled.get_json()["league"]["status"] == "cancelled"

    refund = client.post(
        f"/api/leagues/{league['id']}/refund",
        json={"tx_signature": "refund" + "e" * 80, "wallet_address": creator_wallet},
    )
    assert refund.status_code == 200, refund.get_json()
    assert refund.get_json()["participant"]["payment_status"] == "refunded"
    assert refund.get_json()["league"]["my_participation"]["payment_status"] == "refunded"
    duplicate = client.post(
        f"/api/leagues/{league['id']}/refund",
        json={"tx_signature": "refund" + "f" * 80, "wallet_address": creator_wallet},
    )
    assert duplicate.status_code == 200
    assert duplicate.get_json()["already_refunded"] is True

    # Cancelled league cannot be settled on-chain.
    with app.app_context():
        row = db.session.get(League, league["id"])
        row.end_at = utcnow() - timedelta(minutes=1)
        db.session.commit()
    settle = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert settle.status_code == 409

    # A simulated demo league still cannot be claimed through the memo endpoint.
    app.config["ENTRY_FEE_MODE"] = "simulated"
    simulated = create_league(client, name="Simulated Claim Cup")
    with app.app_context():
        row = db.session.get(League, simulated["id"])
        row.status = "completed"
        db.session.add(PrizeDistribution(league_id=row.id, rank=1, user_id=row.creator_id, pct=100, amount_usd=10, status="simulated"))
        db.session.commit()
    claim = client.post(f"/api/leagues/{simulated['id']}/prize-claim", json={})
    assert claim.status_code == 409
    assert claim.get_json()["error"]["code"] == "simulated_prizes"


def test_entry_payment_verifier_rejects_wrong_signer_mint_amount_and_league(app, client, monkeypatch):
    configure_devnet(app, monkeypatch, mock_verify=False)
    creator, creator_wallet = wallet_user(app, client, "Verifier User")
    league = create_league(client, name="Verifier Cup", auto_join=False)
    with app.app_context():
        league_row = db.session.get(League, league["id"])
        escrow_address, vault_address = escrow.league_addresses(league_row.id)
        mint = escrow.CANONICAL_DEVNET_USDC_MINT
        program_id = app.config["SOLANA_ESCROW_PROGRAM_ID"]
        wallet = creator_wallet
        participant_ata = escrow.associated_token_address(wallet, mint)
        payment = escrow.payment_address(escrow_address, wallet)
        data = escrow._discriminator("pay_entry") + escrow._string(league_row.id)
        keys = [escrow_address, vault_address, wallet, participant_ata, payment,
                escrow.SPL_TOKEN_PROGRAM_ID, escrow.SYSTEM_PROGRAM_ID]

        def make_tx(*, signer=wallet, pre=20_000_000, post_participant=10_000_000, post_vault=10_000_000,
                    mint_override=None, account_override=None, instruction_name="pay_entry"):
            accounts = list(keys)
            if account_override:
                accounts[account_override[0]] = account_override[1]
            ix_data = escrow._discriminator(instruction_name) + escrow._string(league_row.id)
            token_mint = mint_override or mint
            return {
                "slot": 42,
                "blockTime": int(utcnow().replace(tzinfo=None).timestamp()) if False else None,
                "meta": {
                    "err": None,
                    "preTokenBalances": [
                        {"accountIndex": 3, "mint": token_mint, "owner": wallet,
                         "uiTokenAmount": {"amount": str(pre), "decimals": 6}},
                        {"accountIndex": 1, "mint": token_mint, "owner": escrow_address,
                         "uiTokenAmount": {"amount": "0", "decimals": 6}},
                    ],
                    "postTokenBalances": [
                        {"accountIndex": 3, "mint": token_mint, "owner": wallet,
                         "uiTokenAmount": {"amount": str(post_participant), "decimals": 6}},
                        {"accountIndex": 1, "mint": token_mint, "owner": escrow_address,
                         "uiTokenAmount": {"amount": str(post_vault), "decimals": 6}},
                    ],
                },
                "transaction": {
                    "message": {
                        "accountKeys": [
                            {"pubkey": key, "signer": key == wallet and signer == wallet, "writable": True}
                            for key in keys
                        ],
                        "instructions": [
                            {"programId": program_id, "accounts": accounts, "data": b58encode(ix_data)}
                        ],
                    }
                },
            }

        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx())
        result = escrow.verify_entry_payment(league_row, "good" + "g" * 80, wallet, None)
        assert result["amount_base_units"] == 10_000_000
        db.session.rollback()

        # Wrong signer.
        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx(signer=str(SolKeypair().pubkey())))
        with pytest.raises(ApiError) as wrong_signer:
            escrow.verify_entry_payment(league_row, "sig" + "h" * 80, wallet, None)
        assert wrong_signer.value.code == "signer_mismatch"

        # Wrong token mint.
        other_mint = escrow.associated_token_address(wallet, str(SolKeypair().pubkey()))
        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx(mint_override=other_mint))
        with pytest.raises(ApiError) as wrong_mint:
            escrow.verify_entry_payment(league_row, "sig" + "i" * 80, wallet, None)
        assert wrong_mint.value.code == "invalid_mint"

        # Wrong amount (only 9 USDC delivered).
        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx(post_vault=9_000_000, post_participant=11_000_000))
        with pytest.raises(ApiError) as wrong_amount:
            escrow.verify_entry_payment(league_row, "sig" + "j" * 80, wallet, None)
        assert wrong_amount.value.code == "amount_mismatch"

        # Payment for a different league/escrow account.
        other_escrow, _ = escrow.league_addresses("0" * 32)
        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx(account_override=(0, other_escrow)))
        with pytest.raises(ApiError) as wrong_account:
            escrow.verify_entry_payment(league_row, "sig" + "k" * 80, wallet, None)
        assert wrong_account.value.code == "account_mismatch"

        # Replaying the same payment after it was recorded is rejected.
        db.session.rollback()
        monkeypatch.setattr(escrow, "_fetch_transaction", lambda signature: make_tx())
        escrow.verify_entry_payment(league_row, "replay" + "l" * 80, wallet, None)
        db.session.commit()
        with pytest.raises(ApiError) as replay:
            escrow.verify_entry_payment(league_row, "replay" + "l" * 80, wallet, None)
        assert replay.value.code == "duplicate_tx"
        db.session.rollback()
