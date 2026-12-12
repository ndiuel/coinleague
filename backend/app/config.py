import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
INSTANCE_DIR = BASE_DIR / "instance"


def _bool(value, default=False):
    if value is None:
        return default
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "coinleague-dev-secret-change-me")
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL", f"sqlite:///{(INSTANCE_DIR / 'coinleague.db').as_posix()}"
    )
    # Render/Heroku style URLs
    if SQLALCHEMY_DATABASE_URI.startswith("postgres://"):
        SQLALCHEMY_DATABASE_URI = SQLALCHEMY_DATABASE_URI.replace("postgres://", "postgresql://", 1)
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}

    ENV = os.getenv("FLASK_ENV", "production")
    DEBUG = _bool(os.getenv("FLASK_DEBUG"), False)
    TESTING = False

    SESSION_COOKIE_NAME = "coinleague_session"
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = os.getenv("SESSION_COOKIE_SAMESITE", "Lax")
    SESSION_COOKIE_SECURE = _bool(os.getenv("SESSION_COOKIE_SECURE"), False)
    PERMANENT_SESSION_LIFETIME = 60 * 60 * 24 * 30

    CORS_ORIGINS = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]

    COINGECKO_API_KEY = os.getenv("COINGECKO_API_KEY", "").strip()
    COINGECKO_PLAN = os.getenv("COINGECKO_PLAN", "demo").strip().lower()
    COINGECKO_BASE_URL = os.getenv(
        "COINGECKO_BASE_URL",
        "https://pro-api.coingecko.com/api/v3"
        if COINGECKO_PLAN == "pro"
        else "https://api.coingecko.com/api/v3",
    )
    COINGECKO_MIN_INTERVAL_SECONDS = float(os.getenv("COINGECKO_MIN_INTERVAL_SECONDS", "1.3"))
    COINGECKO_CACHE_TTL_SECONDS = int(os.getenv("COINGECKO_CACHE_TTL_SECONDS", "180"))
    COINGECKO_TIMEOUT_SECONDS = int(os.getenv("COINGECKO_TIMEOUT_SECONDS", "20"))
    PRICE_STALE_AFTER_MINUTES = int(os.getenv("PRICE_STALE_AFTER_MINUTES", "30"))
    PRICE_REFRESH_SECONDS = int(os.getenv("PRICE_REFRESH_SECONDS", "60"))
    MARKET_REFRESH_MINUTES = int(os.getenv("MARKET_REFRESH_MINUTES", "10"))
    MARKET_UNIVERSE_LIMIT = int(os.getenv("MARKET_UNIVERSE_LIMIT", "250"))

    SOLANA_RPC_URL = os.getenv("SOLANA_RPC_URL", "https://api.devnet.solana.com")
    SOLANA_NETWORK = os.getenv("SOLANA_NETWORK", "devnet")
    SOLANA_EXPLORER_BASE = os.getenv("SOLANA_EXPLORER_BASE", "https://explorer.solana.com")
    SOLANA_MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"

    ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "coinleague-admin")
    FRONTEND_DIST = os.getenv(
        "FRONTEND_DIST", str((BASE_DIR.parent / "frontend" / "dist").resolve())
    )
    DEMO_SEED_FILE = os.getenv("DEMO_SEED_FILE", str((BASE_DIR / "seed_data" / "market_seed.json").resolve()))
    ENTRY_FEE_MODE = "simulated"
    RATELIMIT_ENABLED = _bool(os.getenv("RATELIMIT_ENABLED"), True)
    SENTRY_DSN = os.getenv("SENTRY_DSN", "").strip()
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")
    MAX_CONTENT_LENGTH = 1024 * 1024
    APP_VERSION = os.getenv("APP_VERSION", "1.0.0")
    PUBLIC_APP_URL = os.getenv("PUBLIC_APP_URL", "").rstrip("/")
    AUTO_SEED_DEMO = _bool(os.getenv("AUTO_SEED_DEMO"), True)
    AUTO_CREATE_DB = _bool(os.getenv("AUTO_CREATE_DB"), True)


class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    SECRET_KEY = "test-secret"
    RATELIMIT_ENABLED = False
    COINGECKO_API_KEY = ""
    SOLANA_RPC_URL = "http://127.0.0.1:9"
    AUTO_SEED_DEMO = False
    AUTO_CREATE_DB = True
