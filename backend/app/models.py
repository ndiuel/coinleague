from datetime import datetime
from decimal import Decimal

from .extensions import db
from .utils import utcnow


def _uuid():
    from .utils import new_id

    return new_id()


def _now():
    return utcnow()


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    handle = db.Column(db.String(32), unique=True, nullable=False, index=True)
    display_name = db.Column(db.String(48), nullable=False)
    avatar_color = db.Column(db.String(16), default="blue")
    is_demo = db.Column(db.Boolean, default=False, nullable=False, index=True)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)
    last_seen_at = db.Column(db.DateTime, default=_now, nullable=False)

    wallets = db.relationship("Wallet", back_populates="user", cascade="all, delete-orphan")
    participations = db.relationship("LeagueParticipant", back_populates="user", cascade="all, delete-orphan")
    portfolios = db.relationship("Portfolio", back_populates="user", cascade="all, delete-orphan")

    @property
    def primary_wallet(self):
        return next((w for w in self.wallets if w.is_primary), self.wallets[0] if self.wallets else None)


class Wallet(db.Model):
    __tablename__ = "wallets"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    address = db.Column(db.String(64), unique=True, nullable=False, index=True)
    network = db.Column(db.String(16), default="devnet")
    is_primary = db.Column(db.Boolean, default=True)
    verified_at = db.Column(db.DateTime, default=_now)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)

    user = db.relationship("User", back_populates="wallets")


class AuthNonce(db.Model):
    __tablename__ = "auth_nonces"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    address = db.Column(db.String(64), nullable=False, index=True)
    nonce = db.Column(db.String(64), nullable=False, unique=True)
    message = db.Column(db.Text, nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    used_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)


class League(db.Model):
    __tablename__ = "leagues"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    slug = db.Column(db.String(80), unique=True, nullable=False, index=True)
    name = db.Column(db.String(80), nullable=False)
    description = db.Column(db.Text, default="")
    creator_id = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=False, index=True)
    visibility = db.Column(db.String(10), default="public", nullable=False, index=True)
    status = db.Column(db.String(16), default="open", nullable=False, index=True)
    category = db.Column(db.String(20), default="all", nullable=False, index=True)
    theme = db.Column(db.String(16), default="blue")
    entry_fee_usd = db.Column(db.Numeric(10, 2), default=0, nullable=False)
    starting_capital = db.Column(db.Numeric(14, 2), default=10000, nullable=False)
    max_participants = db.Column(db.Integer, default=20, nullable=False)
    min_participants = db.Column(db.Integer, default=2, nullable=False)
    start_at = db.Column(db.DateTime, nullable=False, index=True)
    end_at = db.Column(db.DateTime, nullable=False, index=True)
    invite_code = db.Column(db.String(12), unique=True, index=True)
    frozen_at = db.Column(db.DateTime)
    settled_at = db.Column(db.DateTime)
    cancelled_at = db.Column(db.DateTime)
    cancellation_reason = db.Column(db.String(200))
    onchain_registered = db.Column(db.Boolean, default=False)
    onchain_signature = db.Column(db.String(120))
    # Devnet USDC escrow (populated when the league is created in devnet mode)
    escrow_address = db.Column(db.String(64))
    vault_address = db.Column(db.String(64))
    treasury_wallet = db.Column(db.String(64))
    platform_fee_bps = db.Column(db.Integer, default=500, nullable=False)
    entry_fee_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    gross_pool_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    net_pool_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    platform_fee_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    escrow_init_signature = db.Column(db.String(120))
    escrow_close_signature = db.Column(db.String(120))
    escrow_settle_signature = db.Column(db.String(120))
    escrow_cancel_signature = db.Column(db.String(120))
    escrow_created_at = db.Column(db.DateTime)
    escrow_settled_at = db.Column(db.DateTime)
    escrow_cancelled_at = db.Column(db.DateTime)
    settlement_prices = db.Column(db.JSON)
    settlement_source = db.Column(db.String(40))
    settlement_note = db.Column(db.Text)
    auto_start = db.Column(db.Boolean, default=True)
    show_portfolios = db.Column(db.Boolean, default=True)
    is_demo = db.Column(db.Boolean, default=False, nullable=False, index=True)
    created_at = db.Column(db.DateTime, default=_now, nullable=False, index=True)
    updated_at = db.Column(db.DateTime, default=_now, onupdate=_now, nullable=False)

    creator = db.relationship("User", foreign_keys=[creator_id])
    rules = db.relationship("LeagueRules", back_populates="league", uselist=False, cascade="all, delete-orphan")
    participants = db.relationship(
        "LeagueParticipant", back_populates="league", cascade="all, delete-orphan", order_by="LeagueParticipant.joined_at"
    )
    portfolios = db.relationship("Portfolio", back_populates="league", cascade="all, delete-orphan")
    assets = db.relationship("AssetSnapshot", back_populates="league", cascade="all, delete-orphan")
    invitations = db.relationship("LeagueInvitation", back_populates="league", cascade="all, delete-orphan")
    prizes = db.relationship("PrizeDistribution", back_populates="league", cascade="all, delete-orphan")

    __table_args__ = (
        db.CheckConstraint("max_participants >= 2", name="ck_league_max_participants"),
        db.CheckConstraint("entry_fee_usd >= 0", name="ck_league_entry_fee"),
    )


class LeagueRules(db.Model):
    __tablename__ = "league_rules"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), unique=True, nullable=False)
    duration_hours = db.Column(db.Integer, default=168, nullable=False)
    prize_structure = db.Column(db.String(24), default="top_three", nullable=False)
    max_assets = db.Column(db.Integer, default=5, nullable=False)
    min_asset_allocation_pct = db.Column(db.Float, default=1.0, nullable=False)
    eligibility = db.Column(db.JSON, nullable=False)
    transfer_rules = db.Column(db.JSON, nullable=False)
    entry_fee_mode = db.Column(db.String(16), default="simulated", nullable=False)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)

    league = db.relationship("League", back_populates="rules")


class LeagueParticipant(db.Model):
    __tablename__ = "league_participants"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    status = db.Column(db.String(16), default="joined", nullable=False)
    entry_mode = db.Column(db.String(12), default="demo", nullable=False)
    entry_tx_signature = db.Column(db.String(120))
    payment_status = db.Column(db.String(16), default="not_required", nullable=False)
    payment_amount_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    refund_signature = db.Column(db.String(120))
    refunded_at = db.Column(db.DateTime)
    joined_at = db.Column(db.DateTime, default=_now, nullable=False)
    rank = db.Column(db.Integer)
    last_known_rank = db.Column(db.Integer)
    rank_updated_at = db.Column(db.DateTime)
    final_value = db.Column(db.Numeric(18, 4))
    final_return_pct = db.Column(db.Float)
    prize_usd = db.Column(db.Numeric(14, 2), default=0)
    is_demo = db.Column(db.Boolean, default=False, nullable=False)
    penalty_pct = db.Column(db.Float, default=0.0, nullable=False)
    penalised_return_pct = db.Column(db.Float)

    league = db.relationship("League", back_populates="participants")
    user = db.relationship("User", back_populates="participations")
    portfolio_id = db.Column(db.String(32), db.ForeignKey("portfolios.id"), unique=True)
    portfolio = db.relationship("Portfolio", back_populates="participant", uselist=False, foreign_keys=[portfolio_id])

    __table_args__ = (
        db.UniqueConstraint("league_id", "user_id", name="uq_participant_league_user"),
    )


class Portfolio(db.Model):
    __tablename__ = "portfolios"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)
    submitted_at = db.Column(db.DateTime, default=_now, nullable=False)
    updated_at = db.Column(db.DateTime, default=_now, onupdate=_now, nullable=False)
    initial_value = db.Column(db.Numeric(16, 2), default=10000)
    frozen_at = db.Column(db.DateTime)
    transfer_count = db.Column(db.Integer, default=0, nullable=False)
    penalty_pct = db.Column(db.Float, default=0.0, nullable=False)
    rule_snapshot = db.Column(db.JSON)
    is_submitted = db.Column(db.Boolean, default=True, nullable=False)
    cash_balance = db.Column(db.Numeric(18, 4), default=0, server_default="0", nullable=False)
    realized_pnl = db.Column(db.Numeric(18, 4), default=0, server_default="0", nullable=False)

    league = db.relationship("League", back_populates="portfolios")
    user = db.relationship("User", back_populates="portfolios")
    participant = db.relationship(
        "LeagueParticipant", back_populates="portfolio", uselist=False, foreign_keys="LeagueParticipant.portfolio_id"
    )
    assets = db.relationship("PortfolioAsset", back_populates="portfolio", cascade="all, delete-orphan")
    transactions = db.relationship(
        "PortfolioTransaction", back_populates="portfolio", cascade="all, delete-orphan",
        order_by="PortfolioTransaction.created_at.desc()",
    )

    __table_args__ = (
        db.UniqueConstraint("league_id", "user_id", name="uq_portfolio_league_user"),
    )


class PortfolioAsset(db.Model):
    __tablename__ = "portfolio_assets"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    portfolio_id = db.Column(db.String(32), db.ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=False, index=True)
    coingecko_id = db.Column(db.String(80), nullable=False, index=True)
    symbol = db.Column(db.String(20), nullable=False)
    name = db.Column(db.String(80), nullable=False)
    image = db.Column(db.String(300))
    allocation_pct = db.Column(db.Float, nullable=False)
    side = db.Column(db.String(8), default="long", server_default="long", nullable=False)
    collateral_usd = db.Column(db.Numeric(18, 4), default=0, server_default="0", nullable=False)
    quantity = db.Column(db.Numeric(28, 12), default=0)
    start_price = db.Column(db.Numeric(28, 12), default=0)
    start_value = db.Column(db.Numeric(18, 4), default=0)
    end_price = db.Column(db.Numeric(28, 12))
    end_value = db.Column(db.Numeric(18, 4))
    price_source = db.Column(db.String(20), default="live")

    portfolio = db.relationship("Portfolio", back_populates="assets")

    __table_args__ = (
        db.UniqueConstraint("portfolio_id", "coingecko_id", name="uq_portfolio_asset"),
    )


class AssetSnapshot(db.Model):
    __tablename__ = "asset_snapshots"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), nullable=False, index=True)
    coingecko_id = db.Column(db.String(80), nullable=False, index=True)
    symbol = db.Column(db.String(20), nullable=False)
    name = db.Column(db.String(90), nullable=False)
    image = db.Column(db.String(300))
    categories = db.Column(db.JSON)
    network = db.Column(db.String(30))
    market_cap = db.Column(db.Float)
    volume_24h = db.Column(db.Float)
    price_at_freeze = db.Column(db.Numeric(28, 12))
    is_stablecoin = db.Column(db.Boolean, default=False)
    frozen_at = db.Column(db.DateTime, default=_now, nullable=False)

    league = db.relationship("League", back_populates="assets")

    __table_args__ = (
        db.UniqueConstraint("league_id", "coingecko_id", name="uq_league_asset"),
    )


class MarketAsset(db.Model):
    __tablename__ = "market_assets"

    id = db.Column(db.String(80), primary_key=True)
    symbol = db.Column(db.String(20), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    image = db.Column(db.String(300))
    price_usd = db.Column(db.Float)
    market_cap = db.Column(db.Float)
    market_cap_rank = db.Column(db.Integer)
    volume_24h = db.Column(db.Float)
    change_24h = db.Column(db.Float)
    change_7d = db.Column(db.Float)
    categories = db.Column(db.JSON, default=list)
    network = db.Column(db.String(30), default="Other")
    platforms = db.Column(db.JSON, default=dict)
    is_stablecoin = db.Column(db.Boolean, default=False)
    sparkline = db.Column(db.JSON)
    source = db.Column(db.String(20), default="live")
    updated_at = db.Column(db.DateTime, default=_now, index=True)


class MarketPriceSnapshot(db.Model):
    __tablename__ = "market_price_snapshots"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    coingecko_id = db.Column(db.String(80), nullable=False, index=True)
    price_usd = db.Column(db.Float, nullable=False)
    market_cap = db.Column(db.Float)
    volume_24h = db.Column(db.Float)
    change_24h = db.Column(db.Float)
    source = db.Column(db.String(20), default="live")
    captured_at = db.Column(db.DateTime, default=_now, nullable=False, index=True)

    __table_args__ = (
        db.Index("ix_price_snapshot_asset_time", "coingecko_id", "captured_at"),
    )


class MarketCache(db.Model):
    __tablename__ = "market_cache"

    key = db.Column(db.String(160), primary_key=True)
    payload = db.Column(db.Text, nullable=False)
    fetched_at = db.Column(db.DateTime, default=_now, nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    source = db.Column(db.String(20), default="live")
    status = db.Column(db.String(20), default="ok")
    error = db.Column(db.Text)


class PortfolioTransaction(db.Model):
    __tablename__ = "portfolio_transactions"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    portfolio_id = db.Column(db.String(32), db.ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = db.Column(db.String(20), nullable=False)
    coingecko_id = db.Column(db.String(80))
    symbol = db.Column(db.String(20))
    quantity_delta = db.Column(db.Float, default=0)
    price_usd = db.Column(db.Float, default=0)
    value_usd = db.Column(db.Float, default=0)
    cash_delta = db.Column(db.Float, default=0, server_default="0", nullable=False)
    realized_pnl = db.Column(db.Float, default=0, server_default="0", nullable=False)
    penalty_pct = db.Column(db.Float, default=0)
    note = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, default=_now, nullable=False, index=True)

    portfolio = db.relationship("Portfolio", back_populates="transactions")


class LeagueInvitation(db.Model):
    __tablename__ = "league_invitations"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), nullable=False, index=True)
    code = db.Column(db.String(12), unique=True, nullable=False, index=True)
    created_by = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=False)
    uses = db.Column(db.Integer, default=0, nullable=False)
    max_uses = db.Column(db.Integer)
    expires_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)

    league = db.relationship("League", back_populates="invitations")


class PrizeDistribution(db.Model):
    __tablename__ = "prize_distributions"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id", ondelete="CASCADE"), nullable=False, index=True)
    rank = db.Column(db.Integer, nullable=False)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=False, index=True)
    pct = db.Column(db.Float, nullable=False)
    amount_usd = db.Column(db.Numeric(14, 2), nullable=False)
    amount_base_units = db.Column(db.BigInteger, default=0, nullable=False)
    status = db.Column(db.String(16), default="simulated", nullable=False)
    tx_signature = db.Column(db.String(120))
    created_at = db.Column(db.DateTime, default=_now, nullable=False)
    claimed_at = db.Column(db.DateTime)

    league = db.relationship("League", back_populates="prizes")
    user = db.relationship("User")

    __table_args__ = (
        db.UniqueConstraint("league_id", "rank", name="uq_prize_league_rank"),
    )


class BlockchainTransaction(db.Model):
    __tablename__ = "blockchain_transactions"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=True, index=True)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id"), nullable=True, index=True)
    signature = db.Column(db.String(120), unique=True, nullable=False, index=True)
    kind = db.Column(db.String(24), nullable=False)
    network = db.Column(db.String(12), default="devnet")
    status = db.Column(db.String(16), default="confirmed")
    slot = db.Column(db.Integer)
    block_time = db.Column(db.DateTime)
    memo = db.Column(db.Text)
    verified_at = db.Column(db.DateTime, default=_now, nullable=False)
    meta = db.Column(db.JSON)
    created_at = db.Column(db.DateTime, default=_now, nullable=False)

    user = db.relationship("User")
    league = db.relationship("League")


class Activity(db.Model):
    __tablename__ = "activities"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=True, index=True)
    league_id = db.Column(db.String(32), db.ForeignKey("leagues.id"), nullable=True, index=True)
    kind = db.Column(db.String(32), nullable=False)
    message = db.Column(db.String(300), nullable=False)
    meta = db.Column(db.JSON)
    created_at = db.Column(db.DateTime, default=_now, nullable=False, index=True)

    user = db.relationship("User")
    league = db.relationship("League")


class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    actor_id = db.Column(db.String(32), db.ForeignKey("users.id"), nullable=True)
    action = db.Column(db.String(60), nullable=False, index=True)
    target = db.Column(db.String(100))
    meta = db.Column(db.JSON)
    ip = db.Column(db.String(64))
    created_at = db.Column(db.DateTime, default=_now, nullable=False, index=True)

    actor = db.relationship("User")


def record_audit(action, target=None, meta=None, actor_id=None, ip=None):
    entry = AuditLog(action=action, target=target, meta=meta or {}, actor_id=actor_id, ip=ip)
    db.session.add(entry)
    return entry


def record_activity(kind, message, league_id=None, user_id=None, meta=None):
    entry = Activity(kind=kind, message=message, league_id=league_id, user_id=user_id, meta=meta or {})
    db.session.add(entry)
    return entry
