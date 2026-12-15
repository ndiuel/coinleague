"""Portfolio valuation, ranking and settlement.

Every number here is computed from real CoinGecko prices (live or stored) and
persisted start/settlement snapshots. Nothing is client-supplied.
"""
from __future__ import annotations

from datetime import timedelta

from flask import current_app
from sqlalchemy import func

from ..constants import PRIZE_STRUCTURES, SCORING_METHOD
from ..extensions import db
from ..models import (
    League,
    LeagueParticipant,
    MarketPriceSnapshot,
    Portfolio,
    PortfolioAsset,
    PortfolioTransaction,
    PrizeDistribution,
    record_activity,
    record_audit,
)
from ..utils import ApiError, as_float, iso, pct, utcnow
from . import escrow, market
from .eligibility import freeze_league_assets, league_allowed_ids

MAX_SETTLE_ATTEMPTS = 3


def position_side(position) -> str:
    return (getattr(position, "side", None) or "long").lower()


def short_collateral(position) -> float:
    return as_float(getattr(position, "collateral_usd", 0)) or as_float(position.start_value)


def position_value(position, price) -> float:
    """Value of one position at a price.

    Long: quantity x price.
    Short: fully collateralized, 1x. The collateral is locked and the short
    earns (entry - price) x quantity. The value is floored at zero, which is
    also the liquidation point (price = 2x entry).
    """
    price = as_float(price)
    if position_side(position) == "short":
        collateral = short_collateral(position)
        entry = as_float(position.start_price)
        quantity = as_float(position.quantity)
        if entry <= 0 or quantity <= 0:
            return 0.0
        return max(0.0, collateral + (entry - price) * quantity)
    return as_float(position.quantity) * price


def position_return(position, price) -> float:
    if position_side(position) == "short":
        collateral = short_collateral(position)
        if collateral <= 0:
            return 0.0
        return (position_value(position, price) / collateral - 1) * 100
    entry = as_float(position.start_price)
    if entry <= 0:
        return 0.0
    return ((as_float(price) / entry) - 1) * 100


def position_liquidation_price(position):
    if position_side(position) != "short":
        return None
    entry = as_float(position.start_price)
    return round(entry * 2, 12) if entry > 0 else None


def _participant_portfolio(participant):
    return participant.portfolio or Portfolio.query.filter_by(
        league_id=participant.league_id, user_id=participant.user_id
    ).first()


def evaluate_portfolio(league, participant, prices, price_meta=None):
    portfolio = _participant_portfolio(participant)
    capital = as_float(league.starting_capital, 10000)
    if portfolio is None:
        return {
            "id": None,
            "submitted": False,
            "submitted_at": None,
            "value": capital,
            "starting_value": capital,
            "profit": 0.0,
            "return_pct": 0.0,
            "penalty_pct": 0.0,
            "adjusted_return_pct": 0.0,
            "asset_count": 0,
            "assets": [],
            "transfers": 0,
            "frozen": False,
            "cash_balance": capital,
            "cash_weight_pct": 100.0,
            "available_capital": capital,
            "realized_pnl": 0.0,
        }
    initial = as_float(portfolio.initial_value, capital) or capital
    cash = as_float(portfolio.cash_balance)
    assets = []
    total = 0.0
    for position in portfolio.assets:
        price = (prices.get(position.coingecko_id) or {}).get("price")
        source = "live"
        if price is None:
            price = as_float(position.start_price)
            source = "missing"
        price = as_float(price)
        start_price = as_float(position.start_price) or price
        qty = as_float(position.quantity)
        side = position_side(position)
        if side == "short":
            value = position_value(position, price)
            start_value = short_collateral(position)
            asset_return = position_return(position, price)
        elif qty <= 0 and not league.frozen_at:
            # Pre-start preview: allocation of the fixed virtual budget.
            value = as_float(position.allocation_pct) / 100.0 * capital
            qty = value / price if price else 0
            start_value = value
            asset_return = 0.0
        else:
            value = position_value(position, price)
            start_value = as_float(position.start_value) or qty * start_price
            asset_return = position_return(position, price)
        total += value
        assets.append({
            "id": position.coingecko_id,
            "symbol": position.symbol,
            "name": position.name,
            "image": position.image,
            "allocation_pct": as_float(position.allocation_pct),
            "side": side,
            "collateral_usd": short_collateral(position) if side == "short" else 0.0,
            "liquidation_price": position_liquidation_price(position),
            "quantity": qty,
            "price": price,
            "start_price": start_price,
            "value": value,
            "start_value": start_value,
            "return_pct": asset_return,
            "weight_pct": 0.0,
            "price_source": source,
            "updated_at": (prices.get(position.coingecko_id) or {}).get("updated_at"),
        })

    if not assets and cash <= 0:
        total = capital if not portfolio.frozen_at else initial
    else:
        total = cash + total

    for asset in assets:
        asset["weight_pct"] = (asset["value"] / total * 100) if total else 0.0

    active = league.status in ("live", "settling", "completed")
    if not active or not portfolio.frozen_at:
        profit = 0.0
        raw_return = 0.0
    else:
        profit = total - initial
        raw_return = (profit / initial * 100) if initial else 0.0
    penalty = as_float(portfolio.penalty_pct)
    return {
        "id": portfolio.id,
        "submitted": bool(portfolio.is_submitted),
        "submitted_at": iso(portfolio.submitted_at),
        "value": total,
        "starting_value": initial,
        "profit": profit,
        "return_pct": raw_return,
        "penalty_pct": penalty,
        "adjusted_return_pct": raw_return - penalty,
        "asset_count": len(assets),
        "assets": sorted(assets, key=lambda a: a["value"], reverse=True),
        "transfers": portfolio.transfer_count,
        "frozen": bool(portfolio.frozen_at),
        "cash_balance": cash,
        "cash_weight_pct": (cash / total * 100) if total else 0.0,
        "available_capital": cash if (portfolio.frozen_at or league.status == "open") else 0.0,
        "realized_pnl": as_float(portfolio.realized_pnl),
    }


def build_leaderboard(league, persist=False, prices_payload=None):
    participants = list(league.participants)
    ids = set()
    for p in participants:
        portfolio = _participant_portfolio(p)
        if portfolio:
            ids.update(a.coingecko_id for a in portfolio.assets)

    if prices_payload is None:
        if league.status == "completed" and league.settlement_prices:
            prices_payload = {
                "prices": {
                    cid: {
                        "price": entry.get("price"),
                        "source": entry.get("source", "settlement"),
                        "updated_at": entry.get("as_of"),
                    }
                    for cid, entry in league.settlement_prices.items()
                    if isinstance(entry, dict)
                },
                "stale": False,
                "as_of": iso(league.settled_at),
                "source": league.settlement_source or "settlement",
                "missing": [],
            }
        else:
            prices_payload = market.price_map(list(ids)) if ids else {
                "prices": {}, "stale": False, "as_of": iso(utcnow()), "source": "none", "missing": []
            }
    prices = prices_payload.get("prices", {})

    rows = []
    for participant in participants:
        portfolio = _participant_portfolio(participant)
        evaluation = evaluate_portfolio(league, participant, prices, prices_payload)
        if league.status == "completed" and participant.final_value is not None:
            evaluation["value"] = as_float(participant.final_value)
            evaluation["profit"] = evaluation["value"] - as_float(portfolio.initial_value if portfolio else league.starting_capital)
            evaluation["return_pct"] = as_float(participant.final_return_pct)
            evaluation["adjusted_return_pct"] = as_float(participant.penalised_return_pct, as_float(participant.final_return_pct))
        rows.append({
            "participant_id": participant.id,
            "user": {
                "id": participant.user.id if participant.user else None,
                "handle": participant.user.handle if participant.user else "unknown",
                "display_name": participant.user.display_name if participant.user else "Unknown player",
                "avatar_color": participant.user.avatar_color if participant.user else "blue",
                "is_demo": participant.is_demo,
                "wallet": (participant.user.primary_wallet.address if participant.user and participant.user.primary_wallet else None),
            },
            "is_demo": participant.is_demo,
            "entry_mode": participant.entry_mode,
            "entry_tx_signature": participant.entry_tx_signature,
            "joined_at": iso(participant.joined_at),
            "submitted_at": evaluation["submitted_at"],
            "status": participant.status,
            "value": evaluation["value"],
            "profit": evaluation["profit"],
            "return_pct": evaluation["return_pct"],
            "penalty_pct": evaluation["penalty_pct"],
            "adjusted_return_pct": evaluation["adjusted_return_pct"],
            "portfolio": evaluation,
            "prize_usd": as_float(participant.prize_usd),
            "final_rank": participant.rank,
        })

    rows.sort(key=lambda r: (
        -round(r["adjusted_return_pct"], 6),
        r["submitted_at"] or "9999",
        r["user"]["handle"],
    ))
    for index, row in enumerate(rows, start=1):
        row["position"] = index
        previous = None
        if league.status == "completed":
            previous = row["final_rank"]
        else:
            participant = next(p for p in participants if p.id == row["participant_id"])
            previous = participant.last_known_rank or participant.rank
        row["movement"] = (previous - index) if previous else 0
        row["position_change"] = "new" if not previous else (
            "up" if previous > index else ("down" if previous < index else "same")
        )

    if persist:
        now = utcnow()
        for row in rows:
            participant = next(p for p in participants if p.id == row["participant_id"])
            participant.rank = row["position"]
            if league.status == "completed" or not participant.last_known_rank:
                participant.last_known_rank = row["position"]
            participant.rank_updated_at = now
        db.session.commit()

    total_value = sum(r["value"] for r in rows)
    best = max(rows, key=lambda r: r["return_pct"]) if rows else None
    worst = min(rows, key=lambda r: r["return_pct"]) if rows else None
    return {
        "league_id": league.id,
        "status": league.status,
        "rows": rows,
        "price_as_of": prices_payload.get("as_of"),
        "price_source": prices_payload.get("source", "live"),
        "prices_stale": prices_payload.get("stale", False),
        "missing_prices": prices_payload.get("missing", []),
        "total_portfolio_value": total_value,
        "biggest_gainer": ({"handle": best["user"]["handle"], "return_pct": best["return_pct"]} if best else None),
        "biggest_loser": ({"handle": worst["user"]["handle"], "return_pct": worst["return_pct"]} if worst else None),
        "scoring": SCORING_METHOD,
    }


def prize_amounts(pool, split, participant_count):
    """Distribute the whole pool across however many ranks actually exist.

    With fewer players than payout slots, the awarded shares are normalised so
    percentages still total 100.
    """
    pool = max(0.0, round(as_float(pool), 2))
    count = max(0, min(int(participant_count), len(split)))
    if count == 0 or pool == 0:
        return [{"rank": i + 1, "pct": 0.0, "amount_usd": 0.0} for i in range(count)]
    shares = list(split[:count])
    total = sum(shares) or 100
    normalised = [share / total * 100 for share in shares]
    amounts = []
    remaining = pool
    for index, share in enumerate(normalised):
        amount = round(pool * share / 100.0, 2)
        if index == count - 1:
            amount = round(remaining, 2)
        else:
            remaining = round(remaining - amount, 2)
        amounts.append({"rank": index + 1, "pct": round(share, 2), "amount_usd": max(0.0, amount)})
    return amounts


def prize_preview(league, participant_count=None):
    rules = league.rules
    structure = rules.prize_structure if rules else "top_three"
    split = PRIZE_STRUCTURES.get(structure, PRIZE_STRUCTURES["top_three"])["split"]
    count = participant_count if participant_count is not None else len(league.participants)
    entry_fee_usd = as_float(league.entry_fee_usd)
    if escrow.league_requires_escrow(league):
        entry_units = int(league.entry_fee_base_units or escrow.base_units_for_usd(entry_fee_usd))
        bps = int(league.platform_fee_bps if league.platform_fee_bps is not None else escrow.platform_fee_bps())
        if league.status == "completed" and int(league.gross_pool_base_units or 0) > 0:
            gross = int(league.gross_pool_base_units)
            fee = int(league.platform_fee_base_units or 0)
            net = int(league.net_pool_base_units or (gross - fee))
        else:
            gross = entry_units * int(count)
            fee = escrow.platform_fee_units(gross, bps)
            net = gross - fee
        split_bps = escrow.split_bps_for(structure)
        units = escrow.allocate_prize_units(net, split_bps, count)
        pcts = escrow.normalised_pcts(split_bps, count)
        prizes = []
        for index, amount_units in enumerate(units):
            prizes.append({
                "rank": index + 1,
                "pct": pcts[index],
                "amount_usd": escrow.usd_for_base_units(amount_units),
                "amount_base_units": int(amount_units),
                "label": PRIZE_STRUCTURES.get(structure, {}).get("label", ""),
            })
        return {
            "structure": structure,
            "split": split,
            "participants": count,
            "entry_fee_usd": entry_fee_usd,
            "entry_fee_base_units": entry_units,
            "gross_pool_usd": escrow.usd_for_base_units(gross),
            "platform_fee_usd": escrow.usd_for_base_units(fee),
            "platform_fee_bps": bps,
            "net_pool_usd": escrow.usd_for_base_units(net),
            "pool_usd": escrow.usd_for_base_units(net),
            "mode": "devnet",
            "prizes": prizes,
        }
    pool = round(entry_fee_usd * int(count), 2)
    prizes = prize_amounts(pool, split, count)
    for prize in prizes:
        prize["amount_base_units"] = 0
        prize["label"] = PRIZE_STRUCTURES.get(structure, {}).get("label", "")
    return {
        "structure": structure,
        "split": split,
        "participants": count,
        "entry_fee_usd": entry_fee_usd,
        "gross_pool_usd": pool,
        "platform_fee_usd": 0.0,
        "platform_fee_bps": 0,
        "net_pool_usd": pool,
        "pool_usd": pool,
        "mode": "simulated",
        "prizes": prizes,
    }


def start_league(league, force=False):
    if league.status == "live":
        return True
    if league.status != "open":
        return False
    if not force and len(league.participants) < league.min_participants:
        return False
    now = utcnow()
    if now < league.start_at and not force:
        return False

    if escrow.league_requires_escrow(league):
        close_signature = escrow.close_entries(league)
        if close_signature:
            league.escrow_close_signature = close_signature

    ids = league_allowed_ids(league)
    market_payload = market.price_map(list(ids)) if ids else {"prices": {}, "stale": True}
    prices = market_payload["prices"]
    freeze_league_assets(league, prices)

    for participant in league.participants:
        portfolio = _participant_portfolio(participant)
        if portfolio is None:
            portfolio = Portfolio(
                league_id=league.id,
                user_id=participant.user_id,
                initial_value=league.starting_capital,
                is_submitted=False,
                submitted_at=now,
            )
            db.session.add(portfolio)
            db.session.flush()
            participant.portfolio_id = portfolio.id
        capital = as_float(league.starting_capital)
        old_cash = as_float(portfolio.cash_balance)
        priced = []
        gross = 0.0
        for position in list(portfolio.assets):
            snapshot = next(
                (s for s in league.assets if s.coingecko_id == position.coingecko_id), None
            )
            price = as_float(snapshot.price_at_freeze) if snapshot else None
            if not price:
                price = (prices.get(position.coingecko_id) or {}).get("price") or as_float(position.start_price)
            qty = as_float(position.quantity)
            side = position_side(position)
            if side == "short":
                value = position_value(position, price) if price else 0.0
                if value <= 0:
                    # A short that reached 2x entry before kick-off is gone.
                    portfolio.assets.remove(position)
                    db.session.delete(position)
                    continue
            elif qty > 0 and price:
                value = position_value(position, price)
            else:
                value = as_float(position.allocation_pct) / 100.0 * capital
            priced.append((position, price, value))
            gross += value

        total_value = gross + old_cash
        if total_value <= 0:
            total_value = capital
            old_cash = capital

        cash_weight = old_cash / total_value if total_value else 0.0
        portfolio.cash_balance = round(cash_weight * capital, 4)
        portfolio.initial_value = capital
        portfolio.frozen_at = now
        portfolio.is_submitted = True
        portfolio.rule_snapshot = {"rules": league.rules.eligibility if league.rules else {}, "max_assets": league.rules.max_assets if league.rules else 5}
        for position, price, value in priced:
            weight = value / total_value if total_value else 0.0
            side = position_side(position)
            position.start_price = price
            position.start_value = weight * capital
            position.quantity = (position.start_value / price) if price else 0
            position.collateral_usd = position.start_value if side == "short" else 0
            position.side = side
            position.allocation_pct = round(weight * 100, 4)
            position.end_price = None
            position.end_value = None
            position.price_source = "league_start"
            db.session.add(position)
        db.session.add(PortfolioTransaction(
            portfolio_id=portfolio.id,
            kind="lock",
            note=f"Portfolio locked at league start. {cash_weight * 100:.1f}% held as virtual cash.",
            cash_delta=0,
            created_at=now,
        ))
        participant.status = "active"
    league.status = "live"
    league.start_at = league.start_at or now
    db.session.commit()
    record_activity(
        "league_started",
        f"{league.name} went live with {len(league.participants)} players.",
        league_id=league.id,
    )
    record_audit("league.start", target=league.id, meta={"price_source": market_payload.get("source"),
                                                         "stale": market_payload.get("stale")})
    db.session.commit()
    return True


def _settlement_prices(league):
    if league.settlement_prices:
        return league.settlement_prices, league.settlement_source or "stored"
    ids = set()
    for portfolio in league.portfolios:
        ids.update(a.coingecko_id for a in portfolio.assets)
    if not ids:
        return {}, "empty"
    now = utcnow()
    target = league.end_at or now
    source = "live"
    prices = {}
    for cid in ids:
        if now - target <= timedelta(hours=2):
            payload = market.price_map([cid])
            value = (payload.get("prices", {}).get(cid) or {}).get("price")
            if value is not None:
                prices[cid] = {"price": value, "source": payload.get("source", "live"),
                               "as_of": payload.get("as_of") or iso(now)}
                continue
        price, price_source, when = market.historical_price_at(cid, target)
        if price is not None:
            prices[cid] = {"price": price, "source": price_source, "as_of": iso(when)}
            source = "historical" if price_source == "history" else price_source
        else:
            fallback = (
                MarketPriceSnapshot.query
                .filter(MarketPriceSnapshot.coingecko_id == cid,
                        MarketPriceSnapshot.captured_at <= target)
                .order_by(MarketPriceSnapshot.captured_at.desc())
                .first()
            )
            if fallback:
                prices[cid] = {"price": as_float(fallback.price_usd), "source": "cached_fallback",
                               "as_of": iso(fallback.captured_at)}
                source = "cache"
    return prices, source


def settle_league(league, actor_id=None, force=False):
    if league.status == "completed":
        return league
    if not force and league.end_at and utcnow() < league.end_at:
        return league

    devnet = escrow.league_requires_escrow(league)
    prices, source = _settlement_prices(league)
    league.settlement_prices = prices
    league.settlement_source = source
    league.status = "settling"
    db.session.commit()
    liquidate_shorts(league, prices)

    rules = league.rules
    structure = rules.prize_structure if rules else "top_three"
    split = PRIZE_STRUCTURES.get(structure, PRIZE_STRUCTURES["top_three"])["split"]
    results = []

    for participant in league.participants:
        portfolio = _participant_portfolio(participant)
        initial = as_float(portfolio.initial_value, league.starting_capital) if portfolio else as_float(league.starting_capital)
        total = as_float(portfolio.cash_balance) if portfolio else 0.0
        if portfolio:
            for position in portfolio.assets:
                entry = prices.get(position.coingecko_id) or {}
                price = entry.get("price")
                position_source = entry.get("source", "missing")
                if price is None:
                    price = as_float(position.start_price)
                    position_source = "start_price_fallback"
                position.end_price = as_float(price)
                position.end_value = position_value(position, price)
                position.price_source = position_source
                total += as_float(position.end_value)
            if not portfolio.assets and total <= 0:
                total = initial
        else:
            total = initial
        raw_return = ((total / initial) - 1) * 100 if initial else 0.0
        penalty = as_float(portfolio.penalty_pct) if portfolio else 0.0
        results.append({
            "participant": participant,
            "portfolio": portfolio,
            "value": total,
            "return": raw_return,
            "penalty": penalty,
            "adjusted": raw_return - penalty,
        })

    results.sort(key=lambda r: (
        -round(r["adjusted"], 6),
        iso(r["portfolio"].submitted_at) if r["portfolio"] else "9999",
        r["participant"].user.handle if r["participant"].user else "",
    ))

    now = utcnow()
    prize_rows = []
    pool = 0.0
    platform_fee_units_total = 0
    net_pool_units_total = 0
    settlement_signature = None

    if devnet:
        paid = [
            participant for participant in league.participants
            if participant.payment_status == "confirmed" and int(participant.payment_amount_base_units or 0) > 0
        ]
        if len(paid) != len(league.participants):
            league.status = "live"
            db.session.commit()
            raise ApiError(
                "Every participant must have a confirmed Devnet USDC payment before settlement.",
                409,
                "unpaid_participants",
            )
        gross_units = sum(int(participant.payment_amount_base_units or 0) for participant in paid)
        bps = int(league.platform_fee_bps if league.platform_fee_bps is not None else escrow.platform_fee_bps())
        platform_fee_units_total = escrow.platform_fee_units(gross_units, bps)
        net_pool_units_total = gross_units - platform_fee_units_total
        split_bps = escrow.split_bps_for(structure)
        allocations = escrow.allocate_prize_units(net_pool_units_total, split_bps, len(results))
        winners = results[:len(allocations)]
        winner_wallets = []
        for row in winners:
            participant = row["participant"]
            wallet = participant.user.primary_wallet if participant.user else None
            if not wallet or not wallet.address:
                league.status = "live"
                db.session.commit()
                raise ApiError(
                    "A winner has no verified Solana wallet, so the prize cannot be settled on-chain.",
                    409,
                    "winner_wallet_missing",
                )
            if participant.payment_status != "confirmed" or int(participant.payment_amount_base_units or 0) <= 0:
                league.status = "live"
                db.session.commit()
                raise ApiError("A winner is not a confirmed paid participant.", 409, "winner_not_paid")
            winner_wallets.append(wallet.address)
        try:
            settlement_signature = escrow.settle_league(league, winner_wallets, allocations)
        except ApiError:
            league.status = "live"
            db.session.commit()
            raise
        except Exception as exc:  # noqa: BLE001
            league.status = "live"
            db.session.commit()
            raise ApiError(f"On-chain settlement failed: {exc}", 502, "escrow_settlement_failed") from exc
        league.gross_pool_base_units = gross_units
        league.platform_fee_base_units = platform_fee_units_total
        league.net_pool_base_units = net_pool_units_total
        league.escrow_settle_signature = settlement_signature
        league.escrow_settled_at = now
        pool = escrow.usd_for_base_units(net_pool_units_total)
        pcts = escrow.normalised_pcts(split_bps, len(allocations))
        for index, units in enumerate(allocations):
            prize_rows.append({
                "rank": index + 1,
                "pct": pcts[index],
                "amount_usd": escrow.usd_for_base_units(units),
                "amount_base_units": int(units),
                "status": "allocated",
            })
    else:
        pool = round(as_float(league.entry_fee_usd) * len(league.participants), 2)
        for row in prize_amounts(pool, split, len(results)):
            row = dict(row)
            row["amount_base_units"] = 0
            row["status"] = "simulated"
            prize_rows.append(row)

    amounts = {row["rank"]: row for row in prize_rows}
    for index, result in enumerate(results, start=1):
        participant = result["participant"]
        participant.rank = index
        participant.last_known_rank = index
        participant.final_value = round(result["value"], 4)
        participant.final_return_pct = round(result["return"], 4)
        participant.penalised_return_pct = round(result["adjusted"], 4)
        participant.prize_usd = 0
        participant.status = "settled"
        prize = amounts.get(index)
        if prize and prize["amount_usd"] > 0:
            participant.prize_usd = prize["amount_usd"]
            db.session.add(PrizeDistribution(
                league_id=league.id,
                rank=index,
                user_id=participant.user_id,
                pct=prize["pct"],
                amount_usd=prize["amount_usd"],
                amount_base_units=prize.get("amount_base_units", 0),
                status=prize.get("status", "simulated"),
            ))
        db.session.add(participant)
        if result["portfolio"]:
            db.session.add(PortfolioTransaction(
                portfolio_id=result["portfolio"].id,
                kind="settlement",
                value_usd=round(result["value"], 2),
                note=f"Final rank #{index}. Settlement prices locked.",
                created_at=now,
            ))

    league.status = "completed"
    league.settled_at = now
    if devnet:
        league.settlement_note = (
            f"Settled with {source} CoinGecko prices. {len(prices)} asset prices locked. "
            f"Gross entry pool ${escrow.usd_for_base_units(league.gross_pool_base_units):,.2f} USDC, "
            f"platform fee ${escrow.usd_for_base_units(platform_fee_units_total):,.2f} USDC, "
            f"net prize pool ${escrow.usd_for_base_units(net_pool_units_total):,.2f} USDC. "
            f"On-chain settlement: {settlement_signature}."
        )
    else:
        league.settlement_note = (
            f"Settled with {source} CoinGecko prices. {len(prices)} asset prices locked. "
            f"Simulated prize pool: ${pool:,.2f}."
        )
    db.session.commit()
    winner = results[0]["participant"].user.display_name if results else "nobody"
    record_activity(
        "league_settled",
        f"{league.name} settled. {winner} took first place.",
        league_id=league.id,
    )
    record_audit(
        "league.settle",
        target=league.id,
        meta={
            "source": source,
            "winner": winner,
            "pool_usd": pool,
            "participant_count": len(results),
            "mode": "devnet" if devnet else "simulated",
            "settlement_signature": settlement_signature,
            "platform_fee_base_units": platform_fee_units_total,
            "net_pool_base_units": net_pool_units_total,
        },
        actor_id=actor_id,
    )
    db.session.commit()
    return league


def liquidate_shorts(league, prices=None):
    """Close any short whose value has reached zero (price >= 2x entry).

    The collateral is already out of cash, so a liquidation simply removes the
    position and records the loss. Stale prices never trigger a liquidation.
    """
    if league.status not in ("live", "settling"):
        return 0
    short_ids = set()
    for portfolio in league.portfolios:
        short_ids.update(
            position.coingecko_id for position in portfolio.assets
            if position_side(position) == "short"
        )
    if not short_ids:
        return 0
    if prices is None:
        payload = market.price_map(list(short_ids))
        if payload.get("stale"):
            return 0
        prices = payload.get("prices", {})
    now = utcnow()
    closed = 0
    for portfolio in league.portfolios:
        for position in list(portfolio.assets):
            if position_side(position) != "short":
                continue
            entry = prices.get(position.coingecko_id)
            price = entry.get("price") if isinstance(entry, dict) else entry
            if price is None:
                continue
            price = as_float(price)
            if position_value(position, price) > 0:
                continue
            collateral = short_collateral(position)
            portfolio.realized_pnl = as_float(portfolio.realized_pnl) - collateral
            portfolio.assets.remove(position)
            db.session.delete(position)
            db.session.add(PortfolioTransaction(
                portfolio_id=portfolio.id,
                kind="liquidation",
                coingecko_id=position.coingecko_id,
                symbol=position.symbol,
                quantity_delta=-as_float(position.quantity),
                price_usd=price,
                value_usd=0,
                cash_delta=0,
                realized_pnl=-collateral,
                note=f"Short liquidated at ${price:,.6g}. Collateral lost.",
                created_at=now,
            ))
            closed += 1
    if closed:
        db.session.commit()
    return closed


def sync_league(league, settle=True):
    """Lazy state machine run on request and by the tick job."""
    if league.status == "open" and utcnow() >= league.start_at:
        if len(league.participants) >= league.min_participants:
            start_league(league)
    if league.status == "live" and not (settle and league.end_at and utcnow() >= league.end_at):
        liquidate_shorts(league)
    if league.status == "live" and settle and league.end_at and utcnow() >= league.end_at:
        try:
            settle_league(league)
        except Exception as exc:
            db.session.rollback()
            current_app.logger.exception("Settlement failed for league %s", league.id)
            try:
                record_audit(
                    "league.settle_failed",
                    target=league.id,
                    meta={"error": str(exc)[:400]},
                )
                db.session.commit()
            except Exception:
                db.session.rollback()
    return league


def sync_due_leagues(limit=5, settle=True):
    now = utcnow()
    due = (
        League.query
        .filter(League.status.in_(["open", "live"]))
        .filter(db.or_(
            db.and_(League.status == "open", League.start_at <= now),
            db.and_(League.status == "live", League.end_at <= now),
        ))
        .limit(limit)
        .all()
    )
    for league in due:
        sync_league(league, settle=settle)
    return len(due)


def global_leaderboard(period="all"):
    now = utcnow()
    q = League.query.filter(League.status == "completed")
    if period == "week":
        q = q.filter(League.settled_at >= now - timedelta(days=7))
    leagues = q.order_by(League.settled_at.desc()).limit(100).all()
    tally = {}
    league_ids = [l.id for l in leagues]
    if league_ids:
        participants = LeagueParticipant.query.filter(
            LeagueParticipant.league_id.in_(league_ids),
            LeagueParticipant.final_return_pct.isnot(None),
        ).all()
        for participant in participants:
            if not participant.user:
                continue
            entry = tally.setdefault(participant.user_id, {
                "user": participant.user,
                "returns": [],
                "wins": 0,
                "podiums": 0,
                "prize_usd": 0.0,
            })
            entry["returns"].append(as_float(participant.penalised_return_pct, as_float(participant.final_return_pct)))
            if participant.rank == 1:
                entry["wins"] += 1
            if participant.rank and participant.rank <= 3:
                entry["podiums"] += 1
            entry["prize_usd"] += as_float(participant.prize_usd)
    rows = []
    for user_id, entry in tally.items():
        returns = entry["returns"]
        avg = sum(returns) / len(returns) if returns else 0
        best = max(returns) if returns else 0
        user = entry["user"]
        rows.append({
            "user": {
                "id": user.id,
                "handle": user.handle,
                "display_name": user.display_name,
                "avatar_color": user.avatar_color,
                "is_demo": user.is_demo,
            },
            "leagues": len(returns),
            "avg_return_pct": round(avg, 4),
            "best_return_pct": round(best, 4),
            "wins": entry["wins"],
            "podiums": entry["podiums"],
            "prize_usd": round(entry["prize_usd"], 2),
            "is_demo": user.is_demo,
        })
    rows.sort(key=lambda r: (-round(r["avg_return_pct"], 6), -r["wins"], r["user"]["handle"]))
    for index, row in enumerate(rows, start=1):
        row["position"] = index
    return {
        "period": period,
        "rows": rows,
        "leagues_counted": len(leagues),
        "scoring": (
            "Average final percentage return across settled leagues in the period. "
            "Wins break ties, then handle. Demo players are labelled."
        ),
    }


def platform_stats():
    from ..models import User

    total_players = User.query.count()
    demo_players = User.query.filter_by(is_demo=True).count()
    leagues_total = League.query.count()
    active = League.query.filter(League.status == "live").count()
    completed = League.query.filter(League.status == "completed").count()
    settled_prizes = db.session.query(func.coalesce(func.sum(PrizeDistribution.amount_usd), 0)).scalar()
    return {
        "players": total_players,
        "demo_players": demo_players,
        "leagues": leagues_total,
        "active_leagues": active,
        "completed_leagues": completed,
        "simulated_prizes_usd": round(as_float(settled_prizes), 2),
        "market": market.market_status(),
    }
