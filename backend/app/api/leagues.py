import secrets
from datetime import timedelta

from flask import Blueprint, jsonify, request
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError

from ..constants import DEFAULT_TRANSFER_RULES, DURATIONS, PRESETS, PRIZE_STRUCTURES
from ..extensions import db
from ..models import (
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
    record_audit,
)
from ..serializers import league_detail, league_summary, serialize_prize, user_public
from ..services import escrow, market, solana
from ..services.eligibility import (
    eligible_market_assets,
    frozen_assets,
    normalise_eligibility,
    serialize_frozen_asset,
)
from ..services.valuation import (
    build_leaderboard,
    prize_preview,
    settle_league,
    start_league,
    sync_due_leagues,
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
    paginate,
    parse_dt,
    rate_limit,
    require_fields,
    require_user,
    slugify,
    utcnow,
)


def _league_or_404(league_id):
    league = db.session.get(League, league_id)
    if not league:
        # Allow lookup by slug too.
        league = League.query.filter_by(slug=league_id).first()
    if not league:
        error("League not found.", 404, "league_not_found")
    return league


def _invite_code():
    for _ in range(12):
        candidate = secrets.token_hex(3).upper()
        if not League.query.filter_by(invite_code=candidate).first():
            return candidate
    raise ApiError("Could not allocate an invitation code. Try again.", 500, "invite_failed")


def _slug_for(name):
    for _ in range(8):
        slug = slugify(name, secrets.token_hex(2))
        if not League.query.filter_by(slug=slug).first():
            return slug
    return slugify(name, secrets.token_hex(5))


def _validate_creation(data):
    require_fields(data, ["name", "duration_hours"])
    name = str(data["name"]).strip()
    if len(name) < 3 or len(name) > 80:
        error("League name must be between 3 and 80 characters.", 422, "invalid_name")
    description = str(data.get("description") or "").strip()
    if len(description) > 600:
        error("Description must be 600 characters or fewer.", 422, "invalid_description")
    visibility = str(data.get("visibility") or "public").lower()
    if visibility not in ("public", "private"):
        error("Visibility must be public or private.", 422, "invalid_visibility")
    category = str(data.get("category") or "all").lower()
    if category not in PRESETS:
        error("Choose a valid league category.", 422, "invalid_category")
    duration = as_int(data.get("duration_hours"), 168)
    if duration not in DURATIONS:
        error("Duration must be 24h, 3 days, 7 days, 14 days or 30 days.", 422, "invalid_duration")
    entry_fee = as_float(data.get("entry_fee_usd"), 0)
    if entry_fee < 0 or entry_fee > 10_000:
        error("Entry fee must be between $0 and $10,000 (simulated).", 422, "invalid_entry_fee")
    starting_capital = as_float(data.get("starting_capital"), 10_000)
    if starting_capital < 100 or starting_capital > 1_000_000:
        error("Starting capital must be between $100 and $1,000,000.", 422, "invalid_capital")
    max_participants = as_int(data.get("max_participants"), 20)
    if max_participants < 2 or max_participants > 100:
        error("Maximum participants must be between 2 and 100.", 422, "invalid_capacity")
    min_participants = as_int(data.get("min_participants"), 2)
    if min_participants < 1 or min_participants > max_participants:
        error("Minimum participants must be between 1 and the maximum.", 422, "invalid_capacity")
    max_assets = as_int(data.get("max_assets"), 5)
    if max_assets < 1 or max_assets > 12:
        error("Maximum assets must be between 1 and 12.", 422, "invalid_assets")
    min_allocation = as_float(data.get("min_asset_allocation_pct"), 1.0)
    if min_allocation < 0.1 or min_allocation > 100:
        error("Minimum asset allocation must be between 0.1% and 100%.", 422, "invalid_allocation")
    prize_structure = str(data.get("prize_structure") or "top_three")
    if prize_structure not in PRIZE_STRUCTURES:
        error("Choose a valid prize distribution.", 422, "invalid_prize")

    start_at = parse_dt(data.get("start_at"))
    if start_at is None:
        start_in = as_float(data.get("start_in_hours"), 1)
        if start_in < 0 or start_in > 24 * 30:
            error("Start time must be within 30 days.", 422, "invalid_start")
        start_at = utcnow() + timedelta(minutes=max(5, int(start_in * 60)))
    if start_at < utcnow() - timedelta(minutes=1):
        error("Start time must be in the future.", 422, "invalid_start")
    start_at = max(start_at, utcnow() + timedelta(minutes=5))
    end_at = start_at + timedelta(hours=duration)

    eligibility = normalise_eligibility(data.get("eligibility") or {}, preset=category)
    transfer_rules = dict(DEFAULT_TRANSFER_RULES)
    supplied_rules = data.get("transfer_rules") or {}
    if isinstance(supplied_rules, dict):
        if "allow_transfers" in supplied_rules:
            transfer_rules["allow_transfers"] = bool(supplied_rules["allow_transfers"])
        if "free_transfers_per_week" in supplied_rules:
            transfer_rules["free_transfers_per_week"] = min(30, max(0, as_int(supplied_rules["free_transfers_per_week"], 5)))
        if "extra_transfer_penalty_pct" in supplied_rules:
            transfer_rules["extra_transfer_penalty_pct"] = min(10, max(0, as_float(supplied_rules["extra_transfer_penalty_pct"], 0.5)))
        if "lock_before_end_hours" in supplied_rules:
            transfer_rules["lock_before_end_hours"] = min(168, max(0, as_int(supplied_rules["lock_before_end_hours"], 24)))

    return {
        "name": name,
        "description": description,
        "visibility": visibility,
        "category": category,
        "duration": duration,
        "entry_fee": round(entry_fee, 2),
        "starting_capital": round(starting_capital, 2),
        "max_participants": max_participants,
        "min_participants": min_participants,
        "max_assets": max_assets,
        "min_allocation": round(min_allocation, 2),
        "prize_structure": prize_structure,
        "start_at": start_at,
        "end_at": end_at,
        "eligibility": eligibility,
        "transfer_rules": transfer_rules,
        "show_portfolios": bool(data.get("show_portfolios", True)),
    }


def _list_leagues_response(query, viewer, args):
    leagues = query.all()
    sort = args.get("sort", "starting_soon")
    if sort == "popular":
        leagues.sort(key=lambda l: (-len(l.participants), l.start_at))
    elif sort == "prize":
        leagues.sort(key=lambda l: (-(as_float(l.entry_fee_usd) * len(l.participants)), l.start_at))
    elif sort == "new":
        leagues.sort(key=lambda l: l.created_at, reverse=True)
    elif sort == "ending_soon":
        leagues.sort(key=lambda l: l.end_at)
    else:
        leagues.sort(key=lambda l: (
            0 if l.status == "live" else 1,
            l.start_at,
        ))
    page = max(1, as_int(args.get("page"), 1))
    per_page = min(48, max(1, as_int(args.get("per_page"), 12)))
    total = len(leagues)
    rows = leagues[(page - 1) * per_page: page * per_page]
    return {
        "leagues": [league_summary(l, viewer) for l in rows],
        "pagination": {
            "page": page,
            "per_page": per_page,
            "total": total,
            "pages": max(1, (total + per_page - 1) // per_page),
        },
    }


def register(bp: Blueprint):
    @bp.get("/leagues")
    @rate_limit(120, 60)
    def list_leagues():
        viewer = current_user()
        sync_due_leagues(limit=3)
        args = request.args
        q = League.query
        statuses = [s for s in (args.get("status") or "open,live").split(",") if s]
        if "all" not in statuses:
            q = q.filter(League.status.in_(statuses))
        if args.get("category") and args["category"] != "all":
            q = q.filter(League.category == args["category"])
        if args.get("visibility") and args["visibility"] != "all":
            q = q.filter(League.visibility == args["visibility"])
        else:
            q = q.filter(League.visibility == "public")
        if args.get("entry_fee") == "free":
            q = q.filter(League.entry_fee_usd == 0)
        elif args.get("entry_fee") == "paid":
            q = q.filter(League.entry_fee_usd > 0)
        if args.get("max_entry_fee"):
            q = q.filter(League.entry_fee_usd <= as_float(args["max_entry_fee"]))
        if args.get("duration"):
            hours = as_int(args["duration"])
            if hours:
                q = q.join(LeagueRules).filter(LeagueRules.duration_hours == hours)
        if args.get("available") in ("1", "true"):
            q = q.filter(League.status == "open")
        if args.get("search"):
            like = f"%{args['search'].strip()}%"
            q = q.filter(or_(League.name.ilike(like), League.description.ilike(like)))
        leagues = q.order_by(League.start_at.asc()).limit(300).all()
        if args.get("available") in ("1", "true"):
            leagues = [l for l in leagues if len(l.participants) < l.max_participants]
        derived = type("Args", (), {"get": lambda self, key, default=None: args.get(key, default)})()
        payload = _list_leagues_response(League.query.filter(League.id.in_([l.id for l in leagues])), viewer, args) if False else None
        # Sort and paginate the already-filtered list without re-querying visibility rules.
        leagues = leagues
        sort = args.get("sort", "starting_soon")
        if sort == "popular":
            leagues.sort(key=lambda l: (-len(l.participants), l.start_at))
        elif sort == "prize":
            leagues.sort(key=lambda l: (-(as_float(l.entry_fee_usd) * len(l.participants)), l.start_at))
        elif sort == "new":
            leagues.sort(key=lambda l: l.created_at, reverse=True)
        elif sort == "ending_soon":
            leagues.sort(key=lambda l: l.end_at)
        else:
            leagues.sort(key=lambda l: (0 if l.status == "live" else 1, l.start_at))
        page = max(1, as_int(args.get("page"), 1))
        per_page = min(48, max(1, as_int(args.get("per_page"), 12)))
        total = len(leagues)
        rows = leagues[(page - 1) * per_page: page * per_page]
        return jsonify({
            "leagues": [league_summary(l, viewer) for l in rows],
            "pagination": {"page": page, "per_page": per_page, "total": total,
                           "pages": max(1, (total + per_page - 1) // per_page)},
            "market": market.market_status(),
        })

    @bp.get("/leagues/mine")
    @rate_limit(90, 60)
    def my_leagues():
        user = require_user()
        sync_due_leagues(limit=3)
        participations = LeagueParticipant.query.filter_by(user_id=user.id).all()
        leagues = []
        for participation in participations:
            league = participation.league
            if not league:
                continue
            summary = league_summary(league, user)
            summary["my_participation"] = {
                "id": participation.id,
                "status": participation.status,
                "rank": participation.rank,
                "entry_mode": participation.entry_mode,
                "joined_at": iso(participation.joined_at),
            }
            leagues.append(summary)
        leagues.sort(key=lambda l: (
            0 if l["status"] == "live" else 1 if l["status"] == "open" else 2,
            l["start_at"],
        ))
        return jsonify({"leagues": leagues})

    @bp.post("/leagues")
    @rate_limit(12, 60)
    def create_league():
        user = require_user()
        data = get_json()
        config = _validate_creation(data)
        use_devnet = escrow.devnet_mode() and config["entry_fee"] > 0
        if use_devnet and user.is_demo:
            error(
                "Demo accounts can only create free or simulated leagues. Sign in with a Solana wallet to create a Devnet USDC league.",
                403,
                "devnet_wallet_required",
            )
        if use_devnet and not user.primary_wallet:
            error(
                "Connect and verify a Solana wallet before creating a Devnet USDC league.",
                403,
                "wallet_required",
            )
        entry_fee_mode = "devnet" if use_devnet else "simulated"
        entry_fee_base_units = escrow.base_units_for_usd(config["entry_fee"]) if use_devnet else 0
        fee_bps = escrow.platform_fee_bps() if use_devnet else 0
        treasury_wallet = escrow.treasury_wallet() if use_devnet else None
        market.ensure_universe()
        matching = eligible_market_assets(config["eligibility"], limit=1000)
        if not matching:
            error(
                "No cryptocurrencies match those eligibility filters. Widen the category, market cap or volume rules.",
                422,
                "empty_eligibility",
            )
        code = _invite_code()
        league = League(
            slug=_slug_for(config["name"]),
            name=config["name"],
            description=config["description"],
            creator_id=user.id,
            visibility=config["visibility"],
            status="open",
            category=config["category"],
            theme=PRESETS[config["category"]]["color"],
            entry_fee_usd=config["entry_fee"],
            starting_capital=config["starting_capital"],
            max_participants=config["max_participants"],
            min_participants=config["min_participants"],
            start_at=config["start_at"],
            end_at=config["end_at"],
            invite_code=code,
            show_portfolios=config["show_portfolios"],
            platform_fee_bps=fee_bps,
            entry_fee_base_units=entry_fee_base_units,
            treasury_wallet=treasury_wallet,
        )
        db.session.add(league)
        db.session.flush()
        rules = LeagueRules(
            league_id=league.id,
            duration_hours=config["duration"],
            prize_structure=config["prize_structure"],
            max_assets=config["max_assets"],
            min_asset_allocation_pct=config["min_allocation"],
            eligibility=config["eligibility"],
            transfer_rules=config["transfer_rules"],
            entry_fee_mode=entry_fee_mode,
        )
        db.session.add(rules)
        league.rules = rules
        db.session.add(LeagueInvitation(
            league_id=league.id,
            code=code,
            created_by=user.id,
        ))
        # The creator is the league owner and is intentionally NOT auto-enrolled.
        # They must explicitly join and pay the same entry fee as everyone else.
        if use_devnet:
            try:
                escrow_info = escrow.initialize_league(league)
            except Exception:
                db.session.rollback()
                raise
            league.escrow_address = escrow_info["escrow_address"]
            league.vault_address = escrow_info["vault_address"]
            league.escrow_init_signature = escrow_info["signature"]
            league.escrow_created_at = escrow_info["block_time"] or utcnow()
            league.treasury_wallet = escrow_info["treasury_wallet"]
            league.platform_fee_bps = escrow_info["platform_fee_bps"]
            league.entry_fee_base_units = escrow_info["entry_fee_base_units"]
            league.onchain_registered = True
        db.session.commit()
        record_activity(
            "league_created",
            f"{user.display_name} created {league.name}.",
            league_id=league.id,
            user_id=user.id,
        )
        record_audit("league.create", target=league.id,
                     meta={"category": league.category, "visibility": league.visibility,
                           "entry_fee": config["entry_fee"], "invite": code},
                     actor_id=user.id, ip=request.remote_addr)
        db.session.commit()
        return jsonify({
            "league": league_detail(league, user),
            "invite_url": f"/join/{code}",
            "eligible_count": len(matching),
            "notice": (
                "League created on Solana Devnet. Entry fees are Devnet USDC held in escrow. "
                "You are the owner, not automatically entered — join and pay the entry fee to compete."
                if use_devnet
                else "League created. Entry fees and prizes are simulated demo credits."
            ),
        }), 201

    @bp.get("/leagues/<league_id>")
    @rate_limit(180, 60)
    def get_league(league_id):
        user = current_user()
        league = _league_or_404(league_id)
        sync_league(league)
        db.session.refresh(league)
        return jsonify({"league": league_detail(league, user)})

    @bp.patch("/leagues/<league_id>")
    @rate_limit(30, 60)
    def update_league(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id:
            error("Only the league creator can edit it.", 403, "not_creator")
        if league.status != "open":
            error("League settings are locked once it starts.", 409, "league_locked")
        data = get_json()
        changes = {}
        if "name" in data:
            name = str(data["name"]).strip()
            if len(name) < 3 or len(name) > 80:
                error("League name must be between 3 and 80 characters.", 422, "invalid_name")
            league.name = name
            changes["name"] = name
        if "description" in data:
            league.description = str(data["description"])[:600]
            changes["description"] = True
        if "visibility" in data and data["visibility"] in ("public", "private"):
            league.visibility = data["visibility"]
            changes["visibility"] = data["visibility"]
        if "max_participants" in data:
            maximum = as_int(data["max_participants"], league.max_participants)
            if maximum < len(league.participants) or maximum > 100:
                error("Capacity cannot be below the current player count.", 422, "invalid_capacity")
            league.max_participants = maximum
            changes["max_participants"] = maximum
        if "show_portfolios" in data:
            league.show_portfolios = bool(data["show_portfolios"])
            changes["show_portfolios"] = league.show_portfolios
        db.session.commit()
        record_audit("league.update", target=league.id, meta=changes, actor_id=user.id,
                     ip=request.remote_addr)
        db.session.commit()
        return jsonify({"league": league_detail(league, user)})

    @bp.post("/leagues/<league_id>/start")
    @rate_limit(10, 60)
    def start_now(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id:
            error("Only the league creator can start it.", 403, "not_creator")
        if league.status != "open":
            error("This league has already started.", 409, "league_started")
        if len(league.participants) < league.min_participants:
            error(
                f"This league needs at least {league.min_participants} players before it can start.",
                409,
                "not_enough_players",
            )
        if not any(p.portfolio for p in league.participants):
            error("At least one portfolio must be submitted before kick-off.", 409, "no_portfolios")
        league.start_at = utcnow()
        db.session.commit()
        started = start_league(league, force=True)
        if not started:
            error("The league could not be started.", 409, "start_failed")
        return jsonify({"league": league_detail(league, user)})

    @bp.post("/leagues/<league_id>/demo-rivals")
    @rate_limit(12, 60)
    def add_demo_rivals(league_id):
        """Creator-only test helper: add clearly-labelled demo portfolios.

        This exists so a single person can test a populated leaderboard and
        settlement without opening several browser profiles. Rivals are always
        flagged as demo and use the same eligibility rules as real players.
        """
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id:
            error("Only the creator can add demo rivals.", 403, "not_creator")
        if league.status != "open":
            error("Demo rivals can only be added before kick-off.", 409, "league_started")
        if escrow.league_requires_escrow(league):
            error(
                "Demo rivals are not available in Devnet USDC leagues.",
                409,
                "devnet_league",
            )
        data = get_json()
        requested = as_int(data.get("count"), 3)
        requested = max(1, min(8, requested))
        room = league.max_participants - len(league.participants)
        if room <= 0:
            error("This league is full.", 409, "league_full")
        requested = min(requested, room, max(0, league.max_participants - len(league.participants)))
        if requested <= 0:
            error("There is no room for demo rivals.", 409, "league_full")

        rules = league.rules
        eligibility = rules.eligibility if rules else {}
        candidates = [
            asset for asset in eligible_market_assets(eligibility, limit=300)
            if asset.price_usd and not asset.is_stablecoin
        ]
        if not candidates:
            error("No priced eligible assets are available for demo portfolios.", 409, "no_market_assets")
        price_payload = market.price_map([asset.id for asset in candidates[:120]])
        prices = price_payload.get("prices", {})
        candidates = [asset for asset in candidates if (prices.get(asset.id) or {}).get("price")]
        if not candidates:
            error("No current prices are available for demo portfolios.", 409, "no_market_assets")

        used_user_ids = {participant.user_id for participant in league.participants}
        available_demo_users = [
            candidate for candidate in User.query.filter_by(is_demo=True).order_by(User.created_at).limit(40).all()
            if candidate.id not in used_user_ids
        ]
        created = []
        now = utcnow()
        capital = as_float(league.starting_capital)
        max_assets = rules.max_assets if rules else 5
        weights_pool = {
            2: [60, 40],
            3: [45, 33, 22],
            4: [36, 28, 20, 16],
            5: [28, 24, 20, 16, 12],
        }
        for index in range(requested):
            if index < len(available_demo_users):
                rival = available_demo_users[index]
            else:
                rival = User(
                    display_name=f"Demo Rival {index + 1}",
                    handle=f"demo-rival-{secrets.token_hex(3)}",
                    avatar_color="blue",
                    is_demo=True,
                )
                db.session.add(rival)
                db.session.flush()
            participant = LeagueParticipant(
                league_id=league.id,
                user_id=rival.id,
                status="joined",
                entry_mode="demo",
                is_demo=True,
                joined_at=now,
            )
            db.session.add(participant)
            db.session.flush()

            count = min(max_assets, 3)
            # Offset the pick so rivals hold different assets.
            rotated = candidates[index % len(candidates):] + candidates[:index % len(candidates)]
            chosen = rotated[:count]
            weights = weights_pool.get(count, [100])
            portfolio = Portfolio(
                league_id=league.id,
                user_id=rival.id,
                initial_value=capital,
                submitted_at=now,
                is_submitted=True,
                rule_snapshot={"max_assets": max_assets, "demo_rival": True},
            )
            db.session.add(portfolio)
            db.session.flush()
            participant.portfolio_id = portfolio.id
            total = 0.0
            for asset, weight in zip(chosen, weights):
                price = as_float(prices[asset.id]["price"])
                start_value = capital * weight / 100.0
                db.session.add(PortfolioAsset(
                    portfolio_id=portfolio.id,
                    coingecko_id=asset.id,
                    symbol=asset.symbol,
                    name=asset.name,
                    image=asset.image,
                    side="long",
                    collateral_usd=0,
                    allocation_pct=weight,
                    quantity=start_value / price if price else 0,
                    start_price=price,
                    start_value=start_value,
                    price_source="demo_rival",
                ))
                total += start_value
            db.session.add(PortfolioTransaction(
                portfolio_id=portfolio.id,
                kind="initial_buy",
                value_usd=total,
                note="Demo rival portfolio for testing. Simulated capital.",
                created_at=now,
            ))
            created.append(rival.display_name)

        db.session.commit()
        record_activity(
            "demo_rivals",
            f"{len(created)} demo rival{'s' if len(created) != 1 else ''} joined for testing.",
            league_id=league.id,
            user_id=league.creator_id,
        )
        record_audit(
            "league.demo_rivals",
            target=league.id,
            meta={"count": len(created), "players": created},
            actor_id=user.id,
            ip=request.remote_addr,
        )
        db.session.commit()
        return jsonify({
            "league": league_detail(league, user),
            "added": len(created),
            "rivals": created,
            "notice": "Demo rivals are labelled, use simulated portfolios and can be started immediately.",
        })

    @bp.post("/leagues/<league_id>/join")
    @rate_limit(20, 60)
    def join_league(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        sync_league(league)
        db.session.refresh(league)
        if league.status != "open":
            error("This league is no longer accepting players.", 409, "league_closed")
        if len(league.participants) >= league.max_participants:
            error("This league is full.", 409, "league_full")
        if any(p.user_id == user.id for p in league.participants):
            error("You are already in this league.", 409, "already_joined")
        data = get_json()
        invite_code = str(data.get("invite_code") or "").strip().upper()
        if league.visibility == "private" and league.creator_id != user.id:
            if not invite_code or invite_code != (league.invite_code or ""):
                error("This private league needs a valid invitation code.", 403, "invite_required")
        tx_signature = str(data.get("tx_signature") or "").strip() or None
        wallet_address = str(data.get("wallet_address") or "").strip() or None
        payment_status = "not_required"
        payment_amount_base_units = 0
        devnet_league = escrow.league_requires_escrow(league)
        if devnet_league:
            if user.is_demo:
                error(
                    "This league collects a Devnet USDC entry fee. Sign in with a Solana wallet to join.",
                    403,
                    "wallet_required",
                )
            if not wallet_address:
                error("Connect your Solana wallet and pay the entry fee to join.", 422, "payment_required")
            if not user.primary_wallet or user.primary_wallet.address != wallet_address:
                error("The connected wallet does not match your authenticated wallet.", 403, "wallet_mismatch")
            if not tx_signature:
                error(
                    f"Pay the {as_float(league.entry_fee_usd):g} Devnet USDC entry fee to join this league.",
                    422,
                    "payment_required",
                )
            verification = escrow.verify_entry_payment(league, tx_signature, wallet_address, user)
            entry_mode = "wallet"
            tx_signature = verification["signature"]
            payment_status = "confirmed"
            payment_amount_base_units = verification["amount_base_units"]
        else:
            entry_mode = "demo" if user.is_demo else "wallet"
            if tx_signature:
                tx = solana.verify_transaction(
                    tx_signature,
                    "coinleague:join:",
                    user=user,
                    league=league,
                    kind="participation",
                    required_signer=wallet_address,
                    memo_pattern=lambda memo: league.id in memo,
                )
                entry_mode = "solana"
                tx_signature = tx.signature
        participant = LeagueParticipant(
            league_id=league.id,
            user_id=user.id,
            status="joined",
            entry_mode=entry_mode,
            entry_tx_signature=tx_signature,
            payment_status=payment_status,
            payment_amount_base_units=payment_amount_base_units,
            is_demo=user.is_demo,
        )
        db.session.add(participant)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            error("You are already in this league.", 409, "already_joined")
        record_activity(
            "player_joined",
            (
                f"{user.display_name} paid the Devnet USDC entry fee and joined the league."
                if devnet_league
                else f"{user.display_name} joined the league."
            ),
            league_id=league.id,
            user_id=user.id,
        )
        db.session.commit()
        return jsonify({
            "participant": {
                "id": participant.id,
                "entry_mode": entry_mode,
                "entry_tx_signature": tx_signature,
                "payment_status": payment_status,
                "payment_amount_base_units": payment_amount_base_units,
                "joined_at": iso(participant.joined_at),
            },
            "league": league_detail(league, user),
            "notice": (
                "Payment confirmed on Solana Devnet. You are registered. Build your portfolio before kick-off."
                if devnet_league
                else "Entry is simulated. Build your portfolio before kick-off."
            ),
        }), 201

    @bp.get("/leagues/<league_id>/eligible")
    @rate_limit(90, 60)
    def eligible(league_id):
        league = _league_or_404(league_id)
        search = request.args.get("search") or ""
        limit = min(300, max(1, as_int(request.args.get("limit"), 60)))
        if league.frozen_at:
            assets = frozen_assets(league)
            if search:
                needle = search.lower()
                assets = [a for a in assets if needle in a.name.lower() or needle in a.symbol.lower()]
            return jsonify({
                "assets": [serialize_frozen_asset(a) for a in assets[:limit]],
                "total": len(assets),
                "frozen": True,
                "frozen_at": iso(league.frozen_at),
                "market": market.market_status(),
            })
        from ..services.eligibility import league_eligible_assets

        assets = league_eligible_assets(league, query=search, limit=limit)
        return jsonify({
            "assets": [market.serialize_asset(a) for a in assets],
            "total": len(assets),
            "frozen": False,
            "market": market.market_status(),
            "note": "The eligible list is frozen when the league starts.",
        })

    @bp.get("/leagues/<league_id>/leaderboard")
    @rate_limit(180, 60)
    def leaderboard(league_id):
        league = _league_or_404(league_id)
        sync_league(league)
        db.session.refresh(league)
        board = build_leaderboard(league)
        prizes = [serialize_prize(p) for p in sorted(league.prizes, key=lambda p: p.rank)] if league.prizes else []
        return jsonify({
            "leaderboard": board,
            "league": league_summary(league, current_user()),
            "prize": prize_preview(league),
            "prizes": prizes,
        })

    @bp.get("/leagues/<league_id>/prizes")
    @rate_limit(60, 60)
    def prizes(league_id):
        league = _league_or_404(league_id)
        sync_league(league)
        devnet_league = escrow.league_requires_escrow(league)
        return jsonify({
            "prize": prize_preview(league),
            "distributions": [serialize_prize(p) for p in
                              PrizeDistribution.query.filter_by(league_id=league.id).order_by(PrizeDistribution.rank)],
            "mode": "devnet" if devnet_league else "simulated",
            "notice": (
                "Entry fees and prizes are Devnet USDC held in the on-chain escrow vault. "
                "Devnet tokens have no real monetary value."
                if devnet_league
                else "Prize pools are simulated USDC credits for the hackathon demo. "
                     "Devnet receipts are proofs, not transfers of value."
            ),
        })

    @bp.get("/leagues/<league_id>/activity")
    @rate_limit(120, 60)
    def activity(league_id):
        from ..models import Activity

        league = _league_or_404(league_id)
        rows = Activity.query.filter_by(league_id=league.id).order_by(Activity.created_at.desc()).limit(50).all()
        return jsonify({
            "activities": [
                {"id": a.id, "kind": a.kind, "message": a.message, "created_at": iso(a.created_at),
                 "user": user_public(a.user, include_wallet=False) if a.user else None}
                for a in rows
            ]
        })

    @bp.get("/leagues/<league_id>/invite")
    @rate_limit(60, 60)
    def invite(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id:
            error("Only the creator can see the invitation code.", 403, "not_creator")
        invitation = LeagueInvitation.query.filter_by(league_id=league.id, code=league.invite_code).first()
        return jsonify({
            "code": league.invite_code,
            "path": f"/join/{league.invite_code}",
            "uses": invitation.uses if invitation else len(league.participants),
            "expires_at": iso(invitation.expires_at) if invitation and invitation.expires_at else None,
            "league": league_summary(league, user),
        })

    @bp.get("/invitations/<code>")
    @rate_limit(120, 60)
    def invitation_preview(code):
        code = code.strip().upper()
        league = League.query.filter_by(invite_code=code).first()
        if not league:
            error("Invitation not found. Check the link and try again.", 404, "invitation_not_found")
        invitation = LeagueInvitation.query.filter_by(code=code).first()
        if invitation and invitation.expires_at and invitation.expires_at < utcnow():
            error("This invitation has expired.", 410, "invitation_expired")
        return jsonify({
            "league": league_detail(league, current_user(), include_assets=False),
            "invitation": {
                "code": code,
                "uses": invitation.uses if invitation else 0,
                "expires_at": iso(invitation.expires_at) if invitation and invitation.expires_at else None,
            },
            "can_join": league.status == "open" and len(league.participants) < league.max_participants,
        })

    @bp.post("/leagues/<league_id>/onchain")
    @rate_limit(15, 60)
    def register_onchain(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id:
            error("Only the creator can register this league on Solana.", 403, "not_creator")
        data = get_json()
        signature = str(data.get("tx_signature") or "").strip()
        wallet_address = str(data.get("wallet_address") or "").strip()
        tx = solana.verify_transaction(
            signature,
            "coinleague:create:",
            user=user,
            league=league,
            kind="league_register",
            required_signer=wallet_address,
            memo_pattern=lambda memo: league.id in memo,
        )
        league.onchain_registered = True
        league.onchain_signature = tx.signature
        db.session.commit()
        record_activity("league_onchain", f"{league.name} was registered on Solana Devnet.",
                        league_id=league.id, user_id=user.id)
        record_audit("league.onchain_register", target=league.id,
                     meta={"signature": tx.signature}, actor_id=user.id, ip=request.remote_addr)
        db.session.commit()
        return jsonify({"league": league_detail(league, user), "transaction": solana.serialize_tx(tx)})

    @bp.post("/leagues/<league_id>/settle")
    @rate_limit(10, 60)
    def settle(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.creator_id != user.id and not __import__("flask").session.get("admin"):
            error("Only the creator or an administrator can settle this league.", 403, "forbidden")
        if league.status == "completed":
            return jsonify({"league": league_detail(league, user), "already_settled": True})
        if utcnow() < league.end_at:
            error("This league has not reached its end time.", 409, "not_finished")
        settle_league(league, actor_id=user.id, force=True)
        return jsonify({"league": league_detail(league, user)})

    @bp.post("/leagues/<league_id>/refund")
    @rate_limit(20, 60)
    def refund_entry(league_id):
        user = require_user()
        league = _league_or_404(league_id)
        if league.status != "cancelled":
            error("Refunds are only available after a league is cancelled.", 409, "not_cancelled")
        participant = next((p for p in league.participants if p.user_id == user.id), None)
        if not participant:
            error("You are not a participant in this league.", 404, "not_participant")
        if not escrow.league_requires_escrow(league):
            error("This league uses simulated credits; there is nothing to refund on-chain.", 409, "simulated_league")
        if participant.payment_status == "refunded":
            return jsonify({
                "already_refunded": True,
                "participant": {"id": participant.id, "payment_status": participant.payment_status,
                                "refund_signature": participant.refund_signature},
                "league": league_detail(league, user),
            })
        if participant.payment_status != "confirmed" or int(participant.payment_amount_base_units or 0) <= 0:
            error("No confirmed Devnet USDC entry payment is available to refund.", 409, "no_payment")
        data = get_json()
        signature = str(data.get("tx_signature") or "").strip()
        wallet_address = str(data.get("wallet_address") or "").strip()
        if not user.primary_wallet or not wallet_address or user.primary_wallet.address != wallet_address:
            error("Connect the wallet that paid the entry fee to claim the refund.", 403, "wallet_mismatch")
        result = escrow.verify_refund(league, participant, signature, wallet_address, user)
        participant.payment_status = "refunded"
        participant.status = "refunded"
        participant.refund_signature = result["signature"]
        participant.refunded_at = utcnow()
        db.session.commit()
        record_activity(
            "entry_refunded",
            f"{user.display_name} received their Devnet USDC entry refund.",
            league_id=league.id,
            user_id=user.id,
        )
        record_audit(
            "league.refund",
            target=league.id,
            meta={"participant_id": participant.id, "signature": result["signature"],
                  "amount_base_units": result["amount_base_units"]},
            actor_id=user.id,
            ip=request.remote_addr,
        )
        db.session.commit()
        return jsonify({
            "participant": {
                "id": participant.id,
                "payment_status": participant.payment_status,
                "refund_signature": participant.refund_signature,
                "refunded_at": iso(participant.refunded_at),
            },
            "league": league_detail(league, user),
            "notice": "Refund confirmed on Solana Devnet.",
        })

    @bp.delete("/leagues/<league_id>")
    @rate_limit(10, 60)
    def cancel(league_id):
        from flask import session as flask_session

        user = require_user()
        league = _league_or_404(league_id)
        is_admin = bool(flask_session.get("admin"))
        if league.creator_id != user.id and not is_admin:
            error("Only the creator or an administrator can cancel this league.", 403, "not_creator")
        if league.status == "completed":
            error("A completed league cannot be cancelled.", 409, "league_completed")
        if league.status == "cancelled":
            return jsonify({"ok": True, "already_cancelled": True})
        if not is_admin and league.status != "open":
            error("Only leagues that have not started can be cancelled.", 409, "league_started")
        reason = str(get_json().get("reason") or ("Cancelled by administrator" if is_admin else "Cancelled by creator"))[:200]
        if escrow.league_requires_escrow(league):
            signature = escrow.cancel_league(league)
            league.escrow_cancel_signature = signature
            league.escrow_cancelled_at = utcnow()
        league.status = "cancelled"
        league.cancelled_at = utcnow()
        league.cancellation_reason = reason
        db.session.commit()
        record_activity("league_cancelled", f"{league.name} was cancelled. Refunds are available.", league_id=league.id, user_id=user.id)
        record_audit("league.cancel", target=league.id, meta={"reason": league.cancellation_reason},
                     actor_id=user.id, ip=request.remote_addr)
        db.session.commit()
        return jsonify({
            "ok": True,
            "refunds": escrow.league_requires_escrow(league),
            "league": league_detail(league, user),
        })
