"""Local market universe, price refresh and cached fallbacks.

The universe lives in SQL so eligibility can be evaluated server-side in one
place. CoinGecko remains the single source of market data.
"""
from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import current_app
from sqlalchemy import func

from ..constants import (
    NATIVE_NETWORKS,
    STABLECOIN_IDS,
    UNIVERSE_CATEGORIES,
)
from ..extensions import db
from ..models import MarketAsset, MarketPriceSnapshot
from ..utils import as_float, iso, utcnow
from .coingecko import CoinGeckoError, get_client

_refresh_lock = threading.Lock()

STABLECOIN_SYMBOLS = {
    "USDT", "USDC", "DAI", "FDUSD", "USDE", "USDS", "PYUSD", "TUSD", "USDD",
    "GUSD", "FRAX", "USDP", "RLUSD", "SUSDE", "SUSDS", "USD1", "USD0",
}


def _is_stablecoin(coin_id, symbol, categories=None):
    categories = categories or []
    if coin_id in STABLECOIN_IDS:
        return True
    if str(symbol or "").upper() in STABLECOIN_SYMBOLS:
        return True
    if "stablecoin" in coin_id.lower():
        return True
    return any("stablecoin" in str(c).lower() for c in categories)


def _network_for(coin_id, categories):
    if coin_id in NATIVE_NETWORKS:
        return NATIVE_NETWORKS[coin_id]
    cats = [str(c).lower() for c in (categories or [])]
    if any("solana" in c for c in cats):
        return "Solana"
    if any("base" in c for c in cats):
        return "Base"
    if any("arbitrum" in c for c in cats):
        return "Arbitrum"
    return "Other"


def _sparkline(market_row):
    raw = market_row.get("sparkline_in_7d") or {}
    prices = raw.get("price") if isinstance(raw, dict) else None
    if not prices:
        return None
    if len(prices) > 42:
        step = max(1, len(prices) // 42)
        prices = prices[::step][:42]
    return [round(as_float(p), 8) for p in prices]


def _upsert_asset(row, category_lookup, source="live"):
    coin_id = row.get("id")
    if not coin_id:
        return None
    asset = db.session.get(MarketAsset, coin_id)
    if asset is None:
        asset = MarketAsset(id=coin_id)
        db.session.add(asset)
    cats = set(category_lookup.get(coin_id, [])) | set(asset.categories or [])
    asset.symbol = str(row.get("symbol") or "").upper()[:20]
    asset.name = str(row.get("name") or coin_id)[:100]
    asset.image = row.get("image")
    asset.price_usd = as_float(row.get("current_price"))
    asset.market_cap = as_float(row.get("market_cap"))
    asset.market_cap_rank = row.get("market_cap_rank")
    asset.volume_24h = as_float(row.get("total_volume"))
    asset.change_24h = as_float(row.get("price_change_percentage_24h"))
    asset.change_7d = as_float(
        row.get("price_change_percentage_7d_in_currency", row.get("price_change_percentage_7d"))
    )
    asset.categories = sorted(cats)
    if asset.network in (None, "", "Other"):
        asset.network = _network_for(coin_id, cats)
    asset.is_stablecoin = _is_stablecoin(coin_id, asset.symbol, cats)
    spark = _sparkline(row)
    if spark:
        asset.sparkline = spark
    asset.source = source
    asset.updated_at = utcnow()
    if not asset.platforms:
        asset.platforms = {}
    return asset


_seed_lookup_cache = {"path": None, "mtime": None, "lookup": {}}


def _seed_category_lookup():
    """Category metadata from the captured CoinGecko snapshot.

    Category feeds are heavier and change slowly, so we refresh them only on
    explicit admin requests. This keeps routine price refreshes to one call.
    """
    path = Path(current_app.config["DEMO_SEED_FILE"])
    if not path.exists():
        return {}
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return {}
    if _seed_lookup_cache["path"] == str(path) and _seed_lookup_cache["mtime"] == mtime:
        return _seed_lookup_cache["lookup"]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    lookup = {
        row["id"]: row.get("categories") or []
        for row in data.get("assets", [])
        if row.get("id")
    }
    _seed_lookup_cache.update({"path": str(path), "mtime": mtime, "lookup": lookup})
    return lookup


def load_seed_assets():
    """Load the captured universe (including long-tail assets) into SQL."""
    path = Path(current_app.config["DEMO_SEED_FILE"])
    if not path.exists():
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    captured_at = data.get("captured_at") or iso(utcnow())
    try:
        captured = datetime.fromisoformat(captured_at.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        captured = utcnow()
    lookup = {row["id"]: row.get("categories") or [] for row in data.get("assets", []) if row.get("id")}
    for row in data.get("assets", []):
        if not row.get("id"):
            continue
        asset = _upsert_asset(row, lookup, source="seed")
        if asset and asset.price_usd is None:
            asset.updated_at = captured
    db.session.commit()
    return True


def refresh_universe(force=True, refresh_categories=False):
    """Refresh prices for the top of the market. One CoinGecko request by default."""
    with _refresh_lock:
        client = get_client()
        errors = []
        category_lookup = dict(_seed_category_lookup())
        main_rows = []
        try:
            main_rows, main_meta = client.markets(page=1, per_page=250, sparkline=False)
        except CoinGeckoError as exc:
            errors.append(exc.message)
            main_rows = []

        if not main_rows:
            try:
                main_rows, main_meta = client.markets(page=1, per_page=100, sparkline=False)
            except CoinGeckoError as exc:
                errors.append(exc.message)
                main_rows = []

        if not main_rows:
            return {
                "ok": False,
                "count": MarketAsset.query.count(),
                "errors": errors,
                "source": "none",
                "refreshed_at": None,
            }

        top_ids = {r.get("id") for r in main_rows}
        if refresh_categories:
            for category in UNIVERSE_CATEGORIES:
                try:
                    rows, meta = client.markets(
                        page=1, per_page=250, category=category, sparkline=False
                    )
                    for row in rows:
                        cid = row.get("id")
                        if not cid:
                            continue
                        category_lookup.setdefault(cid, [])
                        if category not in category_lookup[cid]:
                            category_lookup[cid] = list(category_lookup[cid]) + [category]
                        if cid not in top_ids:
                            main_rows.append(row)
                            top_ids.add(cid)
                except CoinGeckoError as exc:
                    errors.append(f"{category}: {exc.message}")

        for row in main_rows:
            _upsert_asset(row, category_lookup)

        db.session.commit()
        _record_top_snapshots(main_rows)
        if MarketAsset.query.count() < 50:
            load_seed_assets()
        return {
            "ok": True,
            "count": MarketAsset.query.count(),
            "errors": errors,
            "source": "live",
            "refreshed_at": iso(utcnow()),
            "categories_refreshed": bool(refresh_categories),
        }


def _record_top_snapshots(rows):
    ids = [r.get("id") for r in rows[:80] if r.get("id")]
    if not ids:
        return
    latest = dict(
        db.session.query(MarketPriceSnapshot.coingecko_id, func.max(MarketPriceSnapshot.captured_at))
        .filter(MarketPriceSnapshot.coingecko_id.in_(ids))
        .group_by(MarketPriceSnapshot.coingecko_id)
        .all()
    )
    now = utcnow()
    for row in rows[:80]:
        cid = row.get("id")
        if not cid:
            continue
        previous = latest.get(cid)
        if previous and now - previous < timedelta(minutes=4):
            continue
        db.session.add(
            MarketPriceSnapshot(
                coingecko_id=cid,
                price_usd=as_float(row.get("current_price")),
                market_cap=as_float(row.get("market_cap")),
                volume_24h=as_float(row.get("total_volume")),
                change_24h=as_float(row.get("price_change_percentage_24h")),
                source="live",
                captured_at=now,
            )
        )
    db.session.commit()


def load_seed_if_empty():
    if MarketAsset.query.count() >= 10:
        return False
    path = Path(current_app.config["DEMO_SEED_FILE"])
    if not path.exists():
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    captured = data.get("captured_at") or iso(utcnow())
    try:
        captured_at = datetime.fromisoformat(captured.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        captured_at = utcnow()
    for row in data.get("assets", []):
        if not row.get("id"):
            continue
        asset = _upsert_asset(row, {row.get("id"): row.get("categories", [])}, source="seed")
        asset.updated_at = captured_at
    db.session.commit()
    return True


def seed_metadata():
    path = Path(current_app.config["DEMO_SEED_FILE"])
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def ensure_universe():
    count = MarketAsset.query.count()
    if count < 50:
        load_seed_assets()
        count = MarketAsset.query.count()
    if count < 10:
        try:
            refresh_universe(force=True)
        except Exception:
            load_seed_if_empty()
    return MarketAsset.query.count()


def refresh_prices(ids=None, force=False):
    """Refresh prices for specific assets, or the top universe."""
    ensure_universe()
    client = get_client()
    now = utcnow()
    max_age = timedelta(minutes=2 if force else 3)
    if ids:
        assets = MarketAsset.query.filter(MarketAsset.id.in_(list(dict.fromkeys(ids)))).all()
        stale_ids = [
            a.id for a in assets
            if force or a.updated_at is None or now - a.updated_at > max_age
        ]
    else:
        assets = MarketAsset.query.order_by(MarketAsset.market_cap_rank.asc().nullslast()).limit(250).all()
        stale_ids = [a.id for a in assets if force or a.updated_at is None or now - a.updated_at > max_age]

    result = {"updated": 0, "missing": [], "errors": [], "source": "cache", "stale": False}
    if not stale_ids:
        result["stale"] = _is_stale(now, assets)
        return result

    updated_at = None
    for start in range(0, len(stale_ids), 100):
        batch = stale_ids[start:start + 100]
        try:
            prices, meta = client.simple_prices(batch)
            updated_at = meta.get("fetched_at")
            result["source"] = meta.get("source", "live")
            if meta.get("stale"):
                result["stale"] = True
                if meta.get("error"):
                    result["errors"].append(meta["error"])
        except CoinGeckoError as exc:
            result["errors"].append(exc.message)
            result["stale"] = True
            continue

        for cid, payload in prices.items():
            asset = db.session.get(MarketAsset, cid)
            if not asset or not isinstance(payload, dict):
                continue
            price = payload.get("usd")
            if price is None:
                result["missing"].append(cid)
                continue
            asset.price_usd = as_float(price)
            asset.market_cap = as_float(payload.get("usd_market_cap"), asset.market_cap or 0)
            asset.volume_24h = as_float(payload.get("usd_24h_vol"), asset.volume_24h or 0)
            asset.change_24h = as_float(payload.get("usd_24h_change"), asset.change_24h or 0)
            asset.updated_at = utcnow()
            asset.source = "live"
            result["updated"] += 1

        missing = [cid for cid in batch if cid not in prices]
        result["missing"].extend(missing)

    db.session.commit()
    _snapshot_prices(stale_ids)
    if result["source"] == "cache" and result["updated"]:
        result["stale"] = True
    return result


def _snapshot_prices(ids):
    if not ids:
        return
    now = utcnow()
    latest = dict(
        db.session.query(MarketPriceSnapshot.coingecko_id, func.max(MarketPriceSnapshot.captured_at))
        .filter(MarketPriceSnapshot.coingecko_id.in_(ids))
        .group_by(MarketPriceSnapshot.coingecko_id)
        .all()
    )
    for cid in ids:
        asset = db.session.get(MarketAsset, cid)
        if not asset or asset.price_usd is None:
            continue
        previous = latest.get(cid)
        if previous and now - previous < timedelta(minutes=60):
            continue
        db.session.add(
            MarketPriceSnapshot(
                coingecko_id=cid,
                price_usd=asset.price_usd,
                market_cap=asset.market_cap,
                volume_24h=asset.volume_24h,
                change_24h=asset.change_24h,
                source=asset.source or "live",
                captured_at=now,
            )
        )
    db.session.commit()


def _is_stale(now, assets):
    if not assets:
        return True
    newest = max((a.updated_at for a in assets if a.updated_at), default=None)
    if newest is None:
        return True
    limit = timedelta(minutes=current_app.config.get("PRICE_STALE_AFTER_MINUTES", 30))
    return now - newest > limit


def price_map(ids, refresh=True):
    ensure_universe()
    ids = list(dict.fromkeys([i for i in ids if i]))
    now = utcnow()
    assets = {a.id: a for a in MarketAsset.query.filter(MarketAsset.id.in_(ids)).all()}
    max_age = timedelta(seconds=current_app.config.get("PRICE_REFRESH_SECONDS", 60))
    need_refresh = [cid for cid in ids if cid not in assets or not assets[cid].updated_at or now - assets[cid].updated_at > max_age]
    refresh_result = None
    if refresh and need_refresh:
        refresh_result = refresh_prices(need_refresh, force=False)
    assets = {a.id: a for a in MarketAsset.query.filter(MarketAsset.id.in_(ids)).all()}
    stale_limit = timedelta(minutes=current_app.config.get("PRICE_STALE_AFTER_MINUTES", 30))
    prices = {}
    stale = False
    missing = []
    for cid in ids:
        asset = assets.get(cid)
        if not asset or asset.price_usd is None:
            missing.append(cid)
            continue
        is_stale = not asset.updated_at or now - asset.updated_at > stale_limit
        stale = stale or is_stale
        prices[cid] = {
            "price": as_float(asset.price_usd),
            "market_cap": as_float(asset.market_cap),
            "volume_24h": as_float(asset.volume_24h),
            "change_24h": as_float(asset.change_24h),
            "updated_at": iso(asset.updated_at),
            "source": asset.source if not is_stale else "cache",
            "stale": is_stale,
        }
    newest = max((a.updated_at for a in assets.values() if a.updated_at), default=None)
    return {
        "prices": prices,
        "missing": missing,
        "stale": stale,
        "as_of": iso(newest),
        "source": "live" if not stale else "cache",
        "refresh": refresh_result,
    }


def market_status():
    count = MarketAsset.query.count()
    newest = db.session.query(func.max(MarketAsset.updated_at)).scalar()
    stale = True
    as_of = iso(newest)
    if newest:
        stale = utcnow() - newest > timedelta(
            minutes=current_app.config.get("PRICE_STALE_AFTER_MINUTES", 30)
        )
    return {
        "asset_count": count,
        "as_of": as_of,
        "stale": stale,
        "source": "live" if not stale else "cache",
        "refresh_minutes": current_app.config.get("MARKET_REFRESH_MINUTES", 10),
    }


def serialize_asset(asset, prices=None, include_sparkline=True):
    price = prices.get(asset.id, {}).get("price") if prices else asset.price_usd
    return {
        "id": asset.id,
        "symbol": asset.symbol,
        "name": asset.name,
        "image": asset.image,
        "price": as_float(price if price is not None else asset.price_usd),
        "market_cap": as_float(asset.market_cap),
        "market_cap_rank": asset.market_cap_rank,
        "volume_24h": as_float(asset.volume_24h),
        "change_24h": as_float(asset.change_24h),
        "change_7d": as_float(asset.change_7d),
        "categories": asset.categories or [],
        "network": asset.network,
        "is_stablecoin": asset.is_stablecoin,
        "sparkline": (asset.sparkline or []) if include_sparkline else None,
        "updated_at": iso(asset.updated_at),
        "source": asset.source or "live",
    }


def search_assets(query=None, limit=80, filters=None):
    ensure_universe()
    q = MarketAsset.query
    if query:
        like = f"%{query.strip()}%"
        q = q.filter(db.or_(MarketAsset.name.ilike(like), MarketAsset.symbol.ilike(like), MarketAsset.id.ilike(like)))
    q = q.order_by(MarketAsset.market_cap_rank.asc().nullslast())
    rows = q.limit(max(1, min(limit, 250))).all()
    return rows


def trending_payload():
    client = get_client()
    try:
        data, meta = client.trending()
    except CoinGeckoError as exc:
        return {"coins": [], "error": exc.message, "stale": True}
    coins = []
    for item in data.get("coins", [])[:12]:
        coin = item.get("item") or {}
        cid = coin.get("id")
        asset = db.session.get(MarketAsset, cid) if cid else None
        coins.append({
            "id": cid,
            "symbol": str(coin.get("symbol") or "").upper(),
            "name": coin.get("name"),
            "image": coin.get("thumb") or coin.get("small"),
            "market_cap_rank": coin.get("market_cap_rank"),
            "price": as_float(asset.price_usd) if asset else None,
            "change_24h": as_float(asset.change_24h) if asset else None,
            "sparkline": asset.sparkline if asset else None,
        })
    return {"coins": [c for c in coins if c["id"]], "stale": meta.get("stale", False), "as_of": meta.get("fetched_at")}


def global_payload():
    client = get_client()
    try:
        data, meta = client.global_data()
    except CoinGeckoError as exc:
        return {"data": None, "error": exc.message, "stale": True}
    d = data.get("data", {})
    return {
        "data": {
            "total_market_cap_usd": as_float((d.get("total_market_cap") or {}).get("usd")),
            "total_volume_usd": as_float((d.get("total_volume") or {}).get("usd")),
            "market_cap_change_24h": as_float(d.get("market_cap_change_percentage_24h_usd")),
            "btc_dominance": as_float((d.get("market_cap_percentage") or {}).get("btc")),
            "eth_dominance": as_float((d.get("market_cap_percentage") or {}).get("eth")),
            "active_cryptocurrencies": d.get("active_cryptocurrencies"),
            "fear_greed": d.get("fear_and_greed_index"),
            "updated_at": d.get("updated_at"),
        },
        "stale": meta.get("stale", False),
        "as_of": meta.get("fetched_at"),
    }


def history_for(coin_id, days=7):
    client = get_client()
    data, meta = client.market_chart(coin_id, days=days)
    prices = data.get("prices", [])
    points = [{"t": p[0], "price": as_float(p[1])} for p in prices if isinstance(p, list) and len(p) >= 2]
    if len(points) > 80:
        step = max(1, len(points) // 80)
        points = points[::step]
    return {"points": points, "source": meta.get("source"), "stale": meta.get("stale", False),
            "as_of": meta.get("fetched_at")}


def historical_price_at(coin_id, timestamp):
    """Best real price at or before a timestamp, using stored snapshots or CoinGecko history."""
    snap = (
        MarketPriceSnapshot.query
        .filter(MarketPriceSnapshot.coingecko_id == coin_id)
        .filter(MarketPriceSnapshot.captured_at <= timestamp)
        .order_by(MarketPriceSnapshot.captured_at.desc())
        .first()
    )
    tolerance = timedelta(hours=12)
    if snap and timestamp - snap.captured_at <= tolerance:
        return as_float(snap.price_usd), "snapshot", snap.captured_at
    try:
        data = history_for(coin_id, days=30)
        candidates = [p for p in data["points"] if p["t"] / 1000 <= timestamp.timestamp()]
        if candidates:
            point = candidates[-1]
            when = datetime.fromtimestamp(point["t"] / 1000, tz=timezone.utc).replace(tzinfo=None)
            return point["price"], "history", when
    except CoinGeckoError:
        pass
    if snap:
        return as_float(snap.price_usd), "stale_snapshot", snap.captured_at
    return None, "missing", None
