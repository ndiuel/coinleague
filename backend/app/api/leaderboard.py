from flask import Blueprint, jsonify, request

from ..extensions import db
from ..models import Activity, League
from ..serializers import league_summary, user_public
from ..services import market, valuation
from ..utils import as_int, current_user, iso, rate_limit, utcnow


def register(bp: Blueprint):
    @bp.get("/leaderboard/global")
    @rate_limit(120, 60)
    def global_board():
        period = request.args.get("period", "all")
        if period not in ("all", "week"):
            period = "all"
        data = valuation.global_leaderboard(period=period)
        data["market"] = market.market_status()
        return jsonify(data)

    @bp.get("/stats")
    @rate_limit(120, 60)
    def stats():
        market_payload = market.global_payload()
        return jsonify({
            "platform": valuation.platform_stats(),
            "market": market_payload,
            "categories": [
                {"id": "ai", "label": "AI", "description": "Intelligence, agents and compute"},
                {"id": "defi", "label": "DeFi", "description": "On-chain finance"},
                {"id": "gaming", "label": "Gaming", "description": "Play-to-own worlds"},
                {"id": "meme", "label": "Meme", "description": "Pure community energy"},
                {"id": "solana", "label": "Solana", "description": "The high-speed ecosystem"},
                {"id": "rwa", "label": "RWA", "description": "Real assets, on-chain"},
            ],
            "server_time": iso(utcnow()),
        })

    @bp.get("/feed")
    @rate_limit(120, 60)
    def feed():
        user = current_user()
        rows = (
            Activity.query
            .join(League, League.id == Activity.league_id, isouter=True)
            .filter(db.or_(Activity.league_id.is_(None), League.visibility == "public"))
            .order_by(Activity.created_at.desc())
            .limit(as_int(request.args.get("limit"), 12))
            .all()
        )
        return jsonify({
            "activities": [
                {
                    "id": a.id,
                    "kind": a.kind,
                    "message": a.message,
                    "created_at": iso(a.created_at),
                    "league_id": a.league_id,
                    "league_name": a.league.name if a.league else None,
                    "user": user_public(a.user, include_wallet=False) if a.user else None,
                }
                for a in rows
            ]
        })
