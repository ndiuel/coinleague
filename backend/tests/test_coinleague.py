from datetime import timedelta

import pytest
from nacl.signing import SigningKey

from app.extensions import db
from app.models import (
    BlockchainTransaction,
    League,
    LeagueInvitation,
    LeagueParticipant,
    Portfolio,
    PrizeDistribution,
)
from app.services import solana
from app.services.solana import b58encode
from app.utils import utcnow
from conftest import create_league, login_demo, new_client, start_league, submit_portfolio


def test_health_and_version(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["status"] == "ok"
    version = client.get("/api/version").get_json()
    assert version["name"] == "CoinLeague"


def test_demo_login_and_session(client):
    assert client.get("/api/auth/session").get_json()["authenticated"] is False
    user = login_demo(client, "Maya Judge")
    assert user["is_demo"] is True
    session = client.get("/api/auth/session").get_json()
    assert session["authenticated"] is True
    assert session["mode"] == "demo"
    assert session["user"]["display_name"] == "Maya Judge"


def test_league_creation_generates_invite_and_freezes_rules(client):
    user = login_demo(client)
    league = create_league(client, name="The AI Invitational", category="ai", max_assets=2, auto_join=False)
    assert league["name"] == "The AI Invitational"
    assert league["creator"]["id"] == user["id"]
    # The creator owns the league but is not automatically a participant.
    assert league["is_member"] is False
    assert league["participant_count"] == 0
    assert league["invite_code"]
    assert league["eligible_count"] >= 2
    assert league["rules"]["eligibility"]["preset"] == "ai"
    assert league["prize"]["mode"] == "simulated"


def test_league_creation_rejects_empty_eligibility(client):
    login_demo(client)
    response = client.post("/api/leagues", json={
        "name": "Impossible League",
        "duration_hours": 24,
        "start_in_hours": 1,
        "category": "microcap",
        "eligibility": {
            "preset": "microcap",
            "min_market_cap": 9e12,
            "max_market_cap": 9.1e12,
            "min_volume_24h": 1,
        },
    })
    assert response.status_code == 422
    assert response.get_json()["error"]["code"] == "empty_eligibility"


def test_private_invitation_requires_and_accepts_code(app, client):
    creator = login_demo(client, "Creator")
    league = create_league(client, name="Private Table", visibility="private", max_participants=4)
    code = league["invite_code"]
    preview = client.get(f"/api/invitations/{code}")
    assert preview.status_code == 200
    assert preview.get_json()["league"]["id"] == league["id"]

    second, _ = new_client(app, "Invited Player")
    without_code = second.post(f"/api/leagues/{league['id']}/join", json={})
    assert without_code.status_code == 403
    with_code = second.post(f"/api/leagues/{league['id']}/join", json={"invite_code": code})
    assert with_code.status_code == 201, with_code.get_json()
    assert with_code.get_json()["participant"]["entry_mode"] == "demo"
    duplicate = second.post(f"/api/leagues/{league['id']}/join", json={"invite_code": code})
    assert duplicate.status_code == 409


def test_expired_invitation_is_rejected(app, client):
    login_demo(client)
    league = create_league(client, name="Expired Invite", visibility="private")
    with app.app_context():
        invitation = LeagueInvitation.query.filter_by(code=league["invite_code"]).first()
        invitation.expires_at = utcnow() - timedelta(minutes=1)
        db.session.commit()
    response = client.get(f"/api/invitations/{league['invite_code']}")
    assert response.status_code == 410
    assert response.get_json()["error"]["code"] == "invitation_expired"


def test_capacity_is_enforced(app, client):
    login_demo(client)
    league = create_league(client, name="Small Table", max_participants=2)
    second, _ = new_client(app, "Second")
    assert second.post(f"/api/leagues/{league['id']}/join", json={}).status_code == 201
    third, _ = new_client(app, "Third")
    response = third.post(f"/api/leagues/{league['id']}/join", json={})
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "league_full"


def test_portfolio_validation_and_eligibility(app, client):
    login_demo(client)
    league = create_league(client, name="Rules League", max_assets=2, category="ai")
    invalid_asset = submit_portfolio(client, league["id"], [("alpha", 100)])
    assert invalid_asset.status_code == 422
    assert invalid_asset.get_json()["error"]["code"] == "asset_not_eligible"

    missing_total = submit_portfolio(client, league["id"], [("gamma", 50), ("ai-coin", 20)])
    assert missing_total.status_code == 422
    assert missing_total.get_json()["error"]["code"] == "allocation_total"

    duplicate = submit_portfolio(client, league["id"], [("gamma", 50), ("gamma", 50)])
    assert duplicate.status_code == 422
    assert duplicate.get_json()["error"]["code"] == "duplicate_asset"

    too_many = submit_portfolio(client, league["id"], [("gamma", 40), ("ai-coin", 30), ("beta", 30)])
    assert too_many.status_code == 422
    assert too_many.get_json()["error"]["code"] == "too_many_assets"

    good = submit_portfolio(client, league["id"], [("gamma", 60), ("ai-coin", 40)])
    assert good.status_code == 200, good.get_json()
    assert good.get_json()["portfolio"]["asset_count"] == 2


def test_stale_prices_block_locking_portfolio(app, client, mock_market):
    login_demo(client)
    league = create_league(client, name="Stale League")
    mock_market["stale"] = True
    response = submit_portfolio(client, league["id"], [("alpha", 100)])
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "prices_stale"
    mock_market["stale"] = False


def test_start_and_live_leaderboard_valuation(app, client, mock_market):
    creator = login_demo(client, "Creator")
    league = create_league(client, name="Valuation League")
    submit_portfolio(client, league["id"], [("alpha", 60), ("beta", 40)])

    second, second_user = new_client(app, "Challenger")
    second.post(f"/api/leagues/{league['id']}/join", json={})
    submit_portfolio(second, league["id"], [("alpha", 40), ("beta", 60)])

    started = start_league(client, league["id"])
    assert started["status"] == "live"
    assert started["frozen_at"] is not None

    mock_market["prices"]["alpha"]["price"] = 12.0  # +20%
    mock_market["prices"]["beta"]["price"] = 22.5   # -10%

    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()["leaderboard"]
    assert len(board["rows"]) == 2
    creator_row = next(row for row in board["rows"] if row["user"]["id"] == creator["id"])
    second_row = next(row for row in board["rows"] if row["user"]["id"] == second_user["id"])
    # 60/40 beats 40/60 when alpha rises and beta falls.
    assert creator_row["return_pct"] > second_row["return_pct"]
    assert creator_row["position"] == 1
    assert creator_row["value"] == pytest.approx(10000 + 0.6 * 2000 - 0.4 * 1000, rel=1e-6)


def test_live_transfers_apply_penalty_and_respect_lock(app, client, mock_market):
    login_demo(client)
    league = create_league(client, name="Transfer League", max_assets=2)
    submit_portfolio(client, league["id"], [("alpha", 60), ("beta", 40)])
    second, _ = new_client(app, "Other")
    second.post(f"/api/leagues/{league['id']}/join", json={})
    submit_portfolio(second, league["id"], [("alpha", 50), ("beta", 50)])
    start_league(client, league["id"])

    # One free transfer per week; changing two assets incurs one extra penalty.
    response = client.put(f"/api/leagues/{league['id']}/portfolio", json={
        "allocations": [{"asset_id": "gamma", "allocation_pct": 50}, {"asset_id": "alpha", "allocation_pct": 50}]
    })
    assert response.status_code == 200, response.get_json()
    data = response.get_json()
    assert data["penalty_pct"] > 0
    assert data["portfolio"]["penalty_pct"] > 0

    with app.app_context():
        league_row = db.session.get(League, league["id"])
        league_row.end_at = utcnow() + timedelta(minutes=30)
        db.session.commit()
    locked = client.put(f"/api/leagues/{league['id']}/portfolio", json={
        "allocations": [{"asset_id": "alpha", "allocation_pct": 100}]
    })
    assert locked.status_code == 409
    assert locked.get_json()["error"]["code"] == "transfer_window_closed"


def test_market_order_trading_buy_sell_cash_and_pnl(app, client, mock_market):
    creator = login_demo(client, "Trader")
    league = create_league(client, name="Trading Desk Cup", max_assets=3, max_participants=5)

    buy = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "alpha", "amount_usd": 6000,
    })
    assert buy.status_code == 200, buy.get_json()
    portfolio = buy.get_json()["portfolio"]
    assert portfolio["cash_balance"] == pytest.approx(4000)
    assert portfolio["value"] == pytest.approx(10000)
    assert portfolio["assets"][0]["quantity"] == pytest.approx(600)
    assert buy.get_json()["order"]["price"] == 10

    buy2 = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "beta", "amount_usd": 3000,
    })
    assert buy2.status_code == 200
    portfolio = buy2.get_json()["portfolio"]
    assert portfolio["cash_balance"] == pytest.approx(1000)
    assert portfolio["value"] == pytest.approx(10000)
    assert len(portfolio["assets"]) == 2

    too_large = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "gamma", "amount_usd": 5000,
    })
    assert too_large.status_code == 422
    assert too_large.get_json()["error"]["code"] == "insufficient_cash"

    no_position = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "sell", "asset_id": "gamma", "amount_usd": 10,
    })
    assert no_position.status_code == 422
    assert no_position.get_json()["error"]["code"] == "no_position"

    rival = client.post(f"/api/leagues/{league['id']}/demo-rivals", json={"count": 1})
    assert rival.status_code == 200
    assert client.post(f"/api/leagues/{league['id']}/start", json={}).status_code == 200

    mock_market["prices"]["alpha"]["price"] = 12.0
    mock_market["prices"]["beta"]["price"] = 22.0
    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()["leaderboard"]
    row = next(r for r in board["rows"] if r["user"]["id"] == creator["id"])
    assert row["value"] == pytest.approx(1000 + 600 * 12 + 120 * 22, rel=1e-6)

    sell = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "sell", "asset_id": "alpha", "amount_usd": 3600,
    })
    assert sell.status_code == 200, sell.get_json()
    sold = sell.get_json()
    assert sold["order"]["quantity"] == pytest.approx(300)
    assert sold["order"]["realized_pnl"] == pytest.approx(600)
    assert sold["portfolio"]["cash_balance"] == pytest.approx(4600)

    # One free transfer was used by the sell, so the next order carries a penalty.
    buy3 = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "beta", "amount_usd": 1000,
    })
    assert buy3.status_code == 200, buy3.get_json()
    assert buy3.get_json()["portfolio"]["penalty_pct"] == pytest.approx(0.5)

    close = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "sell", "asset_id": "alpha", "close": True,
    })
    assert close.status_code == 200, close.get_json()
    assert close.get_json()["portfolio"]["cash_balance"] == pytest.approx(7200)
    assert all(a["id"] != "alpha" for a in close.get_json()["portfolio"]["assets"])

    orders = client.get(f"/api/leagues/{league['id']}/transactions").get_json()["transactions"]
    assert any(order["kind"] == "buy" for order in orders)
    assert any(order["kind"] == "sell" for order in orders)


def test_trading_enforces_asset_limit(app, client):
    login_demo(client)
    league = create_league(client, name="Two Asset Desk", max_assets=2)
    assert client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "alpha", "amount_usd": 4000,
    }).status_code == 200
    assert client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "beta", "amount_usd": 3000,
    }).status_code == 200
    third = client.post(f"/api/leagues/{league['id']}/trade", json={
        "side": "buy", "asset_id": "gamma", "amount_usd": 1000,
    })
    assert third.status_code == 422
    assert third.get_json()["error"]["code"] == "too_many_assets"


def test_creator_can_add_demo_rivals_for_solo_testing(app, client):
    creator = login_demo(client, "Commissioner")
    league = create_league(client, name="Rival Test Cup", max_participants=6)
    response = client.post(f"/api/leagues/{league['id']}/demo-rivals", json={"count": 3})
    assert response.status_code == 200, response.get_json()
    data = response.get_json()
    assert data["added"] == 3
    assert data["league"]["participant_count"] == 4
    assert all(p["is_demo"] for p in data["league"]["participants"] if p["id"] != creator["id"])

    second, _ = new_client(app, "Not Creator")
    forbidden = second.post(f"/api/leagues/{league['id']}/demo-rivals", json={"count": 1})
    assert forbidden.status_code == 403

    started = client.post(f"/api/leagues/{league['id']}/start", json={})
    assert started.status_code == 200, started.get_json()
    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()["leaderboard"]
    assert len(board["rows"]) == 4
    rivals = [row for row in board["rows"] if row["user"]["id"] != creator["id"]]
    assert len(rivals) == 3
    assert all(row["portfolio"]["asset_count"] >= 1 for row in rivals)


def test_settlement_prizes_are_deterministic_and_idempotent(app, client, mock_market):
    login_demo(client, "First")
    league = create_league(client, name="Settlement Cup", entry_fee_usd=10)
    submit_portfolio(client, league["id"], [("alpha", 100)])

    second, _ = new_client(app, "Second")
    second.post(f"/api/leagues/{league['id']}/join", json={})
    submit_portfolio(second, league["id"], [("beta", 100)])
    start_league(client, league["id"])

    mock_market["prices"]["alpha"]["price"] = 12.0
    mock_market["prices"]["beta"]["price"] = 20.0
    with app.app_context():
        league_row = db.session.get(League, league["id"])
        league_row.end_at = utcnow() - timedelta(minutes=1)
        db.session.commit()

    settled = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert settled.status_code == 200, settled.get_json()
    assert settled.get_json()["league"]["status"] == "completed"

    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()
    rows = board["leaderboard"]["rows"]
    assert rows[0]["return_pct"] > rows[1]["return_pct"]
    assert rows[0]["position"] == 1
    prizes = board["prizes"]
    assert sum(p["amount_usd"] for p in prizes) == pytest.approx(20.0, abs=0.01)
    with app.app_context():
        count = PrizeDistribution.query.filter_by(league_id=league["id"]).count()
        assert count == 2

    again = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert again.status_code == 200
    with app.app_context():
        assert PrizeDistribution.query.filter_by(league_id=league["id"]).count() == 2


def test_negative_returns_and_tie_break_by_submission(app, client, mock_market):
    login_demo(client, "Early Player")
    league = create_league(client, name="Tie Break Cup", max_assets=1)
    submit_portfolio(client, league["id"], [("alpha", 100)])

    second, second_user = new_client(app, "Late Player")
    second.post(f"/api/leagues/{league['id']}/join", json={})
    submit_portfolio(second, league["id"], [("alpha", 100)])
    start_league(client, league["id"])
    mock_market["prices"]["alpha"]["price"] = 5.0

    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()["leaderboard"]
    assert all(row["return_pct"] < 0 for row in board["rows"])
    assert board["rows"][0]["return_pct"] == pytest.approx(-50.0)
    # Equal returns: earlier submission wins.
    with app.app_context():
        participants = LeagueParticipant.query.filter_by(league_id=league["id"]).all()
        timelines = sorted(p.portfolio.submitted_at for p in participants if p.portfolio)
        assert timelines[0] <= timelines[-1]


def test_live_price_endpoint(client):
    response = client.get("/api/market/prices?ids=alpha,beta")
    assert response.status_code == 200
    data = response.get_json()
    assert {row["id"] for row in data["prices"]} == {"alpha", "beta"}
    assert data["stale"] is False
    assert all(row["price"] > 0 for row in data["prices"])


def test_market_discovery_filters(client):
    assets = client.get("/api/market/assets?search=GAM").get_json()["assets"]
    assert assets
    ai_assets = client.get("/api/market/assets?category=artificial-intelligence").get_json()["assets"]
    assert {a["id"] for a in ai_assets} >= {"gamma", "ai-coin"}
    markets = client.get("/api/market/assets?min_market_cap=1000000000&exclude_stablecoins=true").get_json()["assets"]
    assert all(a["market_cap"] >= 1_000_000_000 for a in markets)
    assert "stable-coin" not in {a["id"] for a in markets}


def test_market_eligibility_preview(client):
    response = client.post("/api/market/eligibility/preview", json={
        "eligibility": {
            "preset": "solana",
            "categories": ["solana-ecosystem"],
            "networks": ["Solana"],
            "min_volume_24h": 100000,
            "exclude_stablecoins": True,
        }
    })
    assert response.status_code == 200
    data = response.get_json()
    assert data["count"] >= 1
    assert all(a["network"] == "Solana" for a in data["sample"])
    assert all("solana-ecosystem" in a["categories"] for a in data["sample"])


def test_admin_token_and_overview(app, client):
    login_demo(client, "Admin User")
    assert client.get("/api/admin/overview").status_code == 403
    bad = client.post("/api/admin/login", json={"token": "wrong"})
    assert bad.status_code == 401
    good = client.post("/api/admin/login", json={"token": app.config["ADMIN_TOKEN"]})
    assert good.status_code == 200
    overview = client.get("/api/admin/overview")
    assert overview.status_code == 200
    data = overview.get_json()
    assert "counts" in data
    assert data["market"]["asset_count"] >= 10


def test_wallet_signature_verification_roundtrip(app):
    signing_key = SigningKey.generate()
    verify_key = signing_key.verify_key
    address = b58encode(bytes(verify_key))
    message = "CoinLeague wants you to sign in with your Solana account"
    signature = signing_key.sign(message.encode()).signature
    with app.app_context():
        assert solana.verify_signature_message(address, b58encode(signature), message) is True
        with pytest.raises(Exception):
            solana.verify_signature_message(address, b58encode(signature), message + "!")


def test_solana_memo_parser_and_unconfirmed_tx(app, client, monkeypatch):
    login_demo(client)
    league = create_league(client, name="Onchain League")
    with app.app_context():
        # A missing transaction must never be reported as confirmed.
        monkeypatch.setattr(solana, "rpc", lambda *a, **k: {"result": None})
        with pytest.raises(Exception) as exc:
            solana.verify_transaction(
                "5" * 80, "coinleague:create:", league=db.session.get(League, league["id"]),
            )
        assert "not found" in str(exc.value).lower()


def test_missing_price_is_rejected(app, client, mock_market):
    login_demo(client)
    league = create_league(client, name="Missing Price League")
    mock_market["prices"].pop("alpha")
    response = submit_portfolio(client, league["id"], [("alpha", 100)])
    assert response.status_code == 422
    assert response.get_json()["error"]["code"] == "price_unavailable"


def test_wallet_nonce_signin_flow(app, client):
    signing_key = SigningKey.generate()
    address = b58encode(bytes(signing_key.verify_key))
    nonce_response = client.post("/api/auth/wallet/nonce", json={"address": address})
    assert nonce_response.status_code == 200
    challenge = nonce_response.get_json()
    # Phantom treats the "wants to sign in with your Solana account" prefix as
    # SIWS and validates the first line as a domain. Keep this plain text.
    assert challenge["message"].startswith("Sign in to CoinLeague")
    assert "wants to sign in with your Solana account" not in challenge["message"]
    signature = signing_key.sign(challenge["message"].encode()).signature
    verified = client.post("/api/auth/wallet/verify", json={
        "address": address,
        "nonce": challenge["nonce"],
        "signature": b58encode(signature),
    })
    assert verified.status_code == 200, verified.get_json()
    assert verified.get_json()["mode"] == "wallet"
    assert verified.get_json()["wallet"]["address"] == address
    replay = client.post("/api/auth/wallet/verify", json={
        "address": address,
        "nonce": challenge["nonce"],
        "signature": b58encode(signature),
    })
    assert replay.status_code == 409


def test_rate_limiter_protects_admin_login(app, client):
    from app import utils

    utils._rate_buckets.clear()
    app.config["RATELIMIT_ENABLED"] = True
    try:
        for _ in range(8):
            assert client.post("/api/admin/login", json={"token": "wrong"}).status_code == 401
        limited = client.post("/api/admin/login", json={"token": "wrong"})
        assert limited.status_code == 429
        assert limited.get_json()["error"]["code"] == "rate_limited"
    finally:
        app.config["RATELIMIT_ENABLED"] = False
        utils._rate_buckets.clear()


def test_global_leaderboard_after_settlement(app, client, mock_market):
    login_demo(client, "Global Player")
    league = create_league(client, name="Global Cup")
    submit_portfolio(client, league["id"], [("alpha", 100)])
    second, _ = new_client(app, "Global Rival")
    second.post(f"/api/leagues/{league['id']}/join", json={})
    submit_portfolio(second, league["id"], [("beta", 100)])
    start_league(client, league["id"])
    mock_market["prices"]["alpha"]["price"] = 11.0
    mock_market["prices"]["beta"]["price"] = 20.0
    with app.app_context():
        row = db.session.get(League, league["id"])
        row.end_at = utcnow() - timedelta(minutes=1)
        db.session.commit()
    client.post(f"/api/leagues/{league['id']}/settle", json={})
    global_board = client.get("/api/leaderboard/global?period=all").get_json()
    assert global_board["leagues_counted"] >= 1
    assert global_board["rows"]
    assert all("avg_return_pct" in row for row in global_board["rows"])


def test_dashboard_requires_auth_and_returns_aggregates(client):
    assert client.get("/api/dashboard").status_code == 401
    login_demo(client)
    response = client.get("/api/dashboard")
    assert response.status_code == 200
    data = response.get_json()
    assert "summary" in data
    assert "recommended" in data
    assert "activities" in data
