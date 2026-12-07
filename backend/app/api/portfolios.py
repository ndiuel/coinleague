from datetime import timedelta

from flask import Blueprint, jsonify
from sqlalchemy.exc import IntegrityError

from ..extensions import db
from ..models import (
    AssetSnapshot,
    League,
    LeagueParticipant,
    Portfolio,
    PortfolioAsset,
    PortfolioTransaction,
    record_activity,
)
from ..serializers import league_detail, user_public
from ..services import market
from ..services.eligibility import league_allowed_ids
from ..services.valuation import build_leaderboard, evaluate_portfolio, sync_league
from ..utils import (
    ApiError,
    as_float,
    as_int,
    current_user,
    error,
    get_json,
    iso,
    rate_limit,
    require_user,
    utcnow,
)


def _league_or_404(league_id):
    league = db.session.get(League, league_id) or League.query.filter_by(slug=league_id).first()
    if not league:
        error("League not found.", 404, "league_not_found")
    return league


def _participant(league, user):
    return LeagueParticipant.query.filter_by(league_id=league.id, user_id=user.id).first()


def _normalise_allocations(raw_allocations, max_assets, min_allocation):
    if not isinstance(raw_allocations, list) or not raw_allocations:
        error("Add at least one asset to your portfolio.", 422, "empty_portfolio")
    if len(raw_allocations) > max_assets:
        error(f"This league allows at most {max_assets} assets.", 422, "too_many_assets")
    allocations = []
    seen = set()
    total = 0.0
    for item in raw_allocations:
        if not isinstance(item, dict):
            error("Each allocation must be an object.", 422, "invalid_allocation")
        asset_id = str(item.get("asset_id") or item.get("id") or "").strip()
        if not asset_id:
            error("Every allocation needs an asset id.", 422, "invalid_allocation")
        if asset_id in seen:
            error("Duplicate assets are not allowed.", 422, "duplicate_asset")
        seen.add(asset_id)
        try:
            allocation = float(item.get("allocation_pct", item.get("pct")))
        except (TypeError, ValueError):
            error("Allocation percentages must be numbers.", 422, "invalid_allocation")
        if allocation <= 0:
            error("Allocations must be greater than zero.", 422, "invalid_allocation")
        if allocation < min_allocation:
            error(
                f"Each asset needs at least {min_allocation:g}% allocation.",
                422,
                "allocation_too_small",
            )
        if allocation > 100:
            error("Allocation cannot exceed 100%.", 422, "invalid_allocation")
        allocations.append({"asset_id": asset_id, "allocation_pct": round(allocation, 4)})
        total += allocation
    if abs(total - 100) > 0.51:
        error(
            f"Allocations must total 100% (currently {total:.2f}%).",
            422,
            "allocation_total",
            {"total": round(total, 4)},
        )
    # Normalise to exactly 100 without changing any visible percentage.
    delta = 100 - total
    allocations[-1]["allocation_pct"] = round(allocations[-1]["allocation_pct"] + delta, 4)
    if allocations[-1]["allocation_pct"] <= 0:
        error("Allocation percentages must stay above zero.", 422, "invalid_allocation")
    return allocations


def _asset_meta(league, ids):
    if league.frozen_at:
        rows = AssetSnapshot.query.filter(
            AssetSnapshot.league_id == league.id, AssetSnapshot.coingecko_id.in_(ids)
        ).all()
        return {
            row.coingecko_id: {
                "symbol": row.symbol,
                "name": row.name,
                "image": row.image,
            }
            for row in rows
        }
    rows = market.MarketAsset.query.filter(market.MarketAsset.id.in_(ids)).all()
    return {row.id: {"symbol": row.symbol, "name": row.name, "image": row.image} for row in rows}


def _portfolio_payload(league, participant, prices_payload=None):
    participant = participant or None
    if not participant:
        return None
    prices_payload = prices_payload or market.price_map(
        [a.coingecko_id for a in participant.portfolio.assets] if participant.portfolio else []
    )
    evaluation = evaluate_portfolio(league, participant, prices_payload["prices"])
    rules = league.rules
    transfer_rules = (rules.transfer_rules if rules else {}) or {}
    lock_hours = as_int(transfer_rules.get("lock_before_end_hours"), 24)
    now = utcnow()
    locked_for_transfers = bool(
        league.status == "live" and league.end_at and now >= league.end_at - timedelta(hours=lock_hours)
    )
    can_edit = league.status == "open"
    if league.status == "live" and transfer_rules.get("allow_transfers", True) and not locked_for_transfers:
        can_edit = bool(evaluation["frozen"] and evaluation["submitted"])
    portfolio = participant.portfolio
    used_transfers = 0
    if portfolio:
        window_start = now - timedelta(days=7)
        used_transfers = PortfolioTransaction.query.filter(
            PortfolioTransaction.portfolio_id == portfolio.id,
            PortfolioTransaction.kind == "transfer",
            PortfolioTransaction.created_at >= window_start,
        ).count()
    free = as_int(transfer_rules.get("free_transfers_per_week"), 5)
    capital = as_float(league.starting_capital, 10000)
    return {
        **evaluation,
        "league_id": league.id,
        "user": user_public(participant.user),
        "starting_capital": capital,
        "available_capital": max(0.0, capital - evaluation["value"]) if league.status == "open" else 0.0,
        "invested_capital": evaluation["value"] if league.status != "open" else sum(
            a["value"] for a in evaluation["assets"]
        ),
        "can_edit": can_edit,
        "edit_locked_reason": (
            None if can_edit else
            ("League has not started yet." if league.status == "open" else
             "Portfolios lock 24 hours before settlement." if locked_for_transfers else
             "Transfers are frozen for this league." if league.status == "live" else
             "This league is finished.")
        ),
        "price_as_of": prices_payload.get("as_of"),
        "price_source": prices_payload.get("source"),
        "prices_stale": prices_payload.get("stale", False),
        "missing_prices": prices_payload.get("missing", []),
        "rules": {
            "max_assets": rules.max_assets if rules else 5,
            "min_asset_allocation_pct": rules.min_asset_allocation_pct if rules else 1,
            "transfer_rules": transfer_rules,
            "lock_before_end_hours": lock_hours,
        },
        "transfer_budget": {
            "used_last_7_days": used_transfers,
            "free_per_week": free,
            "free_remaining": max(0, free - used_transfers),
            "extra_penalty_pct": as_float(transfer_rules.get("extra_transfer_penalty_pct"), 0.5),
            "total_transfers": portfolio.transfer_count if portfolio else 0,
            "penalty_pct": as_float(portfolio.penalty_pct) if portfolio else 0.0,
            "locked_before_end_hours": lock_hours,
        },
        "transactions": [
            {
                "id": tx.id,
                "kind": tx.kind,
                "symbol": tx.symbol,
                "quantity_delta": as_float(tx.quantity_delta),
                "price_usd": as_float(tx.price_usd),
                "value_usd": as_float(tx.value_usd),
                "penalty_pct": as_float(tx.penalty_pct),
                "note": tx.note,
                "created_at": iso(tx.created_at),
            }
            for tx in (portfolio.transactions[:50] if portfolio else [])
        ],
    }


def register(bp: Blueprint):
    @bp.get("/leagues/<league_id>/portfolio")
    @rate_limit(120, 60)
    def get_portfolio(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        sync_league(league)
        participant = _participant(league, user)
        if not participant:
            error("Join this league before building a portfolio.", 403, "not_participant")
        return jsonify({
            "portfolio": _portfolio_payload(league, participant),
            "league": league_detail(league, user, include_assets=False),
        })

    @bp.put("/leagues/<league_id>/portfolio")
    @rate_limit(30, 60)
    def save_portfolio(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        sync_league(league)
        db.session.refresh(league)
        participant = _participant(league, user)
        if not participant:
            error("Join this league before building a portfolio.", 403, "not_participant")
        if league.status not in ("open", "live"):
            error("This league is not accepting portfolio changes.", 409, "league_closed")
        rules = league.rules
        max_assets = rules.max_assets if rules else 5
        min_allocation = rules.min_asset_allocation_pct if rules else 1
        data = get_json()
        allocations = _normalise_allocations(
            data.get("allocations") or data.get("assets") or [], max_assets, min_allocation
        )
        ids = [a["asset_id"] for a in allocations]
        allowed = league_allowed_ids(league)
        ineligible = [asset_id for asset_id in ids if asset_id not in allowed]
        if ineligible:
            error(
                "Some selected assets are not eligible for this league: " + ", ".join(ineligible[:4]),
                422,
                "asset_not_eligible",
                {"assets": ineligible},
            )
        prices_payload = market.price_map(ids)
        if prices_payload.get("stale"):
            error(
                "Live market prices are older than the safety window. Portfolio changes are paused "
                "until CoinGecko data refreshes. Cached values are still shown, but we will not lock them in.",
                409,
                "prices_stale",
                {"as_of": prices_payload.get("as_of")},
            )
        missing = [asset_id for asset_id in ids if not (prices_payload["prices"].get(asset_id) or {}).get("price")]
        if missing:
            error(
                "No current price is available for: " + ", ".join(missing[:4]) + ". Remove these assets and retry.",
                422,
                "price_unavailable",
                {"assets": missing},
            )
        prices = prices_payload["prices"]
        meta = _asset_meta(league, ids)
        now = utcnow()
        portfolio = Portfolio.query.filter_by(league_id=league.id, user_id=user.id).first()
        first_submission = portfolio is None

        if league.status == "open":
            if portfolio is None:
                portfolio = Portfolio(
                    league_id=league.id,
                    user_id=user.id,
                    initial_value=league.starting_capital,
                    submitted_at=now,
                    is_submitted=True,
                )
                db.session.add(portfolio)
                db.session.flush()
                participant.portfolio_id = portfolio.id
            else:
                portfolio.is_submitted = True
            capital = as_float(league.starting_capital)
            old = {a.coingecko_id: a for a in portfolio.assets}
            for asset_id in list(old.keys()):
                if asset_id not in ids:
                    db.session.delete(old[asset_id])
            for allocation in allocations:
                asset_id = allocation["asset_id"]
                price = as_float(prices[asset_id]["price"])
                start_value = allocation["allocation_pct"] / 100.0 * capital
                info = meta.get(asset_id, {})
                position = old.get(asset_id)
                if position is None:
                    position = PortfolioAsset(portfolio_id=portfolio.id, coingecko_id=asset_id)
                    db.session.add(position)
                position.symbol = info.get("symbol", asset_id[:10].upper())
                position.name = info.get("name", asset_id)
                position.image = info.get("image")
                position.allocation_pct = allocation["allocation_pct"]
                position.start_price = price
                position.start_value = start_value
                position.quantity = start_value / price if price else 0
                position.price_source = "submission"
            portfolio.initial_value = league.starting_capital
            portfolio.submitted_at = portfolio.submitted_at or now
            portfolio.updated_at = now
            portfolio.rule_snapshot = {
                "max_assets": max_assets,
                "min_allocation": min_allocation,
                "eligibility": rules.eligibility if rules else {},
            }
            db.session.add(PortfolioTransaction(
                portfolio_id=portfolio.id,
                kind="initial_buy" if first_submission else "allocation_update",
                note=(
                    f"Portfolio submitted with {len(allocations)} assets. Fills at league-start prices."
                    if first_submission else
                    f"Portfolio allocation updated before kick-off ({len(allocations)} assets)."
                ),
                value_usd=capital,
                created_at=now,
            ))
            db.session.commit()
            if first_submission:
                record_activity(
                    "portfolio_submitted",
                    f"{user.display_name} submitted a {len(allocations)}-asset portfolio.",
                    league_id=league.id,
                    user_id=user.id,
                )
                db.session.commit()
            return jsonify({
                "portfolio": _portfolio_payload(league, participant, prices_payload),
                "notice": "Saved. Fill prices are locked when the league starts, not now.",
                "first_submission": first_submission,
            })

        # ---------------------------------------------------------- live edits
        if not portfolio or not portfolio.frozen_at or not portfolio.is_submitted:
            error(
                "Your portfolio was not submitted before kick-off, so it cannot be changed now.",
                409,
                "portfolio_not_locked",
            )
        transfer_rules = (rules.transfer_rules if rules else {}) or {}
        if not transfer_rules.get("allow_transfers", True):
            error("Portfolio changes are disabled for this league.", 409, "transfers_disabled")
        lock_hours = as_int(transfer_rules.get("lock_before_end_hours"), 24)
        if league.end_at and now >= league.end_at - timedelta(hours=lock_hours):
            error(
                f"Portfolios lock {lock_hours} hours before settlement. No changes are allowed now.",
                409,
                "transfer_window_closed",
            )
        old = {a.coingecko_id: a for a in portfolio.assets}
        old_ids = set(old.keys())
        new_ids = set(ids)
        changed = (old_ids - new_ids) | (new_ids - old_ids)
        for asset_id in old_ids & new_ids:
            if abs(as_float(old[asset_id].allocation_pct) - next(
                a["allocation_pct"] for a in allocations if a["asset_id"] == asset_id
            )) > 0.25:
                changed.add(asset_id)
        if not changed:
            return jsonify({"portfolio": _portfolio_payload(league, participant, prices_payload),
                            "notice": "Nothing changed."})
        current_prices = market.price_map(list(old_ids | new_ids))
        if current_prices.get("stale"):
            error("Live market prices are stale; transfers are paused until fresh data arrives.",
                  409, "prices_stale")
        missing = [cid for cid in (old_ids | new_ids) if not (current_prices["prices"].get(cid) or {}).get("price")]
        if missing:
            error("A current price is unavailable for one of your assets. Try again shortly.",
                  422, "price_unavailable")
        current_value = sum(
            as_float(position.quantity) * as_float(current_prices["prices"][cid]["price"])
            for cid, position in old.items()
        ) or as_float(portfolio.initial_value, league.starting_capital)
        window_start = now - timedelta(days=7)
        used = PortfolioTransaction.query.filter(
            PortfolioTransaction.portfolio_id == portfolio.id,
            PortfolioTransaction.kind == "transfer",
            PortfolioTransaction.created_at >= window_start,
        ).count()
        free = as_int(transfer_rules.get("free_transfers_per_week"), 5)
        free_remaining = max(0, free - used)
        extra = max(0, len(changed) - free_remaining)
        penalty = round(extra * as_float(transfer_rules.get("extra_transfer_penalty_pct"), 0.5), 4)
        max_total = as_int(transfer_rules.get("max_transfers_per_league"), 40)
        if used + len(changed) > max_total:
            error("This league's transfer cap has been reached.", 409, "transfer_cap")
        for position in list(portfolio.assets):
            db.session.delete(position)
        db.session.flush()
        for allocation in allocations:
            asset_id = allocation["asset_id"]
            price = as_float(current_prices["prices"][asset_id]["price"])
            value = allocation["allocation_pct"] / 100.0 * current_value
            info = meta.get(asset_id) or {
                "symbol": asset_id[:10].upper(), "name": asset_id, "image": None,
            }
            position = PortfolioAsset(
                portfolio_id=portfolio.id,
                coingecko_id=asset_id,
                symbol=info.get("symbol", asset_id[:10].upper()),
                name=info.get("name", asset_id),
                image=info.get("image"),
                allocation_pct=allocation["allocation_pct"],
                start_price=price,
                start_value=value,
                quantity=value / price if price else 0,
                price_source="transfer",
            )
            db.session.add(position)
            if asset_id in changed:
                db.session.add(PortfolioTransaction(
                    portfolio_id=portfolio.id,
                    kind="transfer",
                    coingecko_id=asset_id,
                    symbol=position.symbol,
                    quantity_delta=position.quantity,
                    price_usd=price,
                    value_usd=value,
                    penalty_pct=penalty if extra else 0,
                    note=(
                        f"Transfer in · now {allocation['allocation_pct']:.1f}% of portfolio."
                        if asset_id not in old_ids else "Allocation rebalanced."
                    ),
                    created_at=now,
                ))
        for asset_id in old_ids - new_ids:
            db.session.add(PortfolioTransaction(
                portfolio_id=portfolio.id,
                kind="transfer",
                coingecko_id=asset_id,
                symbol=old[asset_id].symbol,
                quantity_delta=-as_float(old[asset_id].quantity),
                price_usd=as_float(current_prices["prices"][asset_id]["price"]),
                value_usd=-as_float(old[asset_id].quantity) * as_float(current_prices["prices"][asset_id]["price"]),
                penalty_pct=penalty if extra else 0,
                note="Transfer out.",
                created_at=now,
            ))
        portfolio.transfer_count = (portfolio.transfer_count or 0) + len(changed)
        portfolio.penalty_pct = as_float(portfolio.penalty_pct) + penalty
        participant.penalty_pct = portfolio.penalty_pct
        portfolio.updated_at = now
        db.session.commit()
        record_activity(
            "portfolio_transfer",
            f"{user.display_name} made {len(changed)} portfolio transfer"
            f"{'s' if len(changed) != 1 else ''}"
            + (f" ({penalty:.2f}% ranking penalty)." if penalty else " using free transfers."),
            league_id=league.id,
            user_id=user.id,
        )
        db.session.commit()
        return jsonify({
            "portfolio": _portfolio_payload(league, participant),
            "notice": (
                f"Rebalanced {len(changed)} asset{'s' if len(changed) != 1 else ''}. "
                + (f"{extra} extra transfer(s) added a {penalty:.2f}% ranking penalty." if penalty else
                   "Within your free transfer allowance.")
            ),
            "penalty_pct": penalty,
        })

    @bp.get("/leagues/<league_id>/participants/<participant_id>/portfolio")
    @rate_limit(120, 60)
    def participant_portfolio(league_id, participant_id):
        viewer = current_user()
        league = _league_or_404(league_id)
        sync_league(league)
        participant = db.session.get(LeagueParticipant, participant_id)
        if not participant or participant.league_id != league.id:
            error("Participant not found.", 404, "participant_not_found")
        is_self = viewer and viewer.id == participant.user_id
        is_creator = viewer and viewer.id == league.creator_id
        if not (is_self or is_creator or (league.show_portfolios and league.frozen_at)):
            error("Portfolios are hidden in this league until it starts.", 403, "portfolios_hidden")
        if league.status not in ("live", "completed"):
            error("Portfolios become visible after kick-off.", 409, "not_started")
        board = build_leaderboard(league)
        row = next((r for r in board["rows"] if r["participant_id"] == participant.id), None)
        return jsonify({
            "participant": {
                "id": participant.id,
                "user": user_public(participant.user),
                "rank": participant.rank,
                "position": row["position"] if row else None,
                "return_pct": row["return_pct"] if row else None,
                "value": row["value"] if row else None,
            },
            "portfolio": _portfolio_payload(league, participant),
            "league": league_detail(league, viewer, include_assets=False),
        })

    @bp.get("/leagues/<league_id>/transactions")
    @rate_limit(90, 60)
    def transactions(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        portfolio = Portfolio.query.filter_by(league_id=league.id, user_id=user.id).first()
        if not portfolio:
            return jsonify({"transactions": []})
        rows = PortfolioTransaction.query.filter_by(portfolio_id=portfolio.id).order_by(
            PortfolioTransaction.created_at.desc()
        ).limit(100).all()
        return jsonify({
            "transactions": [
                {
                    "id": tx.id,
                    "kind": tx.kind,
                    "coingecko_id": tx.coingecko_id,
                    "symbol": tx.symbol,
                    "quantity_delta": as_float(tx.quantity_delta),
                    "price_usd": as_float(tx.price_usd),
                    "value_usd": as_float(tx.value_usd),
                    "penalty_pct": as_float(tx.penalty_pct),
                    "note": tx.note,
                    "created_at": iso(tx.created_at),
                }
                for tx in rows
            ]
        })
