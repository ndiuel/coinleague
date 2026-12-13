# Long Tail submission pack

Everything needed to submit CoinLeague to **Long Tail: a CoinGecko API hackathon on Solana**.

- **Build window:** 1–15 December 2026, 23:59 UTC
- **Results:** 22 December 2026
- **Track:** Consumer Apps
- **Project:** CoinLeague
- **One-line pitch:** Fantasy football for crypto — draft a long-tail CoinGecko portfolio with friends, trade it with virtual cash and settle on one verified leaderboard.

Fill these in before submitting:

| Item | Value |
| --- | --- |
| Public GitHub repository | _add URL after publishing_ |
| Demo video (≤3 min, YouTube/Loom/X) | _add URL after recording_ |
| Live application | _add URL after deployment (optional but strongly recommended)_ |
| Team X handles | _add every team member's handle_ |

---

## Form answers (paste-ready)

### Project name

```text
CoinLeague
```

### One-line pitch

```text
Fantasy football for crypto: draft a long-tail CoinGecko portfolio with friends, trade it with virtual cash and settle on one verified leaderboard.
```

### What role does CoinGecko API play in your project?

```text
CoinGecko is the market engine, not a decoration. The backend builds a 1,600+ asset universe from CoinGecko markets and category endpoints, then uses it for league discovery, eligibility filters (category, ecosystem, market cap, volume, stablecoin exclusion) and the live asset picker. Every price, 24h/7d change, sparkline and market cap comes from CoinGecko and is cached server-side with timestamps. Portfolios are valued as cash plus quantity times the latest CoinGecko price. At settlement the backend freezes one CoinGecko price map and ranks every participant on the same data, so results are reproducible. The seeded Genesis Meme Cup uses CoinGecko's official 7-day hourly history for its start and end prices. If the API is stale or unavailable, the UI labels cached data and pauses price-locking actions instead of inventing a number. The browser never calls CoinGecko and no key is exposed to the client.
```

### How does your project use Solana?

```text
Solana Devnet provides identity and verifiable receipts. Users sign in with Phantom: the backend issues a one-time nonce, verifies the Ed25519 signature with PyNaCl and rejects replays. For league actions, the wallet can submit a small memo transaction using Solana's native Memo program (no custom contract). The memo records a league registration, a participation receipt or a prize claim, such as coinleague:join:<league_id>:<user_id>. The backend fetches the transaction with getTransaction, requires confirmation, checks there is no transaction error, validates the memo prefix and the expected signer, then stores the signature and links to the Solana explorer. A receipt is never shown as confirmed before RPC confirms it. Virtual portfolio balances are kept separate from Devnet SOL and nothing is deposited, transferred or withdrawn.
```

### Feedback on building with CoinGecko API (optional)

```text
The long-tail coverage is excellent and the category metadata made league eligibility easy to design. Two requests: clearer guidance on attribution placement for consumer apps, and a stable way to request historical prices for past dates inside the free/analyst plans. I worked around the second by anchoring demo history to the 7-day hourly sparkline and labelling it as captured data.
```

---

## Demo video storyboard (2:45)

Record at 1440p or 1080p, 30 fps, with a clean browser profile (no extensions, no bookmarks bar). Use the dark theme. Keep the cursor deliberate and cut dead time.

| Time | Screen | Action / narration |
| --- | --- | --- |
| 0:00–0:12 | Landing | “CoinLeague is fantasy football for crypto. Equal virtual budgets, real CoinGecko prices, private leagues and one live leaderboard.” |
| 0:12–0:30 | Landing ledger + ticker | Point at the featured league, real prices and the “Data by CoinGecko API” label. “No wallet is needed to try it.” |
| 0:30–0:55 | `/demo` → Explore demo | Enter demo mode. Open **The Longtail Open**. “Eight players, a frozen eligible universe and live percentage-return ranking.” |
| 0:55–1:20 | League standings | Scroll the standings. “Ranking is server-side: cash plus positions at the latest CoinGecko price, measured against the same starting capital.” |
| 1:20–1:45 | Trading desk | Buy one asset, then open a fully collateralized short on another. Show cash, positions, liquidation price, P&L and the order ticket. “Market orders fill at the live CoinGecko price. This is virtual USDC — no real money, no custody.” |
| 1:45–2:05 | Genesis Meme Cup | Open the completed cup. “Settled with one locked price map from CoinGecko’s historical data. Prizes are simulated and labelled.” |
| 2:05–2:25 | Wallet & receipts | Show the Solana Devnet card and the receipt flow. “Phantom sign-in, then a native Memo transaction verified through RPC before it is stored.” |
| 2:25–2:45 | Close on landing or rules | “CoinGecko powers the market; Solana proves participation. Built for Long Tail, December 2026.” |

If a live Devnet receipt is available, show the explorer link for five seconds at 2:15. Do not stage or fake a signature.

---

## Pre-submission checklist

- [ ] Repository is **public** and the default branch contains this README.
- [ ] `README.md` opens with the submission block, pitch, track and screenshots.
- [ ] `README.md` has the exact sections **How CoinGecko API is used** and **How Solana is used**.
- [ ] `README.md` includes **2–4 screenshots** from the real app (currently four in `docs/screenshots/`).
- [ ] `.env.example` is committed and contains **no real secrets**.
- [ ] No `VITE_` variable holds a private key. CoinGecko key exists only in the server environment.
- [ ] `COINGECKO_API_KEY` is set on the host (optional locally, recommended for judging traffic).
- [ ] `SECRET_KEY` and `ADMIN_TOKEN` are changed from the local defaults on the host.
- [ ] Demo data is seeded and the **Explore demo** button works without a wallet.
- [ ] The private invite code `DEMO26` works.
- [ ] The live URL (if deployed) loads over HTTPS and `/api/health?deep=1` is healthy.
- [ ] Demo video is **under 3:00**, public/unlisted with link access, and shows the real product.
- [ ] Submission form has the repository, video, pitch, CoinGecko answer, Solana answer and every team X handle.
- [ ] The project is entered in **one** track: Consumer Apps.

## Verify locally before submitting

```bash
# Backend tests
cd backend
..\.venv\Scripts\python.exe -m pytest tests -q     # Windows
python -m pytest tests -q                          # macOS/Linux

# Production build
cd ../frontend
npm run build

# Serve the built app
cd ../backend
..\.venv\Scripts\python.exe -m flask --app wsgi run --port 5000
```

Then open `http://127.0.0.1:5000`, choose **Explore demo**, and walk the five-step judge tour in the README.

## What is real and what is simulated

Keep this distinction visible in the video and in any judge Q&A:

- **Real:** CoinGecko prices, changes, market caps, categories and historical demo prices; Solana Devnet RPC, wallet signatures and confirmed memo transactions; server-side valuation, ranking and settlement.
- **Simulated:** portfolio cash, entry fees, prize pools and payouts; demo players and demo portfolios; Devnet SOL (test tokens with no value).

There is no real-money trading, custody, deposit, withdrawal, escrow or token sale anywhere in the product.
