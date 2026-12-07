from flask import Blueprint


def build_api_blueprint():
    api_bp = Blueprint("api", __name__, url_prefix="/api")

    from . import admin, auth, dashboard, demo, health, leaderboard, leagues, market, portfolios, solana

    auth.register(api_bp)
    market.register(api_bp)
    leagues.register(api_bp)
    portfolios.register(api_bp)
    leaderboard.register(api_bp)
    dashboard.register(api_bp)
    solana.register(api_bp)
    demo.register(api_bp)
    admin.register(api_bp)
    health.register(api_bp)
    return api_bp


def register_api(app):
    app.register_blueprint(build_api_blueprint())
