import functools
import re
import secrets
import string
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

from flask import current_app, g, jsonify, request, session


def utcnow():
    """Naive UTC timestamp (SQLite stores naive datetimes consistently)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso(value):
    if value is None:
        return None
    if isinstance(value, str):
        return value
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value.replace(microsecond=0).isoformat() + "Z"


def parse_dt(value):
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    text = str(value).strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def new_id():
    return uuid.uuid4().hex


def code(length=6):
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def slugify(text, suffix=None):
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    slug = slug[:48] or "league"
    if suffix:
        slug = f"{slug}-{suffix}"
    return slug


def short_address(address):
    if not address or len(address) < 10:
        return address or ""
    return f"{address[:4]}…{address[-4:]}"


def clamp(value, low, high):
    return max(low, min(high, value))


def as_float(value, default=0.0):
    try:
        if value is None:
            return default
        return float(value)
    except (TypeError, ValueError):
        return default


def as_int(value, default=0):
    try:
        if value is None or value == "":
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


def money(value):
    return round(as_float(value), 2)


def pct(value, digits=2):
    return round(as_float(value), digits)


class ApiError(Exception):
    def __init__(self, message, status=400, code="bad_request", details=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.details = details or {}


def error(message, status=400, code="bad_request", details=None):
    raise ApiError(message, status=status, code=code, details=details)


def get_json():
    data = request.get_json(silent=True)
    if data is None:
        error("Expected a JSON request body.", 400, "invalid_json")
    if not isinstance(data, dict):
        error("JSON body must be an object.", 400, "invalid_json")
    return data


def require_fields(data, fields):
    missing = [f for f in fields if data.get(f) in (None, "")]
    if missing:
        error(f"Missing required field(s): {', '.join(missing)}.", 422, "missing_fields", {"fields": missing})


def current_user():
    from .models import User

    user_id = session.get("user_id")
    if user_id:
        return db_get(User, user_id)
    return None


def db_get(model, ident):
    from .extensions import db

    return db.session.get(model, ident)


def login_user(user):
    session.permanent = True
    session["user_id"] = user.id


def require_user():
    user = current_user()
    if not user:
        error("Sign in with a wallet or demo mode to continue.", 401, "auth_required")
    return user


def is_admin():
    return bool(session.get("admin"))


def require_admin():
    if not is_admin():
        error("Administrator access required.", 403, "admin_required")
    return True


def admin_required(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        require_admin()
        return fn(*args, **kwargs)

    return wrapper


_rate_lock = threading.Lock()
_rate_buckets = {}


def rate_limit(limit=30, window=60, scope=None):
    """Small in-process fixed-window limiter. Good enough for a single web dyno."""

    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            if not current_app.config.get("RATELIMIT_ENABLED", True):
                return fn(*args, **kwargs)
            key = scope or f"{request.endpoint}:{request.remote_addr}"
            now = time.time()
            with _rate_lock:
                bucket = [t for t in _rate_buckets.get(key, []) if now - t < window]
                if len(bucket) >= limit:
                    retry = int(window - (now - bucket[0])) + 1
                    resp = jsonify({
                        "error": {
                            "code": "rate_limited",
                            "message": f"Too many requests. Try again in {retry}s.",
                        }
                    })
                    resp.status_code = 429
                    resp.headers["Retry-After"] = str(retry)
                    return resp
                bucket.append(now)
                _rate_buckets[key] = bucket
            return fn(*args, **kwargs)

        return wrapper

    return decorator


class RequestTimer:
    def __init__(self):
        self.started = time.time()


def paginate(query, default_per_page=20, max_per_page=100):
    page = max(1, as_int(request.args.get("page"), 1))
    per_page = clamp(as_int(request.args.get("per_page"), default_per_page), 1, max_per_page)
    total = query.order_by(None).count()
    items = query.offset((page - 1) * per_page).limit(per_page).all()
    return items, {
        "page": page,
        "per_page": per_page,
        "total": total,
        "pages": max(1, (total + per_page - 1) // per_page),
    }


def humanise_duration(hours):
    hours = as_int(hours)
    if hours % 24 == 0:
        days = hours // 24
        return f"{days} day{'s' if days != 1 else ''}"
    return f"{hours} hours"
