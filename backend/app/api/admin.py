import hmac

from flask import Blueprint, current_app, jsonify, request, session
from sqlalchemy import func

from ..extensions import db
from ..models import (
    Activity,
    AuditLog,
    BlockchainTransaction,
    League,
    LeagueParticipant,
    MarketPriceSnapshot,
    Portfolio,
    User,
)
from ..serializers import league_summary, serialize_prize, user_public
from ..services import market, solana
from ..services.coingecko import client_state
from ..services.valuation import (
    build_leaderboard,
    settle_league,
    start_league,
    sync_due_leagues,
    sync_league,
)
from ..utils import (
    as_int,
    current_user,
    error,
    get_json,
    iso,
    rate_limit,
    admin_required,
    utcnow,
)


def register(bp: Blueprint):
    @bp.post("/admin/login")
    @rate_limit(8, 300)
    def login():
        data = get_json()
        token = str(data.get("token") or "")
        if not token or not hmac.compare_digest(token, current_app.config["ADMIN_TOKEN"]):
            error("Invalid administrator token.", 401, "invalid_admin_token")
        session["admin"] = True
        session.permanent = True
        return jsonify({"admin": True})

    @bp.post("/admin/logout")
    def admin_logout():
        session.pop("admin", None)
        return jsonify({"admin": False})

    @bp.get("/admin/session")
    def admin_session():
        return jsonify({"admin": bool(session.get("admin"))})

    @bp.get("/admin/overview")
    @admin_required
    @rate_limit(60, 60)
    def admin_overview():
        now = utcnow()
        leagues = League.query.order_by(League.created_at.desc()).limit(50).all()
        due = League.query.filter(League.status.in_(["open", "live"])).filter(
            db.or_(
                db.and_(League.status == "open", League.start_at <= now),
                db.and_(League.status == "live", League.end_at <= now),
            )
        ).count()
        recent_audit = AuditLog.query.order_by(AuditLog.created_at.desc()).limit(20).all()
        pending_settlement = League.query.filter(
            League.status == "live", League.end_at <= now
        ).count()
        failed_settlements = AuditLog.query.filter(
            AuditLog.action == "league.settle_failed"
        ).order_by(AuditLog.created_at.desc()).limit(5).all()
        return jsonify({
            "counts": {
                "users": User.query.count(),
                "demo_users": User.query.filter_by(is_demo=True).count(),
                "leagues": League.query.count(),
                "open_leagues": League.query.filter_by(status="open").count(),
                "live_leagues": League.query.filter_by(status="live").count(),
                "completed_leagues": League.query.filter_by(status="completed").count(),
                "participants": LeagueParticipant.query.count(),
                "portfolios": Portfolio.query.count(),
                "price_snapshots": MarketPriceSnapshot.query.count(),
                "transactions": BlockchainTransaction.query.count(),
                "due_leagues": due,
            },
            "market": market.market_status(),
            "coingecko": client_state(),
            "solana": solana.status(),
            "leagues": [league_summary(l, current_user()) for l in leagues],
            "pending_settlement": pending_settlement,
            "failed_settlements": [
                {"id": a.id, "target": a.target, "meta": a.meta, "created_at": iso(a.created_at)}
                for a in failed_settlements
            ],
            "recent_audit": [
                {"id": a.id, "action": a.action, "target": a.target, "meta": a.meta,
                 "created_at": iso(a.created_at), "actor": user_public(a.actor, False) if a.actor else None}
                for a in recent_audit
            ],
            "server_time": iso(now),
        })

    @bp.get("/admin/leagues")
    @admin_required
    @rate_limit(60, 60)
    def admin_leagues():
        status = request.args.get("status")
        q = League.query.order_by(League.created_at.desc())
        if status:
            q = q.filter(League.status == status)
        rows = q.limit(200).all()
        return jsonify({"leagues": [league_summary(l) for l in rows]})

    @bp.get("/admin/leagues/<league_id>")
    @admin_required
    @rate_limit(60, 60)
    def inspect_league(league_id):
        league = db.session.get(League, league_id) or League.query.filter_by(slug=league_id).first()
        if not league:
            error("League not found.", 404, "league_not_found")
        board = build_leaderboard(league)
        participants = []
        for participant in league.participants:
            participants.append({
                "id": participant.id,
                "user": user_public(participant.user),
                "status": participant.status,
                "entry_mode": participant.entry_mode,
                "entry_tx_signature": participant.entry_tx_signature,
                "rank": participant.rank,
                "final_return_pct": participant.final_return_pct,
                "final_value": participant.final_value,
                "prize_usd": float(participant.prize_usd or 0),
                "portfolio_id": participant.portfolio_id,
                "portfolio_assets": [
                    {
                        "id": a.coingecko_id, "symbol": a.symbol,
                        "quantity": float(a.quantity or 0),
                        "start_price": float(a.start_price or 0),
                        "allocation_pct": a.allocation_pct,
                    }
                    for a in (participant.portfolio.assets if participant.portfolio else [])
                ],
            })
        txs = BlockchainTransaction.query.filter_by(league_id=league.id).all()
        return jsonify({
            "league": {
                "id": league.id, "name": league.name, "slug": league.slug, "status": league.status,
                "visibility": league.visibility, "is_demo": league.is_demo,
                "entry_fee_usd": float(league.entry_fee_usd or 0),
                "start_at": iso(league.start_at), "end_at": iso(league.end_at),
                "frozen_at": iso(league.frozen_at), "settled_at": iso(league.settled_at),
                "settlement_source": league.settlement_source,
                "settlement_note": league.settlement_note,
                "settlement_prices": league.settlement_prices,
                "onchain_signature": league.onchain_signature,
                "participant_count": len(league.participants),
            },
            "participants": participants,
            "leaderboard": board,
            "prizes": [serialize_prize(p) for p in league.prizes],
            "transactions": [solana.serialize_tx(tx) for tx in txs],
            "asset_snapshots": len(league.assets),
        })

    @bp.post("/admin/leagues/<league_id>/start")
    @admin_required
    @rate_limit(20, 60)
    def force_start(league_id):
        league = db.session.get(League, league_id) or League.query.filter_by(slug=league_id).first()
        if not league:
            error("League not found.", 404, "league_not_found")
        if league.status != "open":
            error("League is not open.", 409, "invalid_state")
        started = start_league(league, force=True)
        return jsonify({"started": started, "league": league_summary(league)})

    @bp.post("/admin/leagues/<league_id>/settle")
    @admin_required
    @rate_limit(20, 60)
    def force_settle(league_id):
        league = db.session.get(League, league_id) or League.query.filter_by(slug=league_id).first()
        if not league:
            error("League not found.", 404, "league_not_found")
        if league.status == "open":
            start_league(league, force=True)
        settle_league(league, force=True)
        return jsonify({"settled": league.status == "completed", "league": league_summary(league)})

    @bp.post("/admin/market/refresh")
    @admin_required
    @rate_limit(6, 300)
    def refresh_market():
        result = market.refresh_universe(force=True)
        return jsonify({"result": result, "market": market.market_status()})

    @bp.post("/admin/sync")
    @admin_required
    @rate_limit(30, 60)
    def sync():
        count = sync_due_leagues(limit=10)
        live = League.query.filter_by(status="live").all()
        for league in live:
            build_leaderboard(league, persist=True)
        return jsonify({"processed": count, "live_ranked": len(live), "market": market.market_status()})

    @bp.get("/admin/transactions")
    @admin_required
    @rate_limit(60, 60)
    def admin_transactions():
        rows = BlockchainTransaction.query.order_by(
            BlockchainTransaction.verified_at.desc()
        ).limit(100).all()
        return jsonify({"transactions": [
            {**solana.serialize_tx(tx),
             "user": user_public(tx.user, False) if tx.user else None,
             "league": tx.league.name if tx.league else None}
            for tx in rows
        ]})

    @bp.get("/admin/audit")
    @admin_required
    @rate_limit(60, 60)
    def admin_audit():
        rows = AuditLog.query.order_by(AuditLog.created_at.desc()).limit(as_int(
            request.args.get("limit"), 100
        )).all()
        return jsonify({"audit": [
            {"id": a.id, "action": a.action, "target": a.target, "meta": a.meta,
             "ip": a.ip, "created_at": iso(a.created_at),
             "actor": user_public(a.actor, False) if a.actor else None}
            for a in rows
        ]})

    @bp.get("/admin/activity")
    @admin_required
    @rate_limit(60, 60)
    def admin_activity():
        rows = Activity.query.order_by(Activity.created_at.desc()).limit(100).all()
        return jsonify({"activities": [
            {"id": a.id, "kind": a.kind, "message": a.message, "league_id": a.league_id,
             "created_at": iso(a.created_at)}
            for a in rows
        ]})
