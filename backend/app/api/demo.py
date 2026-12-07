import hmac

from flask import Blueprint, current_app, jsonify, request

from ..extensions import db
from ..models import League, LeagueInvitation, User
from ..serializers import league_summary, user_public
from ..services.seed_demo import seed_demo, wipe_demo_leagues
from ..utils import as_int, current_user, error, get_json, iso, rate_limit, utcnow


def _demo_payload():
    leagues = League.query.filter_by(is_demo=True).order_by(League.start_at.desc()).all()
    players = User.query.filter_by(is_demo=True).order_by(User.display_name).limit(24).all()
    private = next((l for l in leagues if l.invite_code == "DEMO26"), None)
    return {
        "seeded": bool(leagues),
        "leagues": [league_summary(l, current_user()) for l in leagues],
        "players": [user_public(p, include_wallet=False) for p in players],
        "league_count": len(leagues),
        "player_count": len(players),
        "private_league": league_summary(private, current_user()) if private else None,
        "private_invite": "DEMO26",
        "notice": (
            "Demo competitions are populated with fictional players and real CoinGecko market data. "
            "Starting prices are historical captures. Entry fees, prize pools and portfolio balances are simulated."
        ),
        "server_time": iso(utcnow()),
    }


def register(bp: Blueprint):
    @bp.get("/demo/status")
    @rate_limit(60, 60)
    def demo_status():
        return jsonify(_demo_payload())

    @bp.post("/demo/reset")
    @rate_limit(3, 300)
    def reset():
        data = get_json()
        supplied = str(data.get("admin_token") or request.headers.get("X-Admin-Token") or "")
        authorized = bool(__import__("flask").session.get("admin"))
        if not authorized and supplied:
            authorized = hmac.compare_digest(supplied, current_app.config["ADMIN_TOKEN"])
        if not authorized:
            error("Administrator access is required to reset the demo.", 403, "admin_required")
        result = seed_demo(reset=True)
        return jsonify({"result": result, "demo": _demo_payload()})

    @bp.get("/demo/invite")
    @rate_limit(60, 60)
    def demo_invite():
        league = League.query.filter_by(invite_code="DEMO26", is_demo=True).first()
        if not league:
            error("The demo invitation league is not seeded.", 404, "not_seeded")
        invitation = LeagueInvitation.query.filter_by(code="DEMO26").first()
        return jsonify({
            "league": league_summary(league, current_user()),
            "code": "DEMO26",
            "path": "/join/DEMO26",
            "uses": invitation.uses if invitation else len(league.participants),
        })
