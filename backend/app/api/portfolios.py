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
from ..services.valuation import (
    build_leaderboard,
    evaluate_portfolio,
    position_side,
    position_value,
    short_collateral,
    sync_league,
)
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
        window_start = max(
            now - timedelta(days=7),
            portfolio.frozen_at or (now - timedelta(days=7)),
        )
        used_transfers = PortfolioTransaction.query.filter(
            PortfolioTransaction.portfolio_id == portfolio.id,
            PortfolioTransaction.kind.in_(("transfer", "buy", "sell", "short", "cover")),
            PortfolioTransaction.created_at >= window_start,
        ).count()
    free = as_int(transfer_rules.get("free_transfers_per_week"), 5)
    capital = as_float(league.starting_capital, 10000)
    return {
        **evaluation,
        "league_id": league.id,
        "user": user_public(participant.user),
        "starting_capital": capital,
        "available_capital": evaluation["cash_balance"],
        "cash_balance": evaluation["cash_balance"],
        "cash_weight_pct": evaluation["cash_weight_pct"],
        "realized_pnl": evaluation["realized_pnl"],
        "invested_capital": sum(a["value"] for a in evaluation["assets"]),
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
                "cash_delta": as_float(tx.cash_delta),
                "realized_pnl": as_float(tx.realized_pnl),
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
        if portfolio and any(position_side(position) == "short" for position in portfolio.assets):
            error(
                "Close your short positions before editing allocations. Use the trading desk instead.",
                409,
                "shorts_open",
            )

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
                position.side = "long"
                position.collateral_usd = 0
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

    @bp.post("/leagues/<league_id>/trade")
    @rate_limit(60, 60)
    def trade(league_id):
        """Place a simulated market order at the latest CoinGecko price.

        Before kick-off this builds the draft portfolio; from kick-off onwards
        it rebalances the live portfolio and counts against transfer rules.
        The virtual cash balance is real inside the league and never touches a
        wallet.
        """
        user = require_user()
        league = _league_or_404(league_id)
        sync_league(league)
        db.session.refresh(league)
        if league.status not in ("open", "live"):
            error("This league is not accepting trades.", 409, "league_closed")
        participant = _participant(league, user)
        if not participant:
            error("Join this league before trading.", 403, "not_participant")

        data = get_json()
        side = str(data.get("side") or "").lower()
        if side not in ("buy", "sell", "short", "cover"):
            error("Side must be buy, sell, short or cover.", 422, "invalid_side")
        asset_id = str(data.get("asset_id") or "").strip()
        if not asset_id:
            error("Choose an asset to trade.", 422, "missing_asset")
        allowed = league_allowed_ids(league)
        if asset_id not in allowed:
            error("That asset is not eligible for this league.", 422, "asset_not_eligible")
        prices_payload = market.price_map([asset_id])
        if prices_payload.get("stale"):
            error(
                "Live prices are older than the safety window. Trading is paused until CoinGecko refreshes.",
                409,
                "prices_stale",
                {"as_of": prices_payload.get("as_of")},
            )
        price = as_float((prices_payload["prices"].get(asset_id) or {}).get("price"))
        if price <= 0:
            error("No current price is available for that asset.", 422, "price_unavailable")

        rules = league.rules
        max_assets = rules.max_assets if rules else 5
        min_pct = as_float(rules.min_asset_allocation_pct if rules else 1.0, 1.0)
        transfer_rules = (rules.transfer_rules if rules else {}) or {}
        now = utcnow()
        portfolio = Portfolio.query.filter_by(league_id=league.id, user_id=user.id).first()

        if league.status == "open":
            if portfolio is None:
                portfolio = Portfolio(
                    league_id=league.id,
                    user_id=user.id,
                    initial_value=league.starting_capital,
                    cash_balance=league.starting_capital,
                    submitted_at=now,
                    is_submitted=True,
                )
                db.session.add(portfolio)
                db.session.flush()
                participant.portfolio_id = portfolio.id
        else:
            if not portfolio or not portfolio.frozen_at or not portfolio.is_submitted:
                error(
                    "Your portfolio was not submitted before kick-off, so it cannot trade now.",
                    409,
                    "portfolio_not_locked",
                )
            if not transfer_rules.get("allow_transfers", True):
                error("Trading is disabled for this league.", 409, "transfers_disabled")
            lock_hours = as_int(transfer_rules.get("lock_before_end_hours"), 24)
            if league.end_at and now >= league.end_at - timedelta(hours=lock_hours):
                error(
                    f"Trading locks {lock_hours} hours before settlement.",
                    409,
                    "transfer_window_closed",
                )
            cap = as_int(transfer_rules.get("max_transfers_per_league"), 40)
            if as_int(portfolio.transfer_count) >= cap:
                error("This league's transfer cap has been reached.", 409, "transfer_cap")

        cash = as_float(portfolio.cash_balance)
        holdings = {position.coingecko_id: position for position in portfolio.assets}
        position_values = {}
        gross = 0.0
        for position in portfolio.assets:
            current = (market.price_map([position.coingecko_id])["prices"].get(position.coingecko_id) or {}).get("price")
            if current is None:
                current = as_float(position.start_price)
            value = position_value(position, current)
            position_values[position.coingecko_id] = value
            gross += value
        total_before = cash + gross
        meta = _asset_meta(league, [asset_id]).get(asset_id, {"symbol": asset_id[:10].upper(), "name": asset_id, "image": None})
        order = {
            "side": side,
            "asset_id": asset_id,
            "symbol": meta.get("symbol"),
            "name": meta.get("name"),
            "price": price,
            "quantity": 0.0,
            "amount_usd": 0.0,
            "cash_delta": 0.0,
            "realized_pnl": 0.0,
        }

        if side == "buy":
            amount = as_float(data.get("amount_usd"), 0)
            quantity = as_float(data.get("quantity"), 0)
            if amount <= 0 and quantity > 0:
                amount = quantity * price
            amount = round(amount, 2)
            if amount < 0.01:
                error("Enter an amount greater than zero.", 422, "invalid_amount")
            if amount > cash + 0.005:
                error(
                    f"Not enough virtual cash. Available: ${cash:,.2f}.",
                    422,
                    "insufficient_cash",
                    {"available": cash},
                )
            held = holdings.get(asset_id)
            if held is not None and position_side(held) == "short":
                error("Close your short in that asset before buying it.", 409, "position_exists")
            held_qty = as_float(held.quantity) if held else 0.0
            if (not held or held_qty <= 0) and len([p for p in portfolio.assets if as_float(p.quantity) > 0]) >= max_assets:
                error(f"This league allows at most {max_assets} assets.", 422, "too_many_assets")
            min_position = (min_pct / 100.0) * max(total_before, 1)
            if (held_qty <= 0) and amount < min_position:
                error(
                    f"A new position needs at least ${min_position:,.2f} ({min_pct:g}% of portfolio).",
                    422,
                    "allocation_too_small",
                )
            qty = amount / price
            if held is None:
                held = PortfolioAsset(
                    portfolio_id=portfolio.id,
                    coingecko_id=asset_id,
                    symbol=meta.get("symbol", asset_id[:10].upper()),
                    name=meta.get("name", asset_id),
                    image=meta.get("image"),
                    side="long",
                    collateral_usd=0,
                    allocation_pct=0,
                    quantity=0,
                    start_price=price,
                    start_value=0,
                )
                db.session.add(held)
                portfolio.assets.append(held)
            old_qty = as_float(held.quantity)
            old_cost = as_float(held.start_price)
            new_qty = old_qty + qty
            held.side = "long"
            held.collateral_usd = 0
            held.start_price = ((old_qty * old_cost) + amount) / new_qty if new_qty else price
            held.start_value = new_qty * as_float(held.start_price)
            held.quantity = new_qty
            cash = max(0.0, cash - amount)
            order.update({"quantity": qty, "amount_usd": amount, "cash_delta": -amount})
            note = f"Bought {qty:.8f} {meta.get('symbol')} at ${price:,.6g} (${amount:,.2f} virtual)."
        elif side == "short":
            amount = round(as_float(data.get("amount_usd"), 0), 2)
            if amount < 0.01:
                error("Enter a collateral amount greater than zero.", 422, "invalid_amount")
            if amount > cash + 0.005:
                error(
                    f"Not enough virtual cash. Available: ${cash:,.2f}.",
                    422,
                    "insufficient_cash",
                    {"available": cash},
                )
            if asset_id in holdings:
                error(
                    f"Close your existing position in {meta.get('symbol')} before opening a short.",
                    409,
                    "position_exists",
                )
            if len(portfolio.assets) >= max_assets:
                error(f"This league allows at most {max_assets} assets.", 422, "too_many_assets")
            min_position = (min_pct / 100.0) * max(total_before, 1)
            if amount < min_position:
                error(
                    f"A new position needs at least ${min_position:,.2f} ({min_pct:g}% of portfolio).",
                    422,
                    "allocation_too_small",
                )
            qty = amount / price
            held = PortfolioAsset(
                portfolio_id=portfolio.id,
                coingecko_id=asset_id,
                symbol=meta.get("symbol", asset_id[:10].upper()),
                name=meta.get("name", asset_id),
                image=meta.get("image"),
                side="short",
                collateral_usd=amount,
                allocation_pct=0,
                quantity=qty,
                start_price=price,
                start_value=amount,
            )
            db.session.add(held)
            portfolio.assets.append(held)
            cash = max(0.0, cash - amount)
            order.update({"quantity": qty, "amount_usd": amount, "cash_delta": -amount})
            note = (
                f"Shorted {qty:.8f} {meta.get('symbol')} at ${price:,.6g} "
                f"with ${amount:,.2f} collateral. Max loss is the collateral."
            )
        else:
            held = holdings.get(asset_id)
            if side == "cover":
                if not held or position_side(held) != "short":
                    error("You do not have a short position in that asset.", 422, "no_short")
                qty = as_float(held.quantity)
                value = round(position_value(held, price), 2)
                collateral = short_collateral(held)
                realized = value - collateral
                portfolio.realized_pnl = as_float(portfolio.realized_pnl) + realized
                cash += value
                portfolio.assets.remove(held)
                db.session.delete(held)
                order.update({
                    "quantity": qty,
                    "amount_usd": value,
                    "cash_delta": value,
                    "realized_pnl": realized,
                })
                note = (
                    f"Covered {qty:.8f} {meta.get('symbol')} at ${price:,.6g}. "
                    f"${value:,.2f} returned from ${collateral:,.2f} collateral."
                )
            else:
                if not held or as_float(held.quantity) <= 0:
                    error("You do not hold that asset.", 422, "no_position")
                if position_side(held) != "long":
                    error("Use cover to close a short position.", 422, "use_cover")
                held_qty = as_float(held.quantity)
                close = bool(data.get("close"))
                amount = as_float(data.get("amount_usd"), 0)
                quantity = as_float(data.get("quantity"), 0)
                if close:
                    qty = held_qty
                elif quantity > 0:
                    qty = min(quantity, held_qty)
                elif amount > 0:
                    qty = min(amount / price, held_qty)
                else:
                    error("Enter an amount or close the position.", 422, "invalid_amount")
                proceeds = round(qty * price, 2)
                if qty <= 0 or proceeds <= 0:
                    error("The sell amount is too small.", 422, "invalid_amount")
                remaining_qty = held_qty - qty
                remaining_value = remaining_qty * price
                total_after = total_before - as_float(held_qty) * price + remaining_value
                min_position = (min_pct / 100.0) * max(total_after, 1)
                if remaining_qty > 0 and remaining_value < min_position:
                    error(
                        f"Close the position or leave at least ${min_position:,.2f} invested.",
                        422,
                        "allocation_too_small",
                    )
                cost = as_float(held.start_price)
                realized = qty * (price - cost)
                portfolio.realized_pnl = as_float(portfolio.realized_pnl) + realized
                cash += proceeds
                held.quantity = remaining_qty
                held.start_value = remaining_qty * cost
                if remaining_qty <= 1e-12:
                    portfolio.assets.remove(held)
                    db.session.delete(held)
                order.update({
                    "quantity": qty,
                    "amount_usd": proceeds,
                    "cash_delta": proceeds,
                    "realized_pnl": realized,
                })
                note = f"Sold {qty:.8f} {meta.get('symbol')} at ${price:,.6g} (${proceeds:,.2f} virtual)."

        penalty = 0.0
        if league.status == "live":
            window_start = max(now - timedelta(days=7), portfolio.frozen_at or (now - timedelta(days=7)))
            used = PortfolioTransaction.query.filter(
                PortfolioTransaction.portfolio_id == portfolio.id,
                PortfolioTransaction.kind.in_(("buy", "sell", "short", "cover", "transfer")),
                PortfolioTransaction.created_at >= window_start,
            ).count()
            free = as_int(transfer_rules.get("free_transfers_per_week"), 5)
            if used >= free:
                penalty = round(as_float(transfer_rules.get("extra_transfer_penalty_pct"), 0.5), 4)
            portfolio.transfer_count = as_int(portfolio.transfer_count) + 1
            portfolio.penalty_pct = as_float(portfolio.penalty_pct) + penalty
            participant.penalty_pct = portfolio.penalty_pct

        portfolio.cash_balance = round(cash, 4)
        portfolio.is_submitted = True
        portfolio.updated_at = now
        # Refresh allocation weights so the legacy allocation view stays coherent.
        total_after = cash + sum(
            position_value(position, price) if position.coingecko_id == asset_id
            else position_values.get(position.coingecko_id, 0.0)
            for position in portfolio.assets
        )
        for position in portfolio.assets:
            value = position_value(position, price) if position.coingecko_id == asset_id else position_values.get(position.coingecko_id, 0.0)
            position.allocation_pct = round((value / total_after * 100) if total_after else 0, 4)
        db.session.add(PortfolioTransaction(
            portfolio_id=portfolio.id,
            kind=side,
            coingecko_id=asset_id,
            symbol=meta.get("symbol"),
            quantity_delta=order["quantity"] if side in ("buy", "short") else -order["quantity"],
            price_usd=price,
            value_usd=order["amount_usd"],
            cash_delta=order["cash_delta"],
            realized_pnl=order["realized_pnl"],
            penalty_pct=penalty,
            note=note,
            created_at=now,
        ))
        db.session.commit()
        verb = {"buy": "bought", "sell": "sold", "short": "shorted", "cover": "covered"}.get(side, side)
        record_activity(
            "trade",
            f"{user.display_name} {verb} {order['symbol']} for ${order['amount_usd']:,.2f} virtual.",
            league_id=league.id,
            user_id=user.id,
        )
        db.session.commit()
        return jsonify({
            "portfolio": _portfolio_payload(league, participant, market.price_map(
                [a.coingecko_id for a in portfolio.assets]
            )),
            "order": order,
            "notice": (
                f"{side.title()} filled: {order['quantity']:.8f} {order['symbol']} at ${price:,.6g}."
                + (" This is a virtual market order." if league.status == "open" else
                   f" {penalty:.2f}% transfer penalty applied." if penalty else " Within your free transfers.")
            ),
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
