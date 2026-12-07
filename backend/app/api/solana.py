from flask import Blueprint, jsonify, request

from ..extensions import db
from ..models import BlockchainTransaction, League, PrizeDistribution, Wallet
from ..serializers import serialize_prize
from ..services import solana
from ..utils import as_int, current_user, error, get_json, iso, rate_limit, require_user


def register(bp: Blueprint):
    @bp.get("/solana/status")
    @rate_limit(60, 60)
    def solana_status():
        return jsonify(solana.status())

    @bp.get("/solana/transactions")
    @rate_limit(60, 60)
    def solana_transactions():
        user = require_user()
        rows = BlockchainTransaction.query.filter_by(user_id=user.id).order_by(
            BlockchainTransaction.verified_at.desc()
        ).limit(50).all()
        return jsonify({"transactions": [solana.serialize_tx(tx) for tx in rows]})

    @bp.get("/solana/balance/<address>")
    @rate_limit(30, 60)
    def balance(address):
        if len(address) < 32 or len(address) > 44:
            error("Invalid Solana address.", 422, "invalid_wallet")
        return jsonify(solana.wallet_balance(address))

    @bp.post("/solana/verify")
    @rate_limit(20, 60)
    def verify():
        user = require_user()
        data = get_json()
        signature = str(data.get("signature") or "").strip()
        memo_prefix = str(data.get("memo_prefix") or "coinleague:").strip()
        wallet_address = str(data.get("wallet_address") or "").strip() or None
        tx = solana.verify_transaction(
            signature,
            memo_prefix,
            user=user,
            kind="receipt",
            required_signer=wallet_address,
        )
        return jsonify({"transaction": solana.serialize_tx(tx), "confirmed": True})

    @bp.post("/leagues/<league_id>/prize-claim")
    @rate_limit(10, 60)
    def claim_prize(league_id):
        user = require_user()
        league = db.session.get(League, league_id) or League.query.filter_by(slug=league_id).first()
        if not league:
            error("League not found.", 404, "league_not_found")
        if league.status != "completed":
            error("Prizes open after settlement.", 409, "not_settled")
        prize = PrizeDistribution.query.filter_by(league_id=league.id, user_id=user.id).first()
        if not prize:
            error("You do not have a prize in this league.", 404, "no_prize")
        if prize.status == "claimed":
            return jsonify({"prize": serialize_prize(prize), "already_claimed": True})
        data = get_json()
        signature = str(data.get("tx_signature") or "").strip()
        wallet_address = str(data.get("wallet_address") or "").strip()
        tx = solana.verify_transaction(
            signature,
            "coinleague:prize:",
            user=user,
            league=league,
            kind="prize_claim",
            required_signer=wallet_address,
            memo_pattern=lambda memo: league.id in memo and str(prize.rank) in memo,
        )
        prize.status = "claimed"
        prize.tx_signature = tx.signature
        prize.claimed_at = __import__("app.utils", fromlist=["utcnow"]).utcnow()
        db.session.commit()
        return jsonify({
            "prize": serialize_prize(prize),
            "transaction": solana.serialize_tx(tx),
            "notice": "Devnet receipt verified. Prize amounts are simulated and are not transferred as money.",
        })

    @bp.get("/wallets")
    @rate_limit(60, 60)
    def wallets():
        user = require_user()
        rows = Wallet.query.filter_by(user_id=user.id).all()
        return jsonify({"wallets": [
            {"id": w.id, "address": w.address, "network": w.network,
             "is_primary": w.is_primary, "verified_at": iso(w.verified_at)}
            for w in rows
        ]})
