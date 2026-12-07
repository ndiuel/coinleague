import re
import secrets
from datetime import timedelta

from flask import Blueprint, jsonify, request, session

from ..extensions import db
from ..models import AuthNonce, User, Wallet, record_audit
from ..serializers import serialize_wallet, user_public
from ..services import solana
from ..utils import (
    ApiError,
    as_int,
    current_user,
    error,
    get_json,
    iso,
    login_user,
    rate_limit,
    require_fields,
    require_user,
    utcnow,
)

COLORS = ["blue", "violet", "teal", "amber", "rose", "green", "indigo", "orange"]


def _clean_handle(text, fallback="player"):
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")[:20]
    return slug or fallback


def unique_handle(base):
    candidate = _clean_handle(base)
    if len(candidate) < 3:
        candidate = f"{candidate}-{secrets.token_hex(2)}"
    handle = candidate
    suffix = 1
    while User.query.filter_by(handle=handle).first():
        suffix += 1
        handle = f"{candidate[:20]}-{suffix}" if suffix < 100 else f"{candidate[:14]}-{secrets.token_hex(2)}"
    return handle


def _pick_color(seed):
    return COLORS[as_int(seed, 0) % len(COLORS)]


def _create_user(display_name, is_demo=False, wallet_address=None):
    display_name = (display_name or "").strip()[:48]
    if not display_name:
        display_name = f"Player {secrets.token_hex(2).upper()}"
    user = User(
        display_name=display_name,
        handle=unique_handle(display_name),
        avatar_color=_pick_color(len(display_name) + (as_int(wallet_address[:2], 0) if wallet_address and wallet_address[:2].isdigit() else 0)),
        is_demo=is_demo,
        created_at=utcnow(),
        last_seen_at=utcnow(),
    )
    db.session.add(user)
    db.session.flush()
    return user


def _auth_payload(user):
    wallet = user.primary_wallet
    return {
        "user": user_public(user),
        "wallet": serialize_wallet(wallet),
        "mode": "demo" if user.is_demo else ("wallet" if wallet else "guest"),
        "admin": bool(session.get("admin")),
    }


def register(bp: Blueprint):
    @bp.get("/auth/session")
    @rate_limit(120, 60)
    def session_info():
        user = current_user()
        return jsonify({
            "authenticated": bool(user),
            "user": user_public(user) if user else None,
            "wallet": serialize_wallet(user.primary_wallet) if user else None,
            "mode": "demo" if user and user.is_demo else ("wallet" if user and user.primary_wallet else None),
            "admin": bool(session.get("admin")),
            "server_time": iso(utcnow()),
            "demo_available": True,
        })

    @bp.post("/auth/demo")
    @rate_limit(20, 60)
    def demo_login():
        data = get_json()
        name = str(data.get("display_name") or "").strip()
        if len(name) > 32:
            error("Display name must be 32 characters or fewer.", 422, "invalid_name")
        existing = current_user()
        if existing and existing.is_demo:
            existing.display_name = name or existing.display_name
            existing.last_seen_at = utcnow()
            db.session.commit()
            return jsonify({**_auth_payload(existing), "created": False})
        user = _create_user(name, is_demo=True)
        db.session.commit()
        login_user(user)
        record_audit("auth.demo_login", target=user.id, actor_id=user.id, ip=request.remote_addr)
        db.session.commit()
        return jsonify({**_auth_payload(user), "created": True, "notice": "Demo mode: no wallet or real funds required."}), 201

    @bp.post("/auth/wallet/nonce")
    @rate_limit(30, 60)
    def wallet_nonce():
        data = get_json()
        address = str(data.get("address") or "").strip()
        if not address or len(address) < 32 or len(address) > 44:
            error("A valid Solana wallet address is required.", 422, "invalid_wallet")
        try:
            raw = solana.b58decode(address)
            if len(raw) != 32:
                raise ValueError
        except (ApiError, ValueError):
            error("That does not look like a Solana public key.", 422, "invalid_wallet")
        nonce = secrets.token_hex(16)
        issued = utcnow()
        # Do not start this with the "… wants you to sign in with your Solana
        # account:" wording. Phantom treats that as a Sign-In With Solana
        # message and validates the first line as a domain; the app name is not
        # a domain, so it rejects the request as invalid formatting. Phantom's
        # own simple message recipe uses "Sign in to <App>" instead.
        message = (
            "Sign in to CoinLeague\n\n"
            f"Address: {address}\n"
            "This proves you own this wallet. It is a free signature: no transaction, "
            "no fees and no approval to move funds.\n\n"
            f"Timestamp: {iso(issued)}\n"
            f"Nonce: {nonce}\n"
            f"Domain: {request.host}\n"
            f"Network: {solana.current_app.config['SOLANA_NETWORK']}"
        )
        db.session.add(AuthNonce(
            address=address,
            nonce=nonce,
            message=message,
            expires_at=issued + timedelta(minutes=10),
        ))
        db.session.commit()
        return jsonify({"nonce": nonce, "message": message, "expires_at": iso(issued + timedelta(minutes=10))})

    @bp.post("/auth/wallet/verify")
    @rate_limit(30, 60)
    def wallet_verify():
        data = get_json()
        require_fields(data, ["address", "signature", "nonce"])
        address = str(data["address"]).strip()
        nonce_value = str(data["nonce"]).strip()
        nonce = AuthNonce.query.filter_by(nonce=nonce_value).first()
        if not nonce or nonce.address != address:
            error("Sign-in challenge not found. Request a new one.", 422, "nonce_missing")
        if nonce.used_at:
            error("This sign-in challenge has already been used.", 409, "nonce_used")
        if nonce.expires_at < utcnow():
            error("This sign-in challenge expired. Request a new one.", 422, "nonce_expired")
        solana.verify_signature_message(address, str(data["signature"]), nonce.message)
        nonce.used_at = utcnow()

        wallet = Wallet.query.filter_by(address=address).first()
        if wallet:
            user = wallet.user
            user.last_seen_at = utcnow()
        else:
            user = _create_user(f"Player {address[:4]}", is_demo=False, wallet_address=address)
            wallet = Wallet(
                user_id=user.id,
                address=address,
                network=solana.current_app.config["SOLANA_NETWORK"],
                is_primary=True,
                verified_at=utcnow(),
            )
            db.session.add(wallet)
        db.session.commit()
        login_user(user)
        record_audit("auth.wallet_login", target=user.id, actor_id=user.id,
                     meta={"address": address}, ip=request.remote_addr)
        db.session.commit()
        return jsonify({**_auth_payload(user), "created": bool(wallet.verified_at and not wallet.id is None)})

    @bp.post("/auth/logout")
    @rate_limit(60, 60)
    def logout():
        session.clear()
        return jsonify({"ok": True})

    @bp.patch("/auth/profile")
    @rate_limit(20, 60)
    def update_profile():
        user = require_user()
        data = get_json()
        if "display_name" in data:
            name = str(data.get("display_name") or "").strip()
            if len(name) < 2 or len(name) > 32:
                error("Display name must be between 2 and 32 characters.", 422, "invalid_name")
            user.display_name = name
        if "avatar_color" in data:
            color = str(data.get("avatar_color") or "")
            if color not in COLORS:
                error("Choose a valid avatar colour.", 422, "invalid_color")
            user.avatar_color = color
        user.last_seen_at = utcnow()
        db.session.commit()
        return jsonify(_auth_payload(user))

    @bp.get("/auth/colors")
    def colors():
        return jsonify({"colors": COLORS})
