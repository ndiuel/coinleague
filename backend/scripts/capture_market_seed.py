"""Capture a real CoinGecko snapshot for offline-safe demo seeding.

Uses only a handful of requests:
  * top 500 markets, including CoinGecko's 7-day hourly sparkline
  * category membership for the long-tail league presets (best effort)
  * global market snapshot

Historical demo prices are taken directly from the official 7-day sparkline
(with timestamps reconstructed from the capture time). The output is a genuine
timestamped cache; the app labels it as cached when CoinGecko is unreachable.

    python scripts/capture_market_seed.py
"""
import json
import sys
import time
from pathlib import Path

import requests

BASE = "https://api.coingecko.com/api/v3"
OUT = Path(__file__).resolve().parent.parent / "seed_data" / "market_seed.json"
CATEGORIES = {
    "artificial-intelligence": [
        "fetch-ai", "bittensor", "render-token", "singularitynet", "akash-network",
        "virtuals-protocol", "artificial-superintelligence-alliance", "grass", "io-net",
        "numeraire", "ocean-protocol", "theta-token", "phala-network", "cortex",
        "oraichain-token", "allora", "ai16z", "aixbt", "cookie", "nosana",
    ],
    "meme-token": [
        "dogecoin", "shiba-inu", "pepe", "bonk", "dogwifcoin", "floki", "brett-based",
        "mog-coin", "book-of-meme", "fartcoin", "cat-in-a-dogs-world", "turbo",
        "popcat", "spx6900", "baby-doge-coin", "wojak", "dogelon-mars", "slerf",
        "meme-coins", "mog",
    ],
    "decentralized-finance-defi": [
        "uniswap", "aave", "maker", "lido-dao", "curve-dao-token",
        "compound-governance-token", "sushiswap", "pancakeswap-token",
        "jupiter-exchange-solana", "raydium", "hyperliquid", "pendle", "ethena",
        "morpho", "sky", "1inch", "convex-finance", "balancer", "gmx", "dydx-chain",
    ],
    "gaming": [
        "immutable-x", "the-sandbox", "decentraland", "gala", "axie-infinity",
        "beam-2", "enjincoin", "gods-unchained", "illuvium", "pixel", "portal",
        "bigtime", "ultra", "function-x", "wemix-token", "chromia", "stratis",
        "vulcan-forged", "yield-guild-games", "nfprompt",
    ],
    "solana-ecosystem": [
        "solana", "jupiter-exchange-solana", "raydium", "jito-governance-token",
        "bonk", "dogwifcoin", "pyth-network", "helium", "marinade-finance", "orca",
        "drift-protocol", "render-token", "solana-name-service", "helium-mobile",
        "jito-staked-sol", "jupiter-perpetuals", "sanctum-2", "meteora", "parcl",
        "tensor", "kamino", "marginfi", "saber", "step-finance", "serum",
    ],
    "real-world-assets-rwa": [
        "ondo-finance", "maker", "polymesh", "centrifuge", "goldfinch",
        "maple-finance", "truefi", "pendle", "quant-network", "xdc-network",
        "propy", "tangible", "blocksquare", "landshare", "realt", "defactor",
        "creditcoin", "phoenix-global", "stasis-eurs", "usual",
    ],
    "layer-1": [
        "bitcoin", "ethereum", "solana", "cardano", "avalanche-2", "polkadot",
        "near", "sui", "aptos", "sei-network", "tron", "the-open-network",
        "cosmos", "algorand", "stellar", "internet-computer", "hedera-hashgraph",
        "litecoin", "bitcoin-cash", "ethereum-classic",
    ],
    "layer-2": [
        "arbitrum", "optimism", "polygon-ecosystem-token", "immutable-x", "starknet",
        "zksync", "mantle", "loopring", "metis-token", "blast", "manta-network",
        "dydx-chain", "celestia", "scroll", "linea", "taiko", "mode", "boba-network",
    ],
}
NATIVE = {
    "solana": "Solana", "ethereum": "Ethereum", "binancecoin": "BNB Chain",
    "bitcoin": "Bitcoin", "avalanche-2": "Avalanche", "sui": "Sui", "aptos": "Aptos",
    "the-open-network": "TON", "tron": "Tron", "cardano": "Cardano", "cosmos": "Cosmos",
    "render-token": "Solana", "jupiter-exchange-solana": "Solana",
    "jito-governance-token": "Solana", "bonk": "Solana", "dogwifcoin": "Solana",
    "pyth-network": "Solana", "helium": "Solana", "raydium": "Solana",
    "marinade-finance": "Solana", "solana-name-service": "Solana", "orca": "Solana",
}
STABLE = {
    "tether", "usd-coin", "dai", "first-digital-usd", "ethena-usde", "usds",
    "paypal-usd", "true-usd", "frax", "usdd", "binance-usd", "gemini-dollar",
    "paxos-standard", "rlusd", "usdt0", "fdusd", "susde", "susds",
}
STABLE_SYMBOLS = {"USDT", "USDC", "DAI", "FDUSD", "USDE", "USDS", "PYUSD", "TUSD",
                  "USDD", "GUSD", "FRAX", "USDP", "RLUSD", "SUSDE", "SUSDS", "USD1"}

session = requests.Session()
session.headers.update({"Accept": "application/json", "User-Agent": "CoinLeague-seed/1.0"})
last_call = [0.0]


def call(path, params=None, attempts=6, min_gap=14.0):
    for attempt in range(attempts):
        wait = min_gap - (time.time() - last_call[0])
        if wait > 0:
            time.sleep(wait)
        last_call[0] = time.time()
        try:
            resp = session.get(f"{BASE}{path}", params=params or {}, timeout=45)
        except requests.RequestException as exc:
            print(f"  network error: {exc}", file=sys.stderr, flush=True)
            time.sleep(10 * (attempt + 1))
            continue
        if resp.status_code == 200:
            print(f"  ok {path}", flush=True)
            return resp.json()
        if resp.status_code == 429:
            delay = min(120, 30 * (attempt + 1))
            print(f"  rate limited, waiting {delay}s", file=sys.stderr, flush=True)
            time.sleep(delay)
            continue
        print(f"  HTTP {resp.status_code} {path}: {resp.text[:180]}", file=sys.stderr, flush=True)
        time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"Could not fetch {path}")


def network_for(coin_id, categories):
    if coin_id in NATIVE:
        return NATIVE[coin_id]
    text = " ".join(categories).lower()
    if "solana" in text:
        return "Solana"
    if "base" in text:
        return "Base"
    return "Other"


def main():
    captured_epoch = int(time.time())
    print("Fetching top 500 markets with 7d sparklines...", flush=True)
    markets = []
    for page in (1, 2):
        rows = call("/coins/markets", {
            "vs_currency": "usd", "order": "market_cap_desc", "per_page": 250,
            "page": page, "sparkline": "true",
            "price_change_percentage": "24h,7d,14d,30d",
        })
        markets.extend(rows)
        print(f"  page {page}: {len(rows)} assets", flush=True)
    by_id = {row["id"]: row for row in markets}
    print(f"Universe: {len(by_id)} assets", flush=True)

    # Category membership from CoinGecko, with a curated fallback for metadata.
    category_map = {cid: set() for cid in by_id}
    api_category_ok = 0
    for category in CATEGORIES:
        try:
            rows = call("/coins/markets", {
                "vs_currency": "usd", "category": category, "order": "market_cap_desc",
                "per_page": 250, "page": 1, "sparkline": "false",
                "price_change_percentage": "24h,7d",
            }, attempts=3, min_gap=20.0)
            for row in rows:
                category_map.setdefault(row["id"], set()).add(category)
                if row["id"] not in by_id:
                    by_id[row["id"]] = row
            api_category_ok += 1
            print(f"  category {category}: {len(rows)}", flush=True)
        except RuntimeError as exc:
            print(f"  category {category} unavailable; using curated fallback", file=sys.stderr, flush=True)
    for category, ids in CATEGORIES.items():
        for coin_id in ids:
            if coin_id in by_id:
                category_map.setdefault(coin_id, set()).add(category)

    captured_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(captured_epoch))
    assets = []
    history = {}
    for row in by_id.values():
        categories = sorted(category_map.get(row["id"], []))
        symbol = str(row.get("symbol") or "").upper()
        stable = row["id"] in STABLE or symbol in STABLE_SYMBOLS or "stablecoin" in row["id"]
        spark = ((row.get("sparkline_in_7d") or {}).get("price")) or []
        # CoinGecko's sparkline is hourly, ending at capture time.
        points = []
        for index, price in enumerate(spark):
            ts = (captured_epoch - (len(spark) - 1 - index) * 3600) * 1000
            points.append([ts, round(float(price), 10)])
        if points:
            history[row["id"]] = points
        assets.append({
            "id": row["id"],
            "symbol": symbol,
            "name": row.get("name"),
            "image": row.get("image"),
            "current_price": row.get("current_price"),
            "market_cap": row.get("market_cap"),
            "market_cap_rank": row.get("market_cap_rank"),
            "total_volume": row.get("total_volume"),
            "price_change_percentage_24h": row.get("price_change_percentage_24h"),
            "price_change_percentage_7d_in_currency": row.get("price_change_percentage_7d_in_currency"),
            "price_change_percentage_14d_in_currency": row.get("price_change_percentage_14d_in_currency"),
            "price_change_percentage_30d_in_currency": row.get("price_change_percentage_30d_in_currency"),
            "sparkline_in_7d": {"price": spark[:: max(1, len(spark) // 42)][:42]} if spark else None,
            "categories": categories,
            "network": network_for(row["id"], categories),
            "is_stablecoin": stable,
        })

    global_data = None
    try:
        global_data = call("/global", attempts=2, min_gap=20.0).get("data")
    except RuntimeError:
        pass

    payload = {
        "captured_at": captured_at,
        "source": "CoinGecko Demo API: /coins/markets (7d hourly sparkline) + /coins/markets?category=",
        "disclaimer": (
            "Real CoinGecko market data cached for seeding. Historical demo prices come from the "
            "official 7-day hourly sparkline with timestamps anchored at captured_at. Not live data."
        ),
        "category_api_calls": api_category_ok,
        "assets": assets,
        "history": history,
        "global": global_data,
        "categories": {category: sum(1 for a in assets if category in a["categories"]) for category in CATEGORIES},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_mb = OUT.stat().st_size / (1024 * 1024)
    print(f"Wrote {OUT} ({size_mb:.2f} MB, {len(assets)} assets, {len(history)} histories, "
          f"{api_category_ok} category calls)", flush=True)


if __name__ == "__main__":
    main()
