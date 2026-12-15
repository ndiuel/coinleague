from flask import Blueprint, jsonify, request

from ..extensions import db
from ..models import BlockchainTransaction, League, PrizeDistribution, Wallet
from ..serializers import serialize_prize
from ..services import escrow, solana
from ..utils import as_int, current_user, error, get_json, iso, rate_limit, require_user, utcnow


def register(bp: Blueprint):
    @bp.get("/solana/status")
    @rate_limit(60, 60)
    def solana_status():
        return jsonify(solana.status())

    @bp.get("/solana/config")
    @rate_limit(120, 60)
    def solana_config():
        return jsonify(escrow.config_payload())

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
        if not escrow.league_requires_escrow(league):
            error(
                "This league uses simulated credits. Prizes are not claimable on-chain.",
                409,
                "simulated_prizes",
            )
        if prize.status == "claimed":
            return jsonify({"prize": serialize_prize(prize), "already_claimed": True, "league": {"id": league.id}})
        data = get_json()
        signature = str(data.get("tx_signature") or "").strip()
        wallet_address = str(data.get("wallet_address") or "").strip()
        if not user.primary_wallet or not wallet_address or user.primary_wallet.address != wallet_address:
            error("Connect the winning wallet to claim this prize.", 403, "wallet_mismatch")
        if prize.amount_base_units <= 0:
            error("This prize has no Devnet USDC allocation.", 409, "zero_prize")
        result = escrow.verify_prize_claim(league, prize, signature, wallet_address, user)
        prize.status = "claimed"
        prize.tx_signature = result["signature"]
        prize.claimed_at = utcnow()
        db.session.commit()
        return jsonify({
            "prize": serialize_prize(prize),
            "notice": (
                f"Prize claimed on Solana Devnet: {escrow.usd_for_base_units(result['amount_base_units']):g} USDC "
                "transferred from the league vault to your wallet. Devnet tokens have no real monetary value."
            ),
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
