from flask import Blueprint, jsonify

from ..extensions import db
from ..models import Activity, League, LeagueParticipant, Portfolio
from ..serializers import league_summary, user_public
from ..services import market, valuation
from ..utils import as_float, current_user, iso, rate_limit, require_user, utcnow


def register(bp: Blueprint):
    @bp.get("/dashboard")
    @rate_limit(120, 60)
    def dashboard():
        user = require_user()
        valuation.sync_due_leagues(limit=3)
        participations = LeagueParticipant.query.filter_by(user_id=user.id).all()
        items = []
        for participation in participations:
            league = participation.league
            if not league:
                continue
            summary = league_summary(league, user)
            row = None
            board = None
            if league.status in ("live", "completed") and league.participants:
                board = valuation.build_leaderboard(league)
                row = next((r for r in board["rows"] if r["participant_id"] == participation.id), None)
            portfolio = Portfolio.query.filter_by(league_id=league.id, user_id=user.id).first()
            submitted = bool(portfolio and portfolio.is_submitted)
            summary["my_stats"] = {
                "rank": row["position"] if row else participation.rank,
                "return_pct": row["return_pct"] if row else 0.0,
                "adjusted_return_pct": row["adjusted_return_pct"] if row else 0.0,
                "value": row["value"] if row else as_float(portfolio.initial_value if portfolio else league.starting_capital),
                "movement": row["movement"] if row else 0,
                "portfolio_submitted": submitted,
                "asset_count": len(portfolio.assets) if portfolio else 0,
                "prize_usd": as_float(participation.prize_usd),
                "needs_portfolio": league.status == "open" and not submitted,
                "transfers_used": portfolio.transfer_count if portfolio else 0,
            }
            summary["price_as_of"] = board["price_as_of"] if board else None
            summary["prices_stale"] = board["prices_stale"] if board else False
            items.append(summary)
        items.sort(key=lambda l: (
            0 if l["status"] == "live" else 1 if l["status"] == "open" else 2,
            l["start_at"] or "",
        ))

        joined_ids = {i["id"] for i in items}
        recommended = (
            League.query
            .filter(League.visibility == "public", League.status == "open")
            .filter(League.id.notin_(joined_ids or [""]))
            .order_by(League.start_at.asc())
            .limit(12)
            .all()
        )
        recommended.sort(key=lambda l: (
            0 if l.start_at <= utcnow() else 1,
            l.start_at,
        ))
        recommended = [league_summary(l, user) for l in recommended[:3]]

        global_board = valuation.global_leaderboard(period="all")
        global_rank = next((r for r in global_board["rows"] if r["user"]["id"] == user.id), None)

        active = [i for i in items if i["status"] == "live"]
        avg_return = (
            sum(i["my_stats"]["adjusted_return_pct"] for i in active) / len(active)
            if active else 0.0
        )
        total_value = sum(i["my_stats"]["value"] for i in active)
        portfolio_count = sum(1 for i in active if i["my_stats"]["portfolio_submitted"])

        league_ids = [i["id"] for i in items]
        activities = []
        if league_ids:
            rows = (
                Activity.query
                .filter(Activity.league_id.in_(league_ids))
                .order_by(Activity.created_at.desc())
                .limit(12)
                .all()
            )
            activities = [
                {"id": a.id, "kind": a.kind, "message": a.message, "created_at": iso(a.created_at),
                 "league_id": a.league_id, "league_name": a.league.name if a.league else None}
                for a in rows
            ]

        return jsonify({
            "user": user_public(user),
            "leagues": items,
            "recommended": recommended,
            "summary": {
                "active_leagues": len(active),
                "open_leagues": sum(1 for i in items if i["status"] == "open"),
                "completed_leagues": sum(1 for i in items if i["status"] == "completed"),
                "avg_active_return_pct": round(avg_return, 4),
                "active_portfolio_value": round(total_value, 2),
                "portfolios_submitted": portfolio_count,
                "global_rank": global_rank["position"] if global_rank else None,
                "global_avg_return_pct": global_rank["avg_return_pct"] if global_rank else 0.0,
                "total_prizes_usd": round(sum(i["my_stats"]["prize_usd"] for i in items), 2),
            },
            "global_leaderboard": global_board["rows"][:5],
            "activities": activities,
            "market": market.market_status(),
            "server_time": iso(utcnow()),
        })
