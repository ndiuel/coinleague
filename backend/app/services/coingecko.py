"""Thin, defensive CoinGecko client.

All requests are made server-side. Responses are cached in the database so the
browser never talks to CoinGecko directly, and so the product degrades to
clearly-labelled cached data instead of crashing or inventing prices.
"""
from __future__ import annotations

import json
import threading
import time
from datetime import timedelta

import requests
from flask import current_app

from ..extensions import db
from ..models import MarketCache
from ..utils import iso, utcnow


class CoinGeckoError(Exception):
    def __init__(self, message, status=502, retryable=True):
        super().__init__(message)
        self.message = message
        self.status = status
        self.retryable = retryable


class _State:
    def __init__(self):
        self.lock = threading.Lock()
        self.last_call = 0.0
        self.last_success = None
        self.last_error = None
        self.last_error_at = None
        self.calls = 0
        self.cache_hits = 0
        self.failures = 0
        self.rate_limit_hits = 0


_state = _State()


def client_state():
    return {
        "last_success": iso(_state.last_success),
        "last_error": _state.last_error,
        "last_error_at": iso(_state.last_error_at),
        "calls": _state.calls,
        "cache_hits": _state.cache_hits,
        "failures": _state.failures,
        "rate_limit_hits": _state.rate_limit_hits,
        "configured": True,
        "plan": current_app.config.get("COINGECKO_PLAN", "demo"),
        "has_api_key": bool(current_app.config.get("COINGECKO_API_KEY")),
    }


class CoinGeckoClient:
    def __init__(self):
        self.base = current_app.config["COINGECKO_BASE_URL"].rstrip("/")
        self.key = current_app.config.get("COINGECKO_API_KEY", "")
        self.plan = current_app.config.get("COINGECKO_PLAN", "demo")
        self.min_interval = current_app.config.get("COINGECKO_MIN_INTERVAL_SECONDS", 1.3)
        self.timeout = current_app.config.get("COINGECKO_TIMEOUT_SECONDS", 20)
        self.default_ttl = current_app.config.get("COINGECKO_CACHE_TTL_SECONDS", 180)
        self.session = requests.Session()
        self.session.headers.update({"Accept": "application/json", "User-Agent": "CoinLeague/1.0"})
        if self.key:
            header = "x-cg-pro-api-key" if self.plan == "pro" else "x-cg-demo-api-key"
            self.session.headers.update({header: self.key})

    # ------------------------------------------------------------------ HTTP
    def _throttle(self):
        if self.min_interval <= 0:
            return
        with _state.lock:
            wait = self.min_interval - (time.time() - _state.last_call)
            if wait > 0:
                time.sleep(wait)
            _state.last_call = time.time()

    def _fetch(self, path, params=None):
        url = f"{self.base}{path}"
        params = params or {}
        last_error = None
        for attempt in range(3):
            self._throttle()
            _state.calls += 1
            try:
                resp = self.session.get(url, params=params, timeout=self.timeout)
            except requests.RequestException as exc:
                last_error = f"Network error contacting CoinGecko: {exc}"
                _state.failures += 1
                time.sleep(1.5 * (attempt + 1))
                continue

            if resp.status_code == 200:
                try:
                    data = resp.json()
                except ValueError:
                    last_error = "CoinGecko returned a non-JSON response."
                    _state.failures += 1
                    continue
                _state.last_success = utcnow()
                _state.last_error = None
                return data

            if resp.status_code == 429:
                _state.rate_limit_hits += 1
                _state.failures += 1
                last_error = "CoinGecko rate limit reached."
                retry_after = resp.headers.get("Retry-After")
                try:
                    delay = float(retry_after) if retry_after else 4.0 * (attempt + 1)
                except ValueError:
                    delay = 4.0 * (attempt + 1)
                time.sleep(min(delay, 20))
                continue

            if resp.status_code in (401, 403):
                _state.failures += 1
                raise CoinGeckoError(
                    "CoinGecko rejected the API credentials or this endpoint requires a higher plan.",
                    status=502,
                    retryable=False,
                )

            if resp.status_code == 404:
                raise CoinGeckoError("CoinGecko does not know that asset.", status=404, retryable=False)

            if resp.status_code >= 500:
                _state.failures += 1
                last_error = f"CoinGecko service error ({resp.status_code})."
                time.sleep(1.5 * (attempt + 1))
                continue

            _state.failures += 1
            raise CoinGeckoError(
                f"CoinGecko request failed ({resp.status_code}).", status=502, retryable=False
            )

        _state.last_error = last_error or "CoinGecko request failed."
        _state.last_error_at = utcnow()
        raise CoinGeckoError(last_error or "CoinGecko request failed.")

    def _cache_get(self, key):
        row = db.session.get(MarketCache, key)
        if not row:
            return None
        try:
            payload = json.loads(row.payload)
        except ValueError:
            return None
        return row, payload

    def _cache_set(self, key, payload, ttl, source="live"):
        now = utcnow()
        row = db.session.get(MarketCache, key)
        if row is None:
            row = MarketCache(key=key)
            db.session.add(row)
        row.payload = json.dumps(payload, separators=(",", ":"))
        row.fetched_at = now
        row.expires_at = now + timedelta(seconds=ttl)
        row.source = source
        row.status = "ok"
        row.error = None
        db.session.commit()
        return row

    def cached(self, path, params=None, ttl=None, allow_stale=True, validator=None):
        """Return (payload, meta). Uses fresh cache, then live API, then stale cache."""
        params = params or {}
        key = path
        if params:
            key += "?" + "&".join(f"{k}={params[k]}" for k in sorted(params) if params[k] is not None)
        key = key[:160]
        row = db.session.get(MarketCache, key)
        now = utcnow()
        if row and row.expires_at > now:
            try:
                payload = json.loads(row.payload)
                _state.cache_hits += 1
                return payload, {
                    "source": "cache",
                    "stale": False,
                    "fetched_at": iso(row.fetched_at),
                    "cached": True,
                }
            except ValueError:
                pass

        try:
            payload = self._fetch(path, params)
            if validator and not validator(payload):
                raise CoinGeckoError("CoinGecko returned an unexpected response shape.", retryable=False)
            self._cache_set(key, payload, ttl or self.default_ttl)
            return payload, {
                "source": "live",
                "stale": False,
                "fetched_at": iso(utcnow()),
                "cached": False,
            }
        except CoinGeckoError as exc:
            if allow_stale and row:
                try:
                    payload = json.loads(row.payload)
                    _state.cache_hits += 1
                    row.status = "stale"
                    row.error = exc.message
                    db.session.commit()
                    return payload, {
                        "source": "cache",
                        "stale": True,
                        "fetched_at": iso(row.fetched_at),
                        "cached": True,
                        "error": exc.message,
                    }
                except ValueError:
                    pass
            raise

    # --------------------------------------------------------------- methods
    def ping(self):
        return self._fetch("/ping")

    def markets(self, page=1, per_page=250, category=None, ids=None, sparkline=False,
                order="market_cap_desc", price_change_percentage="24h,7d"):
        params = {
            "vs_currency": "usd",
            "order": order,
            "per_page": min(int(per_page), 250),
            "page": page,
            "sparkline": "true" if sparkline else "false",
            "price_change_percentage": price_change_percentage,
        }
        if category:
            params["category"] = category
        if ids:
            params["ids"] = ",".join(ids[:250])
        ttl = 120 if not ids else 60

        def valid(data):
            return isinstance(data, list) and all(isinstance(x, dict) and "id" in x for x in data)

        return self.cached("/coins/markets", params, ttl=ttl, validator=valid)

    def simple_prices(self, ids):
        ids = [i for i in dict.fromkeys(ids) if i][:250]
        if not ids:
            return {}, {"source": "none", "stale": False, "fetched_at": iso(utcnow())}
        params = {
            "ids": ",".join(ids),
            "vs_currencies": "usd",
            "include_market_cap": "true",
            "include_24hr_vol": "true",
            "include_24hr_change": "true",
            "include_last_updated_at": "true",
        }

        def valid(data):
            return isinstance(data, dict) and all(isinstance(v, dict) for v in data.values())

        return self.cached("/simple/price", params, ttl=60, validator=valid)

    def coin(self, coin_id):
        return self.cached(
            f"/coins/{coin_id}",
            {"localization": "false", "tickers": "false", "market_data": "true",
             "community_data": "false", "developer_data": "false", "sparkline": "false"},
            ttl=900,
        )

    def market_chart(self, coin_id, days=7, interval=None):
        params = {"vs_currency": "usd", "days": days}
        if interval:
            params["interval"] = interval
        # Short TTL so the trading desk chart has a live tail without hammering
        # CoinGecko on every browser poll.
        return self.cached(f"/coins/{coin_id}/market_chart", params, ttl=60)

    def trending(self):
        def valid(data):
            return isinstance(data, dict) and isinstance(data.get("coins"), list)

        return self.cached("/search/trending", {}, ttl=300, validator=valid)

    def categories(self):
        def valid(data):
            return isinstance(data, list)

        return self.cached("/coins/categories/list", {}, ttl=86400, validator=valid)

    def categories_with_data(self):
        def valid(data):
            return isinstance(data, list)

        return self.cached("/coins/categories", {}, ttl=900, validator=valid)

    def global_data(self):
        def valid(data):
            return isinstance(data, dict) and isinstance(data.get("data"), dict)

        return self.cached("/global", {}, ttl=300, validator=valid)

    def search(self, query):
        def valid(data):
            return isinstance(data, dict) and isinstance(data.get("coins"), list)

        return self.cached("/search", {"query": query}, ttl=600, validator=valid)


def get_client():
    return CoinGeckoClient()
