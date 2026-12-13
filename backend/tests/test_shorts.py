from datetime import timedelta

import pytest

from app.extensions import db
from app.models import League, Portfolio
from app.utils import utcnow
from conftest import create_league, login_demo, start_league


def open_short(client, league_id, asset_id="alpha", amount=1000):
    return client.post(
        f"/api/leagues/{league_id}/trade",
        json={"side": "short", "asset_id": asset_id, "amount_usd": amount},
    )


def test_short_profits_when_price_falls_and_covers(app, client, mock_market):
    login_demo(client, "Shorter")
    league = create_league(client, name="Short Cup")

    response = open_short(client, league["id"])
    assert response.status_code == 200, response.get_json()
    portfolio = response.get_json()["portfolio"]
    assert portfolio["cash_balance"] == pytest.approx(9000)
    assert portfolio["value"] == pytest.approx(10000)
    position = portfolio["assets"][0]
    assert position["side"] == "short"
    assert position["collateral_usd"] == pytest.approx(1000)
    assert position["quantity"] == pytest.approx(100)
    assert position["liquidation_price"] == pytest.approx(20)
    assert response.get_json()["order"]["side"] == "short"

    # A 10% fall turns $1,000 of collateral into $1,100.
    mock_market["prices"]["alpha"]["price"] = 9.0
    marked = client.get(f"/api/leagues/{league['id']}/portfolio").get_json()["portfolio"]
    assert marked["value"] == pytest.approx(10100)
    assert marked["assets"][0]["value"] == pytest.approx(1100)
    assert marked["assets"][0]["return_pct"] == pytest.approx(10)

    # A 10% rise turns it into $900.
    mock_market["prices"]["alpha"]["price"] = 11.0
    marked = client.get(f"/api/leagues/{league['id']}/portfolio").get_json()["portfolio"]
    assert marked["value"] == pytest.approx(9900)
    assert marked["assets"][0]["value"] == pytest.approx(900)
    assert marked["assets"][0]["return_pct"] == pytest.approx(-10)

    # Cover at the lower price: $1,100 comes back from $1,000 collateral.
    mock_market["prices"]["alpha"]["price"] = 9.0
    cover = client.post(
        f"/api/leagues/{league['id']}/trade",
        json={"side": "cover", "asset_id": "alpha", "close": True},
    )
    assert cover.status_code == 200, cover.get_json()
    covered = cover.get_json()
    assert covered["portfolio"]["cash_balance"] == pytest.approx(10100)
    assert covered["portfolio"]["realized_pnl"] == pytest.approx(100)
    assert all(asset["id"] != "alpha" for asset in covered["portfolio"]["assets"])
    assert covered["order"]["realized_pnl"] == pytest.approx(100)

    orders = client.get(f"/api/leagues/{league['id']}/transactions").get_json()["transactions"]
    assert any(order["kind"] == "short" for order in orders)
    assert any(order["kind"] == "cover" for order in orders)


def test_short_is_liquidated_at_twice_entry(app, client, mock_market):
    creator = login_demo(client, "Liquidated")
    league = create_league(client, name="Liquidation Cup")
    assert open_short(client, league["id"]).status_code == 200
    assert client.post(f"/api/leagues/{league['id']}/demo-rivals", json={"count": 1}).status_code == 200
    start_league(client, league["id"])

    mock_market["prices"]["alpha"]["price"] = 20.0
    portfolio = client.get(f"/api/leagues/{league['id']}/portfolio").get_json()["portfolio"]
    assert portfolio["cash_balance"] == pytest.approx(9000)
    assert portfolio["value"] == pytest.approx(9000)
    assert portfolio["realized_pnl"] == pytest.approx(-1000)
    assert all(asset["id"] != "alpha" for asset in portfolio["assets"])

    orders = client.get(f"/api/leagues/{league['id']}/transactions").get_json()["transactions"]
    assert any(order["kind"] == "liquidation" for order in orders)

    with app.app_context():
        stored = Portfolio.query.filter_by(league_id=league["id"], user_id=creator["id"]).first()
        assert stored is not None
        assert all(asset.side != "short" for asset in stored.assets)


def test_short_is_valued_at_settlement(app, client, mock_market):
    creator = login_demo(client, "Settled Shorter")
    league = create_league(client, name="Short Settlement Cup")
    assert open_short(client, league["id"]).status_code == 200
    assert client.post(f"/api/leagues/{league['id']}/demo-rivals", json={"count": 1}).status_code == 200
    start_league(client, league["id"])

    mock_market["prices"]["alpha"]["price"] = 5.0
    with app.app_context():
        row = db.session.get(League, league["id"])
        row.end_at = utcnow() - timedelta(minutes=1)
        db.session.commit()

    settled = client.post(f"/api/leagues/{league['id']}/settle", json={})
    assert settled.status_code == 200, settled.get_json()
    assert settled.get_json()["league"]["status"] == "completed"

    board = client.get(f"/api/leagues/{league['id']}/leaderboard").get_json()["leaderboard"]
    row = next(r for r in board["rows"] if r["user"]["id"] == creator["id"])
    assert row["value"] == pytest.approx(10500)
    assert row["return_pct"] == pytest.approx(5)


def test_short_and_long_cannot_share_an_asset(app, client):
    login_demo(client, "One Side")
    league = create_league(client, name="One Side Cup")
    assert open_short(client, league["id"]).status_code == 200

    buy = client.post(
        f"/api/leagues/{league['id']}/trade",
        json={"side": "buy", "asset_id": "alpha", "amount_usd": 500},
    )
    assert buy.status_code == 409
    assert buy.get_json()["error"]["code"] == "position_exists"

    sell = client.post(
        f"/api/leagues/{league['id']}/trade",
        json={"side": "sell", "asset_id": "alpha", "close": True},
    )
    assert sell.status_code == 422
    assert sell.get_json()["error"]["code"] == "use_cover"
