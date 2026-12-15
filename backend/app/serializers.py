from flask import current_app

from .constants import PRESETS, PRIZE_STRUCTURES, SCORING_METHOD
from .models import Portfolio
from .services import escrow
from .services.eligibility import frozen_assets, serialize_frozen_asset
from .services.market import serialize_asset
from .services.solana import explorer_url
from .services.valuation import prize_preview
from .utils import as_float, iso, utcnow


def user_public(user, include_wallet=True):
    if not user:
        return None
    wallet = user.primary_wallet
    return {
        "id": user.id,
        "handle": user.handle,
        "display_name": user.display_name,
        "avatar_color": user.avatar_color,
        "is_demo": bool(user.is_demo),
        "created_at": iso(user.created_at),
        "wallet_address": wallet.address if wallet and include_wallet else None,
        "wallet_network": wallet.network if wallet and include_wallet else None,
    }


def serialize_wallet(wallet):
    if not wallet:
        return None
    return {
        "id": wallet.id,
        "address": wallet.address,
        "network": wallet.network,
        "is_primary": wallet.is_primary,
        "verified_at": iso(wallet.verified_at),
        "explorer_url": explorer_url("") if wallet.network == "devnet" else None,
    }


def participant_user(participant):
    return {
        "id": participant.user.id if participant.user else None,
        "handle": participant.user.handle if participant.user else "unknown",
        "display_name": participant.user.display_name if participant.user else "Unknown",
        "avatar_color": participant.user.avatar_color if participant.user else "blue",
        "is_demo": participant.is_demo,
    }


def league_phase(league):
    now = utcnow()
    if league.status == "open":
        if now >= league.start_at:
            return "awaiting_players"
        return "open"
    if league.status == "live":
        if now >= league.end_at:
            return "settling"
        return "live"
    return league.status


def league_summary(league, viewer=None):
    preset = PRESETS.get(league.category, PRESETS["all"])
    rules = league.rules
    count = len(league.participants)
    prize = prize_preview(league, count)
    my_participation = None
    if viewer:
        my_participation = next((p for p in league.participants if p.user_id == viewer.id), None)
    phase = league_phase(league)
    mode = escrow.league_mode(league)
    escrow_payload = None
    if mode == "devnet" and league.escrow_address:
        escrow_payload = {
            "program_id": current_app.config.get("SOLANA_ESCROW_PROGRAM_ID"),
            "usdc_mint": current_app.config.get("SOLANA_USDC_MINT"),
            "escrow_address": league.escrow_address,
            "vault_address": league.vault_address,
            "treasury_wallet": league.treasury_wallet,
            "platform_fee_bps": int(league.platform_fee_bps or 0),
            "entry_fee_base_units": int(league.entry_fee_base_units or 0),
            "init_signature": league.escrow_init_signature,
            "close_signature": league.escrow_close_signature,
            "settle_signature": league.escrow_settle_signature,
            "cancel_signature": league.escrow_cancel_signature,
            "status": "settled" if league.escrow_settle_signature else ("cancelled" if league.escrow_cancel_signature else "open"),
            "created_at": iso(league.escrow_created_at),
            "settled_at": iso(league.escrow_settled_at),
            "cancelled_at": iso(league.escrow_cancelled_at),
        }
    return {
        "id": league.id,
        "slug": league.slug,
        "name": league.name,
        "description": league.description,
        "status": league.status,
        "phase": phase,
        "visibility": league.visibility,
        "category": league.category,
        "category_label": preset["label"],
        "category_short": preset["short"],
        "theme": league.theme,
        "entry_fee_usd": as_float(league.entry_fee_usd),
        "entry_fee_mode": mode,
        "entry_fee_base_units": int(league.entry_fee_base_units or 0),
        "platform_fee_bps": int(league.platform_fee_bps or 0),
        "gross_pool_usd": prize["gross_pool_usd"],
        "platform_fee_usd": prize["platform_fee_usd"],
        "net_pool_usd": prize["net_pool_usd"],
        "escrow": escrow_payload,
        "starting_capital": as_float(league.starting_capital),
        "max_participants": league.max_participants,
        "min_participants": league.min_participants,
        "participant_count": count,
        "spots_left": max(0, league.max_participants - count),
        "max_assets": rules.max_assets if rules else 5,
        "duration_hours": rules.duration_hours if rules else 168,
        "prize_structure": rules.prize_structure if rules else "top_three",
        "prize_label": PRIZE_STRUCTURES.get(rules.prize_structure if rules else "top_three", {}).get("label", ""),
        "prize_pool_usd": prize["pool_usd"],
        "start_at": iso(league.start_at),
        "end_at": iso(league.end_at),
        "created_at": iso(league.created_at),
        "settled_at": iso(league.settled_at),
        "creator": user_public(league.creator, include_wallet=False),
        "creator_handle": league.creator.handle if league.creator else None,
        "is_member": bool(my_participation),
        "my_participation": (
            {
                "id": my_participation.id,
                "status": my_participation.status,
                "rank": my_participation.rank,
                "entry_mode": my_participation.entry_mode,
                "payment_status": my_participation.payment_status,
                "payment_amount_base_units": int(my_participation.payment_amount_base_units or 0),
                "entry_tx_signature": my_participation.entry_tx_signature,
                "refund_signature": my_participation.refund_signature,
                "refunded_at": iso(my_participation.refunded_at),
                "joined_at": iso(my_participation.joined_at),
            }
            if my_participation else None
        ),
        "is_creator": bool(viewer and league.creator_id == viewer.id),
        "eligible_count": len(league.assets) if league.frozen_at else None,
        "onchain_registered": bool(league.onchain_registered),
        "onchain_signature": league.onchain_signature,
        "frozen_at": iso(league.frozen_at),
        "show_portfolios": league.show_portfolios,
        "is_demo": bool(league.is_demo),
        "avatar_pile": [participant_user(p) for p in sorted(league.participants, key=lambda p: p.joined_at)][:5],
    }


def league_detail(league, viewer=None, include_assets=True):
    data = league_summary(league, viewer)
    rules = league.rules
    eligibility = (rules.eligibility if rules else {}) or {}
    data.update({
        "rules": {
            "duration_hours": rules.duration_hours if rules else 168,
            "entry_fee_mode": escrow.league_mode(league),
            "prize_structure": rules.prize_structure if rules else "top_three",
            "prize_split": PRIZE_STRUCTURES.get(rules.prize_structure if rules else "top_three", {}).get("split", [60, 25, 15]),
            "max_assets": rules.max_assets if rules else 5,
            "min_asset_allocation_pct": rules.min_asset_allocation_pct if rules else 1,
            "transfer_rules": (rules.transfer_rules if rules else {}) or {},
            "eligibility": eligibility,
            "eligibility_label": PRESETS.get(eligibility.get("preset", "all"), PRESETS["all"])["label"],
        },
        "prize": prize_preview(league),
        "scoring": SCORING_METHOD,
        "invite_code": league.invite_code if viewer and league.creator_id == viewer.id else None,
        "invite_url": (
            f"/join/{league.invite_code}" if viewer and league.creator_id == viewer.id and league.invite_code else None
        ),
        "settlement": {
            "source": league.settlement_source,
            "note": league.settlement_note,
            "prices_locked": bool(league.settlement_prices),
            "tx_explorer": explorer_url("") if league.onchain_registered else None,
            "escrow_init_signature": league.escrow_init_signature,
            "escrow_settle_signature": league.escrow_settle_signature,
            "escrow_cancel_signature": league.escrow_cancel_signature,
            "escrow_settle_explorer": explorer_url(league.escrow_settle_signature) if league.escrow_settle_signature else None,
            "escrow_cancel_explorer": explorer_url(league.escrow_cancel_signature) if league.escrow_cancel_signature else None,
        },
        "description": league.description,
    })
    if include_assets:
        if league.frozen_at:
            data["eligible_preview"] = [serialize_frozen_asset(a) for a in frozen_assets(league)[:12]]
            data["eligible_count"] = len(league.assets)
        else:
            from .services.eligibility import eligible_market_assets

            assets = eligible_market_assets(eligibility, limit=120)
            data["eligible_preview"] = [serialize_asset(a) for a in assets[:12]]
            data["eligible_count"] = len(assets)
            data["category_breakdown"] = {}
            for asset in assets:
                for category in asset.categories or []:
                    data["category_breakdown"][category] = data["category_breakdown"].get(category, 0) + 1
    data["participant_count"] = len(league.participants)
    data["participants"] = [
        {
            **participant_user(p),
            "participant_id": p.id,
            "entry_mode": p.entry_mode,
            "payment_status": p.payment_status,
            "payment_amount_base_units": int(p.payment_amount_base_units or 0),
            "entry_tx_signature": p.entry_tx_signature,
            "joined_at": iso(p.joined_at),
            "status": p.status,
            "rank": p.rank,
            "prize_usd": as_float(p.prize_usd),
        }
        for p in sorted(league.participants, key=lambda p: p.joined_at)
    ]
    data["activities"] = [
        {
            "id": a.id,
            "kind": a.kind,
            "message": a.message,
            "created_at": iso(a.created_at),
        }
        for a in sorted(league_activities(league), key=lambda a: a.created_at, reverse=True)[:10]
    ]
    data["my_portfolio"] = None
    if viewer:
        portfolio = Portfolio.query.filter_by(league_id=league.id, user_id=viewer.id).first()
        if portfolio:
            data["my_portfolio"] = {
                "id": portfolio.id,
                "submitted_at": iso(portfolio.submitted_at),
                "updated_at": iso(portfolio.updated_at),
                "assets": [
                    {
                        "id": a.coingecko_id,
                        "symbol": a.symbol,
                        "name": a.name,
                        "image": a.image,
                        "allocation_pct": as_float(a.allocation_pct),
                        "side": (a.side or "long"),
                        "collateral_usd": as_float(a.collateral_usd),
                        "quantity": as_float(a.quantity),
                        "start_price": as_float(a.start_price),
                    }
                    for a in portfolio.assets
                ],
            }
    return data


def league_activities(league):
    from .models import Activity

    return Activity.query.filter_by(league_id=league.id).all()


def serialize_prize(prize):
    return {
        "rank": prize.rank,
        "pct": as_float(prize.pct),
        "amount_usd": as_float(prize.amount_usd),
        "amount_base_units": int(prize.amount_base_units or 0),
        "status": prize.status,
        "tx_signature": prize.tx_signature,
        "explorer_url": explorer_url(prize.tx_signature) if prize.tx_signature else None,
        "user": user_public(prize.user, include_wallet=False),
        "created_at": iso(prize.created_at),
        "claimed_at": iso(prize.claimed_at),
    }
