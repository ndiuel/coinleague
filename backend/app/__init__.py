import json
import logging
import os
import sys
import time
import uuid
from pathlib import Path

import click

from flask import Flask, g, jsonify, request, send_from_directory
from sqlalchemy.exc import IntegrityError
from werkzeug.exceptions import HTTPException

from .config import Config
from .extensions import cors, db, migrate
from .utils import ApiError, iso, utcnow


class JsonFormatter(logging.Formatter):
    def format(self, record):
        payload = {
            "ts": iso(utcnow()),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = getattr(g, "request_id", None) if hasattr(g, "request_id") else None
        if request_id:
            payload["request_id"] = request_id
        if hasattr(g, "path"):
            payload["path"] = g.get("path")
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(app):
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    app.logger.handlers = [handler]
    app.logger.setLevel(getattr(logging, app.config.get("LOG_LEVEL", "INFO").upper(), logging.INFO))
    app.logger.propagate = False
    logging.getLogger("werkzeug").setLevel(logging.WARNING)


def configure_monitoring(app):
    dsn = app.config.get("SENTRY_DSN")
    if not dsn:
        return
    try:
        import sentry_sdk
        from sentry_sdk.integrations.flask import FlaskIntegration

        sentry_sdk.init(dsn=dsn, integrations=[FlaskIntegration()],
                        environment=app.config.get("ENV", "production"),
                        release=app.config.get("APP_VERSION"))
        app.logger.info("Sentry error monitoring enabled")
    except Exception:
        app.logger.warning("SENTRY_DSN set but sentry-sdk is not installed")


def create_app(config_class=Config):
    app = Flask(__name__, static_folder=None)
    app.config.from_object(config_class)
    Path(app.instance_path).mkdir(parents=True, exist_ok=True)

    configure_logging(app)
    configure_monitoring(app)

    db.init_app(app)
    migrate.init_app(app, db)
    cors.init_app(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
        allow_headers=["Content-Type", "X-Admin-Token", "X-Request-ID"],
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    )

    from .models import League, User  # noqa: F401
    from .api import register_api

    register_api(app)

    @app.before_request
    def before_request():
        g.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        g.started = time.time()
        g.path = request.path
        if request.path.startswith("/api/") and request.method in ("POST", "PUT", "PATCH"):
            if request.content_type and "application/json" not in request.content_type:
                return jsonify({"error": {"code": "invalid_content_type",
                                          "message": "Send JSON with Content-Type: application/json."}}), 415

    @app.after_request
    def after_request(response):
        response.headers["X-Request-ID"] = getattr(g, "request_id", "")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if response.status_code in (200, 304):
            if request.path.startswith("/assets/") or request.path.startswith("/fonts/"):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            elif not request.path.startswith("/api/"):
                response.headers["Cache-Control"] = "no-cache"
        if request.is_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        if request.path.startswith("/api/") and not request.path.startswith("/api/health"):
            duration = int((time.time() - getattr(g, "started", time.time())) * 1000)
            app.logger.info("api_request", extra={
                "method": request.method,
                "status": response.status_code,
                "duration_ms": duration,
            })
        return response

    @app.errorhandler(ApiError)
    def api_error(exc):
        return jsonify({
            "error": {
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
                "request_id": getattr(g, "request_id", None),
            }
        }), exc.status

    @app.errorhandler(404)
    def not_found(exc):
        if request.path.startswith("/api/"):
            return jsonify({"error": {"code": "not_found", "message": "API route not found."}}), 404
        return serve_spa("")

    @app.errorhandler(405)
    def method_not_allowed(exc):
        return jsonify({"error": {"code": "method_not_allowed",
                                  "message": f"{request.method} is not allowed for this endpoint."}}), 405

    @app.errorhandler(IntegrityError)
    def integrity_error(exc):
        db.session.rollback()
        app.logger.warning("Database integrity error: %s", exc)
        return jsonify({"error": {"code": "conflict",
                                  "message": "That action conflicts with an existing record. Refresh and try again."}}), 409

    @app.errorhandler(Exception)
    def unhandled_error(exc):
        if isinstance(exc, HTTPException):
            return jsonify({"error": {"code": "http_error", "message": exc.description}}), exc.code
        db.session.rollback()
        app.logger.exception("Unhandled error on %s %s", request.method, request.path)
        return jsonify({
            "error": {
                "code": "server_error",
                "message": "Something went wrong on our side. Please retry.",
                "request_id": getattr(g, "request_id", None),
            }
        }), 500

    frontend_dist = Path(app.config["FRONTEND_DIST"])

    def serve_spa(path):
        if path.startswith("api/"):
            return jsonify({"error": {"code": "not_found", "message": "API route not found."}}), 404
        index = frontend_dist / "index.html"
        if not index.exists():
            return (
                "<!doctype html><html><body style='font-family:system-ui;padding:40px'>"
                "<h1>CoinLeague API</h1>"
                "<p>The API is running. Build the frontend with <code>npm run build</code> "
                "or run the Vite dev server on port 5173.</p>"
                "<p><a href='/api/health'>API health</a></p></body></html>"
            ), 200
        candidate = frontend_dist / path
        if path and candidate.is_file():
            return send_from_directory(frontend_dist, path)
        return send_from_directory(frontend_dist, "index.html")

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def spa(path):
        return serve_spa(path)

    @app.cli.command("seed-demo")
    @click.option("--reset/--no-reset", default=None, help="Reset existing demo leagues first.")
    def seed_demo_command(reset):
        """Seed the demo competitions. Non-interactive on an empty database."""
        from .models import League
        from .services.seed_demo import seed_demo

        has_demo = League.query.filter_by(is_demo=True).count() > 0
        if reset is None:
            reset = click.confirm("Reset existing demo leagues?", default=False) if has_demo else False
        result = seed_demo(reset=reset)
        print(json.dumps(result, indent=2, default=str))

    @app.cli.command("market-refresh")
    def market_refresh_command():
        """Refresh the CoinGecko market universe and prices."""
        from .services import market

        result = market.refresh_universe(force=True)
        print(json.dumps(result, indent=2, default=str))

    @app.cli.command("league-tick")
    def league_tick_command():
        """Start due leagues, settle finished ones and persist live ranks."""
        from .models import League
        from .services.valuation import build_leaderboard, sync_due_leagues

        processed = sync_due_leagues(limit=20)
        live = League.query.filter_by(status="live").all()
        for league in live:
            build_leaderboard(league, persist=True)
        print(json.dumps({"processed": processed, "live_ranked": len(live)}, indent=2))

    @app.cli.command("demo-reset")
    def demo_reset_command():
        """Completely rebuild the demo competitions."""
        from .services.seed_demo import seed_demo

        print(json.dumps(seed_demo(reset=True), indent=2, default=str))

    with app.app_context():
        if app.config.get("AUTO_CREATE_DB", True):
            db.create_all()
        if app.config.get("AUTO_SEED_DEMO", True) and not app.config.get("TESTING"):
            try:
                from .services.seed_demo import ensure_demo_seeded

                ensure_demo_seeded()
            except Exception:
                app.logger.exception("Automatic demo seeding failed; the API will still start")

    return app
