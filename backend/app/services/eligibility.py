"""Long-tail league eligibility, normalised and enforced on the server."""
from __future__ import annotations

import copy
import re

from ..constants import DEFAULT_ELIGIBILITY, PRESETS
from ..extensions import db
from ..models import AssetSnapshot, MarketAsset, PortfolioAsset
from ..utils import ApiError, as_float, iso, utcnow
from . import market


def _clean_list(values, limit=30):
    if not isinstance(values, list):
        return []
    cleaned = []
    for value in values:
        if isinstance(value, str):
            text = value.strip()
            if text and text not in cleaned:
                cleaned.append(text[:80])
        if len(cleaned) >= limit:
            break
    return cleaned


def normalise_eligibility(raw, preset=None):
    raw = raw or {}
    preset_key = preset or raw.get("preset") or "all"
    if preset_key not in PRESETS:
        raise ApiError("Unknown league category preset.", 422, "invalid_eligibility")
    base = copy.deepcopy(PRESETS[preset_key])
    eligibility = copy.deepcopy(DEFAULT_ELIGIBILITY)
    eligibility["preset"] = preset_key
    eligibility["label"] = base["label"]
    eligibility["categories"] = list(base["categories"])
    eligibility["min_market_cap"] = base["min_market_cap"]
    eligibility["max_market_cap"] = base["max_market_cap"]
    eligibility["min_volume_24h"] = base["min_volume_24h"]
    eligibility["exclude_stablecoins"] = base["exclude_stablecoins"]

    if "categories" in raw:
        supplied_categories = _clean_list(raw.get("categories"))
        if supplied_categories or preset_key == "all":
            eligibility["categories"] = supplied_categories
    if "networks" in raw:
        eligibility["networks"] = _clean_list(raw.get("networks"))
    if "min_market_cap" in raw:
        value = raw.get("min_market_cap")
        eligibility["min_market_cap"] = None if value in (None, "") else max(0, as_float(value))
    if "max_market_cap" in raw:
        value = raw.get("max_market_cap")
        eligibility["max_market_cap"] = None if value in (None, "") else max(0, as_float(value))
    if "min_volume_24h" in raw:
        value = raw.get("min_volume_24h")
        eligibility["min_volume_24h"] = None if value in (None, "") else max(0, as_float(value))
    if "exclude_stablecoins" in raw:
        eligibility["exclude_stablecoins"] = bool(raw.get("exclude_stablecoins"))
    if "excluded_asset_ids" in raw:
        eligibility["excluded_asset_ids"] = _clean_list(raw.get("excluded_asset_ids"), limit=100)

    if (
        eligibility["min_market_cap"] is not None
        and eligibility["max_market_cap"] is not None
        and eligibility["min_market_cap"] > eligibility["max_market_cap"]
    ):
        raise ApiError("Minimum market cap cannot exceed maximum market cap.", 422, "invalid_eligibility")

    return eligibility


def asset_matches(asset, eligibility):
    cid = asset.id if isinstance(asset, MarketAsset) else asset.get("id")
    symbol = asset.symbol if isinstance(asset, MarketAsset) else asset.get("symbol")
    name = asset.name if isinstance(asset, MarketAsset) else asset.get("name")
    categories = (asset.categories if isinstance(asset, MarketAsset) else asset.get("categories")) or []
    network = asset.network if isinstance(asset, MarketAsset) else asset.get("network")
    market_cap = as_float(asset.market_cap if isinstance(asset, MarketAsset) else asset.get("market_cap"))
    volume = as_float(
        asset.volume_24h if isinstance(asset, MarketAsset)
        else (asset.get("volume_24h") or asset.get("total_volume"))
    )
    is_stable = bool(asset.is_stablecoin if isinstance(asset, MarketAsset) else asset.get("is_stablecoin"))

    if not cid:
        return False
    if cid in (eligibility.get("excluded_asset_ids") or []):
        return False
    if eligibility.get("exclude_stablecoins", True) and is_stable:
        return False
    min_cap = eligibility.get("min_market_cap")
    max_cap = eligibility.get("max_market_cap")
    if min_cap is not None and market_cap < float(min_cap):
        return False
    if max_cap is not None and market_cap > float(max_cap):
        return False
    min_volume = eligibility.get("min_volume_24h")
    if min_volume is not None and volume < float(min_volume):
        return False
    cats = set(eligibility.get("categories") or [])
    if cats and not cats.intersection({str(c) for c in categories}):
        return False
    networks = set(eligibility.get("networks") or [])
    if networks and network not in networks:
        return False
    return True


def eligible_market_assets(eligibility, query=None, limit=500):
    market.ensure_universe()
    q = MarketAsset.query
    if query:
        like = f"%{query.strip()}%"
        q = q.filter(db.or_(MarketAsset.name.ilike(like), MarketAsset.symbol.ilike(like), MarketAsset.id.ilike(like)))
    rows = q.order_by(MarketAsset.market_cap_rank.asc().nullslast()).all()
    return [a for a in rows if asset_matches(a, eligibility)][:limit]


def frozen_assets(league):
    return AssetSnapshot.query.filter_by(league_id=league.id).order_by(AssetSnapshot.market_cap.desc()).all()


def league_eligible_assets(league, query=None, limit=500):
    if league.frozen_at:
        rows = frozen_assets(league)
        if query:
            needle = query.lower()
            rows = [r for r in rows if needle in r.name.lower() or needle in r.symbol.lower() or needle in r.coingecko_id]
        return rows[:limit]
    eligibility = (league.rules.eligibility if league.rules else {}) or DEFAULT_ELIGIBILITY
    return eligible_market_assets(eligibility, query=query, limit=limit)


def league_allowed_ids(league):
    if league.frozen_at:
        return {a.coingecko_id for a in frozen_assets(league)}
    eligibility = (league.rules.eligibility if league.rules else {}) or DEFAULT_ELIGIBILITY
    return {a.id for a in eligible_market_assets(eligibility, limit=1000)}


def serialize_frozen_asset(asset):
    return {
        "id": asset.coingecko_id,
        "symbol": asset.symbol,
        "name": asset.name,
        "image": asset.image,
        "price": as_float(asset.price_at_freeze),
        "market_cap": as_float(asset.market_cap),
        "volume_24h": as_float(asset.volume_24h),
        "categories": asset.categories or [],
        "network": asset.network,
        "is_stablecoin": asset.is_stablecoin,
        "frozen_at": iso(asset.frozen_at),
        "frozen": True,
    }


def freeze_league_assets(league, price_lookup=None):
    """Snapshot the eligible universe and all held assets at league start."""
    if league.frozen_at:
        return frozen_assets(league)
    eligibility = (league.rules.eligibility if league.rules else {}) or DEFAULT_ELIGIBILITY
    assets = eligible_market_assets(eligibility, limit=1000)

    # Grandfather assets that were legitimately submitted before the freeze even
    # if the category feed shifted between submission and start.
    from ..models import Portfolio

    portfolio_ids = [p.id for p in Portfolio.query.filter_by(league_id=league.id).all()]
    if portfolio_ids:
        held = (
            db.session.query(PortfolioAsset.coingecko_id)
            .filter(PortfolioAsset.portfolio_id.in_(portfolio_ids))
            .distinct()
            .all()
        )
    held_ids = {row[0] for row in held}
    asset_map = {a.id: a for a in assets}
    for cid in held_ids - set(asset_map.keys()):
        extra = db.session.get(MarketAsset, cid)
        if extra:
            asset_map[cid] = extra

    if price_lookup is None:
        price_lookup = market.price_map(list(asset_map.keys()))["prices"]

    for asset in asset_map.values():
        price = (price_lookup.get(asset.id) or {}).get("price")
        if price is None:
            price = asset.price_usd
        db.session.add(
            AssetSnapshot(
                league_id=league.id,
                coingecko_id=asset.id,
                symbol=asset.symbol,
                name=asset.name,
                image=asset.image,
                categories=asset.categories or [],
                network=asset.network,
                market_cap=asset.market_cap,
                volume_24h=asset.volume_24h,
                price_at_freeze=price,
                is_stablecoin=asset.is_stablecoin,
            )
        )
    league.frozen_at = utcnow()
    db.session.commit()
    return frozen_assets(league)


def counts_by_category(assets):
    counts = {}
    for asset in assets:
        for cat in asset.categories or []:
            counts[cat] = counts.get(cat, 0) + 1
    return dict(sorted(counts.items(), key=lambda kv: kv[1], reverse=True))
