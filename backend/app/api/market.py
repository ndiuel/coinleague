from flask import Blueprint, jsonify, request

from ..constants import CATEGORY_CHOICES, PRESETS
from ..extensions import db
from ..models import MarketAsset
from ..services import market
from ..services.coingecko import CoinGeckoError, client_state, get_client
from ..services.eligibility import (
    asset_matches,
    counts_by_category,
    normalise_eligibility,
)
from ..utils import as_float, as_int, error, get_json, iso, rate_limit, utcnow


def _csv_param(name):
    values = request.args.getlist(name)
    if not values:
        return []
    result = []
    for value in values:
        result.extend([part.strip() for part in value.split(",") if part.strip()])
    return result


def _filtered_assets():
    eligibility = {
        "categories": _csv_param("category"),
        "networks": _csv_param("network"),
        "min_market_cap": request.args.get("min_market_cap"),
        "max_market_cap": request.args.get("max_market_cap"),
        "min_volume_24h": request.args.get("min_volume") or request.args.get("min_volume_24h"),
        "exclude_stablecoins": request.args.get("exclude_stablecoins", "true").lower() != "false",
        "excluded_asset_ids": [],
    }
    search = (request.args.get("search") or "").strip()
    limit = min(250, max(1, as_int(request.args.get("limit"), 100)))
    page = max(1, as_int(request.args.get("page"), 1))
    sort = request.args.get("sort", "market_cap")
    assets = market.search_assets(query=search, limit=250)
    filtered = [a for a in assets if asset_matches(a, {
        **eligibility,
        "min_market_cap": as_float(eligibility["min_market_cap"]) if eligibility["min_market_cap"] else None,
        "max_market_cap": as_float(eligibility["max_market_cap"]) if eligibility["max_market_cap"] else None,
        "min_volume_24h": as_float(eligibility["min_volume_24h"]) if eligibility["min_volume_24h"] else None,
    })]
    if sort == "gainers":
        filtered.sort(key=lambda a: as_float(a.change_24h), reverse=True)
    elif sort == "losers":
        filtered.sort(key=lambda a: as_float(a.change_24h))
    elif sort == "volume":
        filtered.sort(key=lambda a: as_float(a.volume_24h), reverse=True)
    elif sort == "price":
        filtered.sort(key=lambda a: as_float(a.price_usd), reverse=True)
    else:
        filtered.sort(key=lambda a: (a.market_cap_rank is None, a.market_cap_rank or 9999))
    total = len(filtered)
    start = (page - 1) * limit
    rows = filtered[start:start + limit]
    return rows, {"page": page, "limit": limit, "total": total, "pages": max(1, (total + limit - 1) // limit)}


def register(bp: Blueprint):
    @bp.get("/market/assets")
    @rate_limit(120, 60)
    def market_assets():
        market.ensure_universe()
        rows, meta = _filtered_assets()
        return jsonify({
            "assets": [market.serialize_asset(a) for a in rows],
            "pagination": meta,
            "market": market.market_status(),
        })

    @bp.get("/market/assets/<asset_id>")
    @rate_limit(90, 60)
    def asset_detail(asset_id):
        market.ensure_universe()
        asset = db.session.get(MarketAsset, asset_id)
        if not asset:
            try:
                market.refresh_universe()
                asset = db.session.get(MarketAsset, asset_id)
            except Exception:
                asset = None
        if not asset:
            error("Asset not found in the local market universe.", 404, "asset_not_found")
        data = market.serialize_asset(asset)
        data["description"] = None
        data["links"] = {}
        data["platforms"] = asset.platforms or {}
        try:
            coin, meta = get_client().coin(asset_id)
            description = ((coin.get("description") or {}).get("en") or "").strip()
            data["description"] = description[:1200] or None
            data["links"] = {
                "homepage": (coin.get("links") or {}).get("homepage", [None])[0],
                "twitter": (coin.get("links") or {}).get("twitter_screen_name"),
                "subreddit": (coin.get("links") or {}).get("subreddit_url"),
            }
            data["platforms"] = (coin.get("platforms") or asset.platforms or {})
            data["genesis_date"] = coin.get("genesis_date")
            data["source"] = meta.get("source", "live")
        except CoinGeckoError as exc:
            data["detail_error"] = exc.message
        try:
            data["chart"] = market.history_for(asset_id, days=7)
        except CoinGeckoError as exc:
            data["chart"] = {"points": [], "error": exc.message}
        return jsonify({"asset": data, "market": market.market_status()})

    @bp.get("/market/chart/<asset_id>")
    @rate_limit(60, 60)
    def market_chart_route(asset_id):
        days = request.args.get("days", "7")
        if days not in ("1", "7", "30", "90", "365"):
            days = "7"
        try:
            data = market.history_for(asset_id, days=days)
        except CoinGeckoError as exc:
            error(f"Price history is temporarily unavailable: {exc.message}", 503, "market_unavailable")
        asset = db.session.get(MarketAsset, asset_id)
        return jsonify({
            "asset": market.serialize_asset(asset, include_sparkline=False) if asset else {"id": asset_id},
            "chart": data,
        })

    @bp.get("/market/prices")
    @rate_limit(180, 60)
    def live_prices():
        raw = (request.args.get("ids") or "").strip()
        ids = [part.strip() for part in raw.split(",") if part.strip()]
        if not ids:
            error("Pass at least one asset id in ?ids=.", 422, "missing_assets")
        if len(ids) > 50:
            error("Request at most 50 assets at a time.", 422, "too_many_assets")
        payload = market.price_map(ids)
        prices = [
            {
                "id": asset_id,
                "price": values["price"],
                "change_24h": values.get("change_24h", 0),
                "updated_at": values.get("updated_at"),
                "source": values.get("source"),
                "stale": values.get("stale", False),
            }
            for asset_id, values in payload["prices"].items()
        ]
        return jsonify({
            "prices": prices,
            "as_of": payload.get("as_of"),
            "source": payload.get("source"),
            "stale": payload.get("stale", False),
            "missing": payload.get("missing", []),
        })

    @bp.get("/market/categories")
    @rate_limit(60, 60)
    def market_categories():
        market.ensure_universe()
        rows = MarketAsset.query.all()
        counts = {}
        for asset in rows:
            for category in asset.categories or []:
                counts[category] = counts.get(category, 0) + 1
        choices = []
        for choice in CATEGORY_CHOICES:
            choices.append({**choice, "count": counts.get(choice["id"], 0)})
        extras = []
        try:
            api_rows, meta = get_client().categories_with_data()
            known = {c["id"] for c in choices}
            for row in sorted(api_rows, key=lambda r: as_float(r.get("market_cap")), reverse=True):
                cid = row.get("id")
                if cid and cid not in known and as_float(row.get("market_cap")) > 100_000_000:
                    extras.append({
                        "id": cid,
                        "label": row.get("name"),
                        "count": counts.get(cid, 0),
                        "market_cap": as_float(row.get("market_cap")),
                        "change_24h": as_float(row.get("market_cap_change_24h")),
                    })
                if len(extras) >= 12:
                    break
            source = meta.get("source", "live")
        except CoinGeckoError:
            source = "cache"
        return jsonify({
            "categories": choices,
            "trending_categories": extras[:8],
            "source": source,
            "presets": [
                {"id": key, "label": value["label"], "description": value["description"],
                 "short": value["short"], "color": value["color"]}
                for key, value in PRESETS.items()
            ],
        })

    @bp.get("/market/chart")
    def chart_alias():
        return error("Specify an asset id in the path.", 404, "missing_asset")

    @bp.get("/market/overview")
    @rate_limit(120, 60)
    def market_overview():
        market.ensure_universe()
        assets = MarketAsset.query.filter(MarketAsset.volume_24h >= 1_000_000).all()
        tradable = [a for a in assets if not a.is_stablecoin and a.market_cap and a.change_24h is not None]
        gainers = sorted(tradable, key=lambda a: as_float(a.change_24h), reverse=True)[:6]
        losers = sorted(tradable, key=lambda a: as_float(a.change_24h))[:6]
        top = MarketAsset.query.order_by(MarketAsset.market_cap_rank.asc().nullslast()).limit(6).all()
        return jsonify({
            "gainers": [market.serialize_asset(a) for a in gainers],
            "losers": [market.serialize_asset(a) for a in losers],
            "top": [market.serialize_asset(a) for a in top],
            "trending": market.trending_payload(),
            "global": market.global_payload(),
            "market": market.market_status(),
            "coingecko": client_state(),
        })

    @bp.get("/market/status")
    @rate_limit(120, 60)
    def market_status_route():
        return jsonify({
            "market": market.market_status(),
            "coingecko": client_state(),
            "server_time": iso(utcnow()),
        })

    @bp.post("/market/eligibility/preview")
    @rate_limit(60, 60)
    def eligibility_preview_route():
        data = get_json()
        eligibility = normalise_eligibility(data.get("eligibility") or data)
        market.ensure_universe()
        assets = market.search_assets(limit=250)
        matching = [a for a in assets if asset_matches(a, eligibility)]
        return jsonify({
            "eligibility": eligibility,
            "count": len(matching),
            "sample": [market.serialize_asset(a) for a in matching[:8]],
            "categories": dict(list(counts_by_category(matching).items())[:10]),
            "market": market.market_status(),
        })
