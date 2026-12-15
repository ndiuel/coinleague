from datetime import timedelta

import pytest

from app import create_app
from app.config import TestConfig
from app.extensions import db
from app.models import MarketAsset, User
from app.utils import utcnow


ASSETS = [
    # id, symbol, categories, market_cap, volume, price, network, stable
    ("alpha", "ALP", [], 2_000_000_000, 50_000_000, 10.0, "Ethereum", False),
    ("beta", "BET", [], 900_000_000, 20_000_000, 25.0, "Solana", False),
    ("gamma", "GAM", ["artificial-intelligence"], 400_000_000, 8_000_000, 4.0, "Ethereum", False),
    ("delta", "DEL", ["meme-token"], 80_000_000, 2_000_000, 0.5, "Solana", False),
    ("sol-coin", "SOLC", ["solana-ecosystem"], 30_000_000, 500_000, 1.2, "Solana", False),
    ("ai-coin", "AIC", ["artificial-intelligence"], 25_000_000, 300_000, 2.5, "Solana", False),
    ("defi-coin", "DEF", ["decentralized-finance-defi"], 600_000_000, 12_000_000, 6.0, "Ethereum", False),
    ("gaming-coin", "GAMC", ["gaming"], 45_000_000, 900_000, 0.9, "Solana", False),
    ("rwa-coin", "RWA", ["real-world-assets-rwa"], 120_000_000, 1_500_000, 3.2, "Ethereum", False),
    ("l1-coin", "L1C", ["layer-1"], 5_000_000_000, 90_000_000, 45.0, "Ethereum", False),
    ("l2-coin", "L2C", ["layer-2"], 750_000_000, 15_000_000, 1.8, "Ethereum", False),
    ("stable-coin", "STB", ["stablecoins"], 40_000_000_000, 3_000_000_000, 1.0, "Ethereum", True),
    ("micro-coin", "MIC", [], 20_000_000, 200_000, 0.02, "Solana", False),
]


@pytest.fixture()
def app():
    application = create_app(TestConfig)
    application.config.update(
        AUTO_CREATE_DB=True,
        AUTO_SEED_DEMO=False,
        RATELIMIT_ENABLED=False,
        SERVER_NAME=None,
    )
    with application.app_context():
        db.drop_all()
        db.create_all()
        now = utcnow()
        for rank, (coin_id, symbol, categories, market_cap, volume, price, network, stable) in enumerate(ASSETS, start=1):
            db.session.add(MarketAsset(
                id=coin_id,
                symbol=symbol,
                name=f"{symbol} Asset",
                image=None,
                price_usd=price,
                market_cap=market_cap,
                market_cap_rank=rank,
                volume_24h=volume,
                change_24h=1.5,
                change_7d=4.2,
                categories=categories,
                network=network,
                is_stablecoin=stable,
                source="test",
                updated_at=now,
            ))
        db.session.commit()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def prices():
    for coin_id, symbol, categories, market_cap, volume, price, network, stable in ASSETS:
        yield coin_id, price


@pytest.fixture(autouse=True)
def mock_market(app, monkeypatch):
    """Serve deterministic prices and never touch the network in tests."""
    from app.services import eligibility, market, valuation

    state = {
        "prices": {
            coin_id: {
                "price": price,
                "market_cap": market_cap,
                "volume_24h": volume,
                "change_24h": 1.5,
                "updated_at": utcnow().isoformat() + "Z",
                "source": "live",
                "stale": False,
            }
            for coin_id, symbol, categories, market_cap, volume, price, network, stable in ASSETS
        },
        "stale": False,
        "missing": [],
        "as_of": utcnow().isoformat() + "Z",
        "source": "live",
    }

    def price_map(ids, refresh=True):
        ids = list(dict.fromkeys(ids or []))
        prices = {cid: dict(state["prices"][cid]) for cid in ids if cid in state["prices"]}
        missing = [cid for cid in ids if cid not in prices]
        return {
            "prices": prices,
            "missing": missing,
            "stale": state["stale"],
            "as_of": state["as_of"],
            "source": state["source"],
            "refresh": None,
        }

    monkeypatch.setattr(market, "price_map", price_map)
    monkeypatch.setattr(market, "ensure_universe", lambda: len(ASSETS))
    monkeypatch.setattr(eligibility.market, "price_map", price_map, raising=False)
    monkeypatch.setattr(valuation.market, "price_map", price_map, raising=False)
    monkeypatch.setattr(market, "refresh_prices", lambda *a, **k: {"updated": 0, "stale": False, "errors": []})
    app.config["TEST_PRICE_STATE"] = state
    return state


@pytest.fixture()
def client(app):
    return app.test_client()


def login_demo(client, name="Test Player"):
    response = client.post("/api/auth/demo", json={"display_name": name})
    assert response.status_code == 201, response.get_json()
    return response.get_json()["user"]


def new_client(app, name="Second Player"):
    c = app.test_client()
    return c, login_demo(c, name)


def create_league(client, auto_join=True, **overrides):
    payload = {
        "name": overrides.pop("name", "Friday Microcap Cup"),
        "description": "A test league with real rules.",
        "visibility": "public",
        "category": "all",
        "entry_fee_usd": 10,
        "starting_capital": 10000,
        "max_participants": 5,
        "min_participants": 2,
        "max_assets": 3,
        "duration_hours": 24,
        "start_in_hours": 1,
        "prize_structure": "top_three",
        "eligibility": {
            "preset": "all",
            "categories": [],
            "networks": [],
            "min_market_cap": None,
            "max_market_cap": None,
            "min_volume_24h": 100000,
            "exclude_stablecoins": True,
            "excluded_asset_ids": [],
        },
        "transfer_rules": {
            "allow_transfers": True,
            "free_transfers_per_week": 1,
            "extra_transfer_penalty_pct": 0.5,
            "lock_before_end_hours": 1,
        },
    }
    payload.update(overrides)
    response = client.post("/api/leagues", json=payload)
    assert response.status_code == 201, response.get_json()
    league = response.get_json()["league"]
    if auto_join:
        # Creating a league and joining it are separate operations. Legacy tests
        # opt into the explicit join here; the creator is never auto-enrolled by
        # the API itself.
        joined = client.post(f"/api/leagues/{league['id']}/join", json={})
        assert joined.status_code == 201, joined.get_json()
        league = joined.get_json()["league"]
    return league


def submit_portfolio(client, league_id, allocations):
    response = client.put(
        f"/api/leagues/{league_id}/portfolio",
        json={"allocations": [{"asset_id": aid, "allocation_pct": pct} for aid, pct in allocations]},
    )
    return response


def start_league(client, league_id):
    response = client.post(f"/api/leagues/{league_id}/start", json={})
    assert response.status_code == 200, response.get_json()
    return response.get_json()["league"]
