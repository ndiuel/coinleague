"""Demo world seeded from a genuine, timestamped CoinGecko snapshot.

Demo leagues are flagged is_demo=True and every demo player is flagged. Their
start and end prices come from real historical CoinGecko data captured in
seed_data/market_seed.json. Simulated fees and prizes are labelled as such.
"""
from __future__ import annotations

import json
import random
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from flask import current_app

from ..constants import PRESETS, PRIZE_STRUCTURES
from ..extensions import db
from ..models import (
    Activity,
    AssetSnapshot,
    League,
    LeagueInvitation,
    LeagueParticipant,
    LeagueRules,
    MarketAsset,
    Portfolio,
    PortfolioAsset,
    PortfolioTransaction,
    PrizeDistribution,
    User,
    record_activity,
)
from ..utils import as_float, code as make_code, iso, slugify, utcnow
from .eligibility import asset_matches
from .valuation import prize_amounts

DEMO_PLAYERS = [
    ("Maya Chen", "maya", "violet"),
    ("Kenji Ito", "kenji", "teal"),
    ("Ari Okafor", "ari", "amber"),
    ("Sofia Marin", "sofia", "rose"),
    ("Noah Berg", "noah", "blue"),
    ("Priya Nair", "priya", "green"),
    ("Leo Costa", "leo", "indigo"),
    ("Zara Haddad", "zara", "orange"),
]

WEIGHTS = {
    2: [62, 38],
    3: [45, 34, 21],
    4: [34, 28, 22, 16],
    5: [28, 24, 20, 16, 12],
    6: [24, 20, 17, 14, 13, 12],
}


def _load_seed():
    path = Path(current_app.config.get(
        "DEMO_SEED_FILE",
        Path(__file__).resolve().parents[2] / "seed_data" / "market_seed.json",
    ))
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def ensure_seed_universe(seed):
    captured_at = seed.get("captured_at")
    try:
        captured = datetime.fromisoformat(captured_at.replace("Z", "+00:00")).replace(tzinfo=None) if captured_at else utcnow()
    except ValueError:
        captured = utcnow()
    for row in seed.get("assets", []):
        coin_id = row.get("id")
        if not coin_id:
            continue
        asset = db.session.get(MarketAsset, coin_id)
        if asset is None:
            asset = MarketAsset(id=coin_id)
            db.session.add(asset)
        if asset.price_usd is None:
            asset.price_usd = as_float(row.get("current_price"))
            asset.updated_at = captured
            asset.source = "seed"
        asset.symbol = asset.symbol or str(row.get("symbol") or "").upper()
        asset.name = asset.name or row.get("name") or coin_id
        asset.image = asset.image or row.get("image")
        asset.market_cap = asset.market_cap or as_float(row.get("market_cap"))
        asset.market_cap_rank = asset.market_cap_rank or row.get("market_cap_rank")
        asset.volume_24h = asset.volume_24h or as_float(row.get("total_volume"))
        if asset.change_24h is None:
            asset.change_24h = as_float(row.get("price_change_percentage_24h"))
        asset.categories = list(dict.fromkeys((asset.categories or []) + (row.get("categories") or [])))
        asset.network = asset.network if asset.network not in (None, "", "Other") else row.get("network", "Other")
        asset.is_stablecoin = bool(asset.is_stablecoin or row.get("is_stablecoin"))
        if not asset.sparkline:
            spark = (row.get("sparkline_in_7d") or {}).get("price")
            if spark:
                asset.sparkline = spark[:: max(1, len(spark) // 42)][:42]
        if not asset.platforms:
            asset.platforms = {}
    db.session.commit()


def _price_at(points, when):
    if not points:
        return None
    target = when.timestamp() * 1000
    best = None
    for point in points:
        if point[0] <= target:
            best = point[1]
        else:
            break
    if best is None:
        best = points[0][1]
    return as_float(best)


def _eligible(seed, eligibility, history):
    rows = []
    for asset in seed.get("assets", []):
        if asset_matches(asset, eligibility):
            rows.append(asset)
    rows.sort(key=lambda a: (a.get("market_cap_rank") is None, a.get("market_cap_rank") or 9999))
    return rows


def _history_assets(assets, history):
    return [a for a in assets if history.get(a["id"])]


def _user(handle, name, color):
    user = User.query.filter_by(handle=handle).first()
    if user is None:
        user = User(
            handle=handle,
            display_name=name,
            avatar_color=color,
            is_demo=True,
            created_at=utcnow() - timedelta(days=60),
            last_seen_at=utcnow(),
        )
        db.session.add(user)
        db.session.flush()
    user.is_demo = True
    user.display_name = name
    user.avatar_color = color
    return user


def _weights_for(rng, count):
    base = WEIGHTS.get(min(count, 6), [100])
    weights = [max(1, round(w + rng.uniform(-2.5, 2.5), 1)) for w in base[:count]]
    total = sum(weights)
    weights = [round(w / total * 100, 2) for w in weights]
    weights[-1] = round(100 - sum(weights[:-1]), 2)
    return weights


def _virtual_league(
    *,
    name, description, creator, category, theme, status, entry_fee, capital,
    max_participants, min_participants, max_assets, duration_hours, prize_structure,
    start_at, end_at, eligibility, seed, history, participants, is_private=False,
    invite_code=None, settled=False,
):
    rng = random.Random(f"{name}-{start_at.date()}")
    league = League(
        slug=slugify(name, make_code(4).lower()),
        name=name,
        description=description,
        creator_id=creator.id,
        visibility="private" if is_private else "public",
        status=status,
        category=category,
        theme=theme,
        entry_fee_usd=entry_fee,
        starting_capital=capital,
        max_participants=max_participants,
        min_participants=min_participants,
        start_at=start_at,
        end_at=end_at,
        invite_code=invite_code or make_code(6),
        is_demo=True,
        show_portfolios=True,
        created_at=start_at - timedelta(days=2),
        frozen_at=start_at if status in ("live", "completed") else None,
        settled_at=end_at if settled else None,
    )
    db.session.add(league)
    db.session.flush()
    db.session.add(LeagueRules(
        league_id=league.id,
        duration_hours=duration_hours,
        prize_structure=prize_structure,
        max_assets=max_assets,
        min_asset_allocation_pct=1.0,
        eligibility=eligibility,
        transfer_rules={
            "allow_transfers": True,
            "free_transfers_per_week": 5,
            "extra_transfer_penalty_pct": 0.5,
            "lock_before_end_hours": 24,
            "max_transfers_per_league": 40,
        },
        entry_fee_mode="simulated",
    ))
    db.session.add(LeagueInvitation(league_id=league.id, code=league.invite_code, created_by=creator.id))

    eligible_assets = _eligible(seed, eligibility, history)
    history_eligible = _history_assets(eligible_assets, history)
    pool = (history_eligible or eligible_assets)[:60]
    if not pool:
        pool = _history_assets(seed.get("assets", []), history)[:20]
    if not pool:
        pool = seed.get("assets", [])[:20]

    # Freeze the eligible universe for started leagues.
    if league.frozen_at:
        for asset in eligible_assets[:300]:
            points = history.get(asset["id"])
            frozen_price = _price_at(points, start_at) if points else as_float(asset.get("current_price"))
            db.session.add(AssetSnapshot(
                league_id=league.id,
                coingecko_id=asset["id"],
                symbol=asset["symbol"],
                name=asset["name"],
                image=asset.get("image"),
                categories=asset.get("categories"),
                network=asset.get("network"),
                market_cap=as_float(asset.get("market_cap")),
                volume_24h=as_float(asset.get("total_volume")),
                price_at_freeze=frozen_price,
                is_stablecoin=bool(asset.get("is_stablecoin")),
                frozen_at=start_at,
            ))

    results = []
    for index, player in enumerate(participants):
        participant = LeagueParticipant(
            league_id=league.id,
            user_id=player.id,
            status="settled" if settled else ("active" if status == "live" else "joined"),
            entry_mode="demo",
            is_demo=True,
            joined_at=start_at - timedelta(hours=20 - index),
        )
        db.session.add(participant)
        db.session.flush()

        count = min(max_assets, max(2, 3 + (index % 2)))
        count = min(count, len(pool))
        if count == 0:
            continue
        rotation = pool[index % max(1, len(pool)):] + pool[: index % max(1, len(pool))]
        chosen = rotation[:count]
        weights = _weights_for(rng, count)
        portfolio = Portfolio(
            league_id=league.id,
            user_id=player.id,
            initial_value=capital,
            submitted_at=start_at - timedelta(hours=6, minutes=index * 7),
            updated_at=start_at - timedelta(hours=2),
            frozen_at=start_at if status in ("live", "completed") else None,
            is_submitted=True,
            rule_snapshot={"max_assets": max_assets, "demo": True},
        )
        db.session.add(portfolio)
        db.session.flush()
        participant.portfolio_id = portfolio.id

        start_value_total = 0.0
        end_value_total = 0.0
        for asset, weight in zip(chosen, weights):
            points = history.get(asset["id"], [])
            start_price = _price_at(points, start_at) or as_float(asset.get("current_price"))
            if not start_price:
                continue
            start_value = capital * weight / 100.0
            quantity = start_value / start_price
            end_price = _price_at(points, end_at) if settled and points else None
            end_value = quantity * end_price if end_price else None
            start_value_total += start_value
            if end_value:
                end_value_total += end_value
            db.session.add(PortfolioAsset(
                portfolio_id=portfolio.id,
                coingecko_id=asset["id"],
                symbol=asset["symbol"],
                name=asset["name"],
                image=asset.get("image"),
                allocation_pct=weight,
                quantity=quantity,
                start_price=start_price,
                start_value=start_value,
                end_price=end_price,
                end_value=end_value,
                price_source="seed_history",
            ))
        db.session.add(PortfolioTransaction(
            portfolio_id=portfolio.id,
            kind="initial_buy",
            note="Demo portfolio submitted before kick-off.",
            value_usd=start_value_total,
            created_at=start_at - timedelta(hours=6),
        ))
        results.append({
            "participant": participant,
            "start": start_value_total,
            "end": end_value_total if settled else None,
            "user": player,
        })
        record_activity(
            "portfolio_submitted",
            f"{player.display_name} submitted a {count}-asset portfolio.",
            league_id=league.id,
            user_id=player.id,
        )

    # Ranks and prizes.
    if settled:
        for result in results:
            result["return"] = ((result["end"] / result["start"]) - 1) * 100 if result["start"] else 0
        results.sort(key=lambda r: -r["return"])
        pool_usd = round(entry_fee * len(results), 2)
        split = PRIZE_STRUCTURES[prize_structure]["split"]
        amounts = {row["rank"]: row for row in prize_amounts(pool_usd, split, len(results))}
        for position, result in enumerate(results, start=1):
            participant = result["participant"]
            participant.rank = position
            participant.last_known_rank = position
            participant.final_value = round(result["end"], 4)
            participant.final_return_pct = round(result["return"], 4)
            participant.penalised_return_pct = round(result["return"], 4)
            participant.status = "settled"
            prize = amounts.get(position)
            if prize and prize["amount_usd"] > 0:
                participant.prize_usd = prize["amount_usd"]
                db.session.add(PrizeDistribution(
                    league_id=league.id,
                    rank=position,
                    user_id=participant.user_id,
                    pct=prize["pct"],
                    amount_usd=prize["amount_usd"],
                    status="simulated",
                ))
        set_ids = {a.coingecko_id for a in league.assets}
        prices = {}
        for cid in set_ids:
            points = history.get(cid)
            price = _price_at(points, end_at) if points else None
            if price:
                prices[cid] = {"price": price, "source": "seed_history", "as_of": iso(end_at)}
        league.settlement_prices = prices
        league.settlement_source = "seed_history"
        league.settlement_note = (
            f"Settled with real CoinGecko historical prices captured in the demo snapshot. "
            f"Simulated prize pool: ${pool_usd:,.2f}."
        )
        winner = results[0]["user"].display_name if results else "nobody"
        record_activity(
            "league_settled",
            f"{league.name} settled. {winner} took first place.",
            league_id=league.id,
        )
    else:
        # Pre-assign ranks and a little cosmetic movement for the live league.
        priced = []
        for result in results:
            start = result["start"]
            current = 0.0
            for position in result["participant"].portfolio.assets:
                market_asset = db.session.get(MarketAsset, position.coingecko_id)
                price = as_float(market_asset.price_usd) if market_asset else as_float(position.start_price)
                current += as_float(position.quantity) * price
            result["return"] = ((current / start) - 1) * 100 if start else 0
            priced.append(result)
        priced.sort(key=lambda r: -r["return"])
        for position, result in enumerate(priced, start=1):
            result["participant"].rank = position
            shift = rng.choice([-1, 0, 0, 0, 1, 2])
            result["participant"].last_known_rank = max(1, min(len(priced), position + shift))
            result["participant"].rank_updated_at = utcnow() - timedelta(hours=2)
            if status == "open":
                result["participant"].last_known_rank = None

    record_activity(
        "league_created",
        f"{creator.display_name} created {league.name}.",
        league_id=league.id,
        user_id=creator.id,
    )
    return league


def wipe_demo_leagues():
    demo_leagues = League.query.filter_by(is_demo=True).all()
    ids = [l.id for l in demo_leagues]
    if not ids:
        return 0
    from ..models import BlockchainTransaction, LeagueParticipant as LP, Portfolio as PF

    portfolio_ids = [p.id for p in PF.query.filter(PF.league_id.in_(ids)).all()]
    if portfolio_ids:
        PortfolioTransaction.query.filter(PortfolioTransaction.portfolio_id.in_(portfolio_ids)).delete(
            synchronize_session=False
        )
        PortfolioAsset.query.filter(PortfolioAsset.portfolio_id.in_(portfolio_ids)).delete(
            synchronize_session=False
        )
        LP.query.filter(LP.league_id.in_(ids)).update({"portfolio_id": None}, synchronize_session=False)
        PF.query.filter(PF.id.in_(portfolio_ids)).delete(synchronize_session=False)
    LP.query.filter(LP.league_id.in_(ids)).delete(synchronize_session=False)
    PrizeDistribution.query.filter(PrizeDistribution.league_id.in_(ids)).delete(synchronize_session=False)
    LeagueInvitation.query.filter(LeagueInvitation.league_id.in_(ids)).delete(synchronize_session=False)
    AssetSnapshot.query.filter(AssetSnapshot.league_id.in_(ids)).delete(synchronize_session=False)
    Activity.query.filter(Activity.league_id.in_(ids)).delete(synchronize_session=False)
    BlockchainTransaction.query.filter(BlockchainTransaction.league_id.in_(ids)).delete(synchronize_session=False)
    League.query.filter(League.id.in_(ids)).delete(synchronize_session=False)
    db.session.commit()
    return len(ids)


def seed_demo(reset=False):
    seed = _load_seed()
    if not seed.get("assets"):
        return {"ok": False, "error": "Demo market snapshot is missing. Run the capture script or refresh CoinGecko."}
    if reset:
        wipe_demo_leagues()
    ensure_seed_universe(seed)
    history = {cid: points for cid, points in (seed.get("history") or {}).items() if points}
    now = utcnow()

    players = [_user(handle, name, color) for name, handle, color in DEMO_PLAYERS]
    db.session.commit()

    existing = League.query.filter_by(is_demo=True).count()
    if existing:
        return {"ok": True, "existing": existing, "players": len(players)}

    def eligibility_for(preset, **overrides):
        base = PRESETS[preset]
        result = {
            "preset": preset,
            "label": base["label"],
            "categories": list(base["categories"]),
            "networks": [],
            "min_market_cap": base["min_market_cap"],
            "max_market_cap": base["max_market_cap"],
            "min_volume_24h": base["min_volume_24h"],
            "excluded_asset_ids": [],
            "exclude_stablecoins": True,
        }
        result.update(overrides)
        return result

    created = []

    # 1. Flagship live league.
    flagship_start = now - timedelta(days=2, hours=3)
    flagship = _virtual_league(
        name="The Longtail Open",
        description=(
            "Our flagship open competition. Five assets, one $10,000 virtual budget and a "
            "whole market to choose from. The trader with the best return in seven days takes the crown."
        ),
        creator=players[0],
        category="all",
        theme="blue",
        status="live",
        entry_fee=10,
        capital=10_000,
        max_participants=50,
        min_participants=4,
        max_assets=5,
        duration_hours=168,
        prize_structure="top_three",
        start_at=flagship_start,
        end_at=flagship_start + timedelta(days=7),
        eligibility=eligibility_for("all"),
        seed=seed,
        history=history,
        participants=players[:8],
    )
    created.append(flagship)

    # 2. Solana microcap league.
    micro_start = now - timedelta(hours=26)
    micro = _virtual_league(
        name="Solana Microcap Sprint",
        description=(
            "Small caps only, Solana ecosystem only. Maximum $50M market cap, at least $100k daily volume, "
            "stablecoins excluded. Ten assets allowed because this corner of the market moves fast."
        ),
        creator=players[1],
        category="microcap",
        theme="orange",
        status="live",
        entry_fee=5,
        capital=10_000,
        max_participants=20,
        min_participants=3,
        max_assets=6,
        duration_hours=72,
        prize_structure="top_two",
        start_at=micro_start,
        end_at=micro_start + timedelta(hours=72),
        eligibility=eligibility_for(
            "microcap", networks=["Solana"], min_market_cap=500_000,
            max_market_cap=50_000_000, min_volume_24h=100_000,
        ),
        seed=seed,
        history=history,
        participants=players[2:7],
    )
    created.append(micro)

    # 3. AI league, open for entries.
    ai_start = now + timedelta(days=2)
    ai = _virtual_league(
        name="AI Agents Invitational",
        description=(
            "The smartest corner of crypto. Pick up to four artificial-intelligence tokens "
            "and see which thesis survives the week. Entries close at kick-off."
        ),
        creator=players[3],
        category="ai",
        theme="violet",
        status="open",
        entry_fee=25,
        capital=10_000,
        max_participants=16,
        min_participants=3,
        max_assets=4,
        duration_hours=168,
        prize_structure="winner_takes_all",
        start_at=ai_start,
        end_at=ai_start + timedelta(days=7),
        eligibility=eligibility_for("ai"),
        seed=seed,
        history=history,
        participants=players[:5],
    )
    created.append(ai)

    # 4. Completed meme cup with real historical prices.
    meme_start = now - timedelta(days=9)
    meme_end = now - timedelta(days=2)
    meme = _virtual_league(
        name="Genesis Meme Cup",
        description=(
            "A finished demo competition settled with real historical market prices. "
            "Eight players, five meme coins, seven chaotic days. Prizes are simulated credits."
        ),
        creator=players[4],
        category="meme",
        theme="amber",
        status="completed",
        entry_fee=10,
        capital=10_000,
        max_participants=32,
        min_participants=4,
        max_assets=5,
        duration_hours=168,
        prize_structure="top_three",
        start_at=meme_start,
        end_at=meme_end,
        eligibility=eligibility_for("meme"),
        seed=seed,
        history=history,
        participants=players[:8],
        settled=True,
    )
    created.append(meme)

    # 5. Private invitation league for testing share links.
    friends_start = now + timedelta(hours=20)
    friends = _virtual_league(
        name="Founders' Private Table",
        description=(
            "A private league for the founding crew. Invite-only, three assets, one week. "
            "Use the share link to hand a friend a seat."
        ),
        creator=players[5],
        category="defi",
        theme="teal",
        status="open",
        entry_fee=0,
        capital=25_000,
        max_participants=10,
        min_participants=3,
        max_assets=3,
        duration_hours=168,
        prize_structure="winner_takes_all",
        start_at=friends_start,
        end_at=friends_start + timedelta(days=7),
        eligibility=eligibility_for("defi"),
        seed=seed,
        history=history,
        participants=players[:4],
        is_private=True,
        invite_code="DEMO26",
    )
    created.append(friends)

    db.session.commit()
    record_activity("demo_seeded", "Demo competitions were populated with real market data.")
    db.session.commit()
    return {
        "ok": True,
        "leagues": [
            {"id": l.id, "name": l.name, "slug": l.slug, "status": l.status, "is_demo": True}
            for l in created
        ],
        "players": len(players),
        "private_invite": "DEMO26",
        "captured_at": seed.get("captured_at"),
        "history_assets": len(history),
    }


def ensure_demo_seeded():
    if League.query.filter_by(is_demo=True).count() > 0:
        return {"ok": True, "existing": True}
    if League.query.count() > 0:
        return {"ok": True, "skipped": "non-demo data exists"}
    return seed_demo()
