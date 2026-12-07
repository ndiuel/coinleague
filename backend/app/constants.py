"""Product constants shared by the API, eligibility engine and seed data."""

PRESETS = {
    "all": {
        "label": "All Cryptocurrencies",
        "short": "All",
        "description": "The whole liquid market. Any eligible asset goes.",
        "categories": [],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "blue",
    },
    "ai": {
        "label": "AI League",
        "short": "AI",
        "description": "Artificial intelligence, agents and compute tokens.",
        "categories": ["artificial-intelligence"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "violet",
    },
    "meme": {
        "label": "Meme Coin League",
        "short": "Meme",
        "description": "High-conviction chaos. Meme coins only.",
        "categories": ["meme-token"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "amber",
    },
    "defi": {
        "label": "DeFi League",
        "short": "DeFi",
        "description": "Lending, DEXs, yield and on-chain finance.",
        "categories": ["decentralized-finance-defi"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "teal",
    },
    "gaming": {
        "label": "Gaming League",
        "short": "Gaming",
        "description": "GameFi, gaming platforms and play-to-own economies.",
        "categories": ["gaming"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 50_000,
        "exclude_stablecoins": True,
        "color": "rose",
    },
    "solana": {
        "label": "Solana Ecosystem League",
        "short": "Solana",
        "description": "The fastest chain and everything building on it.",
        "categories": ["solana-ecosystem"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "green",
    },
    "rwa": {
        "label": "RWA League",
        "short": "RWA",
        "description": "Real-world assets, treasuries and tokenised credit.",
        "categories": ["real-world-assets-rwa"],
        "min_market_cap": None,
        "max_market_cap": None,
        "min_volume_24h": 25_000,
        "exclude_stablecoins": True,
        "color": "indigo",
    },
    "microcap": {
        "label": "Microcap League",
        "short": "Microcap",
        "description": "Small caps under $50M. Higher risk, higher upside.",
        "categories": [],
        "min_market_cap": 1_000_000,
        "max_market_cap": 50_000_000,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "orange",
    },
    "smallcap": {
        "label": "Small-Cap League",
        "short": "Small-cap",
        "description": "The $50M–$500M sweet spot.",
        "categories": [],
        "min_market_cap": 50_000_000,
        "max_market_cap": 500_000_000,
        "min_volume_24h": 100_000,
        "exclude_stablecoins": True,
        "color": "sky",
    },
}

CATEGORY_CHOICES = [
    {"id": "artificial-intelligence", "label": "AI"},
    {"id": "decentralized-finance-defi", "label": "DeFi"},
    {"id": "gaming", "label": "Gaming"},
    {"id": "meme-token", "label": "Meme"},
    {"id": "layer-1", "label": "Layer 1"},
    {"id": "layer-2", "label": "Layer 2"},
    {"id": "real-world-assets-rwa", "label": "Real World Assets"},
    {"id": "solana-ecosystem", "label": "Solana Ecosystem"},
    {"id": "stablecoins", "label": "Stablecoins"},
]

# Category slugs fetched from CoinGecko to build the local asset universe.
UNIVERSE_CATEGORIES = [
    "artificial-intelligence",
    "meme-token",
    "decentralized-finance-defi",
    "gaming",
    "solana-ecosystem",
    "real-world-assets-rwa",
    "layer-1",
    "layer-2",
]

NETWORKS = [
    "Solana",
    "Ethereum",
    "BNB Chain",
    "Bitcoin",
    "Base",
    "Arbitrum",
    "Optimism",
    "Polygon",
    "Avalanche",
    "Sui",
    "Aptos",
    "TON",
    "Tron",
    "Cardano",
    "Cosmos",
    "Other",
]

# Best-effort native chain mapping for the top of the market. The backend also
# enriches assets with CoinGecko platform metadata when available.
NATIVE_NETWORKS = {
    "solana": "Solana",
    "ethereum": "Ethereum",
    "binancecoin": "BNB Chain",
    "bitcoin": "Bitcoin",
    "base-ethereum": "Base",
    "arbitrum": "Arbitrum",
    "optimism": "Optimism",
    "polygon-ecosystem-token": "Polygon",
    "matic-network": "Polygon",
    "avalanche-2": "Avalanche",
    "sui": "Sui",
    "aptos": "Aptos",
    "the-open-network": "TON",
    "tron": "Tron",
    "cardano": "Cardano",
    "cosmos": "Cosmos",
    "render-token": "Solana",
    "jupiter-exchange-solana": "Solana",
    "jito-governance-token": "Solana",
    "bonk": "Solana",
    "dogwifcoin": "Solana",
    "pyth-network": "Solana",
    "helium": "Solana",
    "raydium": "Solana",
    "marinade-finance": "Solana",
    "solana-name-service": "Solana",
    "orca": "Solana",
    "helium-mobile": "Solana",
}

STABLECOIN_IDS = {
    "tether", "usd-coin", "dai", "first-digital-usd", "ethena-usde", "usds",
    "paypal-usd", "true-usd", "frax", "usdd", "binance-usd", "gemini-dollar",
    "paxos-standard", "usd1-wlfi", "rlusd", "usdt0", "susds", "fdusd",
    "wrapped-usdc", "bridged-usdc", "usd-coin-ethereum-bridged", "susde",
}

DURATIONS = [24, 72, 168, 336, 720]  # hours: 24h, 3d, 7d, 14d, 30d

PRIZE_STRUCTURES = {
    "winner_takes_all": {"label": "Winner takes all", "split": [100]},
    "top_two": {"label": "Top two · 70 / 30", "split": [70, 30]},
    "top_three": {"label": "Top three · 60 / 25 / 15", "split": [60, 25, 15]},
}

DEFAULT_ELIGIBILITY = {
    "preset": "all",
    "categories": [],
    "networks": [],
    "min_market_cap": None,
    "max_market_cap": None,
    "min_volume_24h": 100_000,
    "excluded_asset_ids": [],
    "exclude_stablecoins": True,
}

DEFAULT_TRANSFER_RULES = {
    "allow_transfers": True,
    "free_transfers_per_week": 5,
    "extra_transfer_penalty_pct": 0.5,
    "lock_before_end_hours": 24,
    "max_transfers_per_league": 40,
}

SCORING_METHOD = (
    "Return = (portfolio value at the latest price snapshot / starting capital − 1) × 100. "
    "All participants start with the same virtual capital and fill at league-start prices. "
    "Ties break by earlier portfolio submission, then by user handle."
)
