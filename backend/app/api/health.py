import time
from datetime import datetime

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import text

from ..extensions import db
from ..models import League, User
from ..services import market, solana
from ..services.coingecko import client_state, CoinGeckoError, get_client
from ..utils import iso, rate_limit, utcnow

_STARTED = time.time()


def register(bp: Blueprint):
    @bp.get("/health")
    @rate_limit(120, 60)
    def health():
        deep = request.args.get("deep") in ("1", "true")
        started = time.time()
        database = {"ok": False}
        try:
            db.session.execute(text("SELECT 1"))
            database = {
                "ok": True,
                "users": User.query.count(),
                "leagues": League.query.count(),
            }
        except Exception as exc:
            current_app.logger.exception("Health database check failed")
            database = {"ok": False, "error": str(exc)}
        market_payload = market.market_status()
        payload = {
            "status": "ok" if database.get("ok") else "degraded",
            "service": "coinleague-api",
            "version": current_app.config.get("APP_VERSION", "1.0.0"),
            "environment": current_app.config.get("ENV", "production"),
            "database": database,
            "market": market_payload,
            "coingecko": client_state(),
            "server_time": iso(utcnow()),
            "uptime_seconds": int(time.time() - _STARTED),
            "latency_ms": int((time.time() - started) * 1000),
        }
        if deep:
            try:
                get_client().ping()
                payload["coingecko"]["ping"] = "ok"
            except CoinGeckoError as exc:
                payload["coingecko"]["ping"] = "failed"
                payload["coingecko"]["ping_error"] = exc.message
            payload["solana"] = solana.status()
            if not payload["solana"].get("ok"):
                payload["status"] = "degraded"
        return jsonify(payload)

    @bp.get("/version")
    def version():
        return jsonify({
            "version": current_app.config.get("APP_VERSION", "1.0.0"),
            "name": "CoinLeague",
            "tagline": "Draft your portfolio. Challenge your friends. Rule the market.",
        })
