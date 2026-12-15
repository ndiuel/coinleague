export type User = {
  id: string;
  handle: string;
  display_name: string;
  avatar_color: string;
  is_demo: boolean;
  created_at?: string;
  wallet_address?: string | null;
  wallet_network?: string | null;
};

export type SessionPayload = {
  authenticated: boolean;
  user: User | null;
  wallet: Wallet | null;
  mode: "demo" | "wallet" | null;
  admin: boolean;
  server_time?: string;
  demo_available?: boolean;
};

export type Wallet = {
  id: string;
  address: string;
  network: string;
  is_primary: boolean;
  verified_at: string;
  explorer_url?: string | null;
};

export type Participant = {
  id?: string;
  participant_id?: string;
  user?: User;
  handle?: string;
  display_name?: string;
  avatar_color?: string;
  is_demo?: boolean;
  entry_mode?: string;
  entry_tx_signature?: string | null;
  payment_status?: string;
  payment_amount_base_units?: number;
  refund_signature?: string | null;
  joined_at?: string;
  status?: string;
  rank?: number | null;
  prize_usd?: number;
  position?: number;
};

export type LeagueSummary = {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: string;
  phase: string;
  visibility: string;
  category: string;
  category_label: string;
  category_short: string;
  theme: string;
  entry_fee_usd: number;
  entry_fee_mode: string;
  entry_fee_base_units?: number;
  platform_fee_bps?: number;
  gross_pool_usd?: number;
  platform_fee_usd?: number;
  net_pool_usd?: number;
  escrow?: EscrowInfo | null;
  starting_capital: number;
  max_participants: number;
  min_participants: number;
  participant_count: number;
  spots_left: number;
  max_assets: number;
  duration_hours: number;
  prize_structure: string;
  prize_label: string;
  prize_pool_usd: number;
  start_at: string;
  end_at: string;
  created_at: string;
  settled_at?: string | null;
  creator?: User | null;
  creator_handle?: string;
  is_member: boolean;
  my_participation?: {
    id: string;
    status: string;
    rank: number | null;
    entry_mode: string;
    payment_status?: string;
    payment_amount_base_units?: number;
    entry_tx_signature?: string | null;
    refund_signature?: string | null;
    refunded_at?: string | null;
    joined_at: string;
  } | null;
  is_creator: boolean;
  eligible_count?: number | null;
  onchain_registered: boolean;
  onchain_signature?: string | null;
  frozen_at?: string | null;
  show_portfolios: boolean;
  is_demo: boolean;
  avatar_pile: Participant[];
  my_stats?: {
    rank: number | null;
    return_pct: number;
    adjusted_return_pct: number;
    value: number;
    movement: number;
    portfolio_submitted: boolean;
    asset_count: number;
    prize_usd: number;
    needs_portfolio: boolean;
    transfers_used: number;
  };
  price_as_of?: string | null;
  prices_stale?: boolean;
};

export type Eligibility = {
  preset: string;
  label?: string;
  categories: string[];
  networks: string[];
  min_market_cap: number | null;
  max_market_cap: number | null;
  min_volume_24h: number | null;
  excluded_asset_ids: string[];
  exclude_stablecoins: boolean;
};

export type LeagueRules = {
  duration_hours: number;
  entry_fee_mode: string;
  prize_structure: string;
  prize_split: number[];
  max_assets: number;
  min_asset_allocation_pct: number;
  transfer_rules: {
    allow_transfers?: boolean;
    free_transfers_per_week?: number;
    extra_transfer_penalty_pct?: number;
    lock_before_end_hours?: number;
    max_transfers_per_league?: number;
  };
  eligibility: Eligibility;
  eligibility_label: string;
};

export type EscrowInfo = {
  program_id: string;
  usdc_mint: string;
  escrow_address: string;
  vault_address: string;
  treasury_wallet?: string | null;
  platform_fee_bps: number;
  entry_fee_base_units: number;
  init_signature?: string | null;
  close_signature?: string | null;
  settle_signature?: string | null;
  cancel_signature?: string | null;
  status: "open" | "settled" | "cancelled" | string;
  created_at?: string | null;
  settled_at?: string | null;
  cancelled_at?: string | null;
};

export type PrizeRow = {
  rank: number;
  pct: number;
  amount_usd: number;
  amount_base_units?: number;
  label?: string;
  status?: string;
  tx_signature?: string | null;
  explorer_url?: string | null;
  user?: User | null;
  created_at?: string;
  claimed_at?: string | null;
};

export type Prize = {
  structure: string;
  split: number[];
  participants: number;
  entry_fee_usd: number;
  entry_fee_base_units?: number;
  gross_pool_usd?: number;
  platform_fee_usd?: number;
  platform_fee_bps?: number;
  net_pool_usd?: number;
  pool_usd: number;
  mode: string;
  prizes: PrizeRow[];
};

export type MarketAsset = {
  id: string;
  symbol: string;
  name: string;
  image?: string | null;
  price: number;
  market_cap: number;
  market_cap_rank?: number | null;
  volume_24h: number;
  change_24h: number;
  change_7d?: number;
  categories: string[];
  network?: string;
  is_stablecoin?: boolean;
  sparkline?: number[] | null;
  updated_at?: string;
  source?: string;
  frozen?: boolean;
  description?: string | null;
};

export type LeagueDetail = LeagueSummary & {
  rules: LeagueRules;
  prize: Prize;
  scoring: string;
  invite_code?: string | null;
  invite_url?: string | null;
  settlement: {
    source?: string | null;
    note?: string | null;
    prices_locked: boolean;
    tx_explorer?: string | null;
    escrow_init_signature?: string | null;
    escrow_settle_signature?: string | null;
    escrow_cancel_signature?: string | null;
    escrow_settle_explorer?: string | null;
    escrow_cancel_explorer?: string | null;
  };
  eligible_preview: MarketAsset[];
  eligible_count: number;
  category_breakdown?: Record<string, number>;
  participants: Participant[];
  activities: ActivityItem[];
  my_portfolio:
    | {
        id: string;
        submitted_at: string;
        updated_at: string;
        assets: {
          id: string;
          symbol: string;
          name: string;
          image?: string;
          allocation_pct: number;
          quantity: number;
          start_price: number;
        }[];
      }
    | null;
};

export type ActivityItem = {
  id: string;
  kind: string;
  message: string;
  created_at: string;
  league_id?: string | null;
  league_name?: string | null;
  user?: User | null;
};

export type PortfolioAsset = {
  id: string;
  symbol: string;
  name: string;
  image?: string | null;
  allocation_pct: number;
  side?: "long" | "short";
  collateral_usd?: number;
  liquidation_price?: number | null;
  quantity: number;
  price: number;
  start_price: number;
  value: number;
  start_value: number;
  return_pct: number;
  weight_pct: number;
  price_source: string;
  updated_at?: string;
};

export type Portfolio = {
  id: string | null;
  submitted: boolean;
  submitted_at: string | null;
  value: number;
  starting_value: number;
  profit: number;
  return_pct: number;
  penalty_pct: number;
  adjusted_return_pct: number;
  asset_count: number;
  assets: PortfolioAsset[];
  transfers: number;
  frozen: boolean;
  league_id: string;
  user: User;
  starting_capital: number;
  available_capital: number;
  cash_balance: number;
  cash_weight_pct: number;
  realized_pnl: number;
  invested_capital: number;
  can_edit: boolean;
  edit_locked_reason?: string | null;
  price_as_of?: string | null;
  price_source?: string;
  prices_stale: boolean;
  missing_prices: string[];
  rules: {
    max_assets: number;
    min_asset_allocation_pct: number;
    transfer_rules: LeagueRules["transfer_rules"];
    lock_before_end_hours: number;
  };
  transfer_budget: {
    used_last_7_days: number;
    free_per_week: number;
    free_remaining: number;
    extra_penalty_pct: number;
    total_transfers: number;
    penalty_pct: number;
    locked_before_end_hours: number;
  };
  transactions: TransactionRow[];
};

export type TransactionRow = {
  id: string;
  kind: string;
  symbol?: string | null;
  coingecko_id?: string | null;
  quantity_delta: number;
  price_usd: number;
  value_usd: number;
  cash_delta?: number;
  realized_pnl?: number;
  penalty_pct: number;
  note?: string | null;
  created_at: string;
};

export type LeaderboardRow = {
  participant_id: string;
  user: User;
  is_demo: boolean;
  entry_mode: string;
  entry_tx_signature?: string | null;
  joined_at: string;
  submitted_at: string | null;
  status: string;
  value: number;
  profit: number;
  return_pct: number;
  penalty_pct: number;
  adjusted_return_pct: number;
  position: number;
  movement: number;
  position_change: "up" | "down" | "same" | "new";
  portfolio: Portfolio;
  prize_usd: number;
  final_rank?: number | null;
};

export type Leaderboard = {
  league_id: string;
  status: string;
  rows: LeaderboardRow[];
  price_as_of?: string | null;
  price_source: string;
  prices_stale: boolean;
  missing_prices: string[];
  total_portfolio_value: number;
  biggest_gainer?: { handle: string; return_pct: number } | null;
  biggest_loser?: { handle: string; return_pct: number } | null;
  scoring: string;
};

export type Pagination = {
  page: number;
  per_page: number;
  total: number;
  pages: number;
};

export type DemoStatus = {
  seeded: boolean;
  leagues: LeagueSummary[];
  players: User[];
  league_count: number;
  player_count: number;
  private_league?: LeagueSummary | null;
  private_invite: string;
  notice: string;
  server_time: string;
};

export type StatsPayload = {
  platform: {
    players: number;
    demo_players: number;
    leagues: number;
    active_leagues: number;
    completed_leagues: number;
    simulated_prizes_usd: number;
    market: {
      asset_count: number;
      as_of?: string | null;
      stale: boolean;
      source: string;
    };
  };
  market: {
    data: {
      total_market_cap_usd: number;
      total_volume_usd: number;
      market_cap_change_24h: number;
      btc_dominance: number;
      eth_dominance: number;
      active_cryptocurrencies: number;
      fear_greed?: { value?: number; sentiment?: string } | null;
      updated_at?: number;
    } | null;
    stale: boolean;
    as_of?: string;
  };
  categories: { id: string; label: string; description: string }[];
  server_time: string;
};

export type MarketOverview = {
  gainers: MarketAsset[];
  losers: MarketAsset[];
  top: MarketAsset[];
  trending: { coins: MarketAsset[]; stale?: boolean; as_of?: string; error?: string };
  global: {
    data: StatsPayload["market"]["data"];
    stale: boolean;
    as_of?: string;
  };
  market: {
    asset_count: number;
    as_of?: string | null;
    stale: boolean;
    source: string;
  };
  coingecko: Record<string, unknown>;
};

export type GlobalLeaderboard = {
  period: string;
  rows: {
    user: User;
    leagues: number;
    avg_return_pct: number;
    best_return_pct: number;
    wins: number;
    podiums: number;
    prize_usd: number;
    is_demo: boolean;
    position: number;
  }[];
  leagues_counted: number;
  scoring: string;
};

export type DashboardPayload = {
  user: User;
  leagues: LeagueSummary[];
  recommended: LeagueSummary[];
  summary: {
    active_leagues: number;
    open_leagues: number;
    completed_leagues: number;
    avg_active_return_pct: number;
    active_portfolio_value: number;
    portfolios_submitted: number;
    global_rank: number | null;
    global_avg_return_pct: number;
    total_prizes_usd: number;
  };
  global_leaderboard: GlobalLeaderboard["rows"];
  activities: ActivityItem[];
  market: { as_of?: string | null; stale: boolean; asset_count: number; source: string };
  server_time: string;
};

export type BlockchainTransaction = {
  id: string;
  signature: string;
  kind: string;
  network: string;
  status: string;
  slot?: number | null;
  block_time?: string | null;
  memo?: string | null;
  verified_at: string;
  league_id?: string | null;
  explorer_url: string;
  user?: User | null;
  league?: string | null;
};
