# CoinLeague

> **Draft your portfolio. Challenge your friends. Rule the market.**

CoinLeague is a social crypto portfolio competition: equal virtual budgets, real CoinGecko market prices, private and public leagues, live leaderboards and two entry-fee modes. Demo leagues use simulated fees and prizes; paid leagues collect **Solana Devnet USDC** into an open-source Anchor escrow program and pay winners from the vault. You never buy, deposit or transfer real cryptocurrency — Devnet tokens have no real value.

- **Live application:** [https://coinleague.onrender.com](https://coinleague.onrender.com) — Render free instance, so the first request after 15 minutes of inactivity can take about a minute.
- **Repository:** [https://github.com/ndiuel/coinleague](https://github.com/ndiuel/coinleague) — full source, tests, seed data, screenshots and submission pack.
- **Demo invite code:** `DEMO26`
- **Local demo admin token:** `coinleague-admin` (change before deploying)

---

## Long Tail hackathon submission

**Project:** CoinLeague · **Track:** Consumer Apps · **Built:** 1–15 December 2026

**One-line pitch:** Social crypto portfolio leagues — draft a long-tail CoinGecko portfolio with friends, trade it with virtual cash and settle on one verified leaderboard.

| Submission requirement | Where it is covered |
| --- | --- |
| Working product, not a mockup | Full app with auth, leagues, a long/short trading desk, settlement and an admin console; 37 backend tests and 5 Anchor program tests pass, production frontend build passes. |
| CoinGecko API is core | [How CoinGecko API is used](#5-how-coingecko-api-is-used) — universe, prices, categories, charts, valuation, settlement and demo history. |
| Solana is used | [How Solana is used](#6-how-solana-is-used) — Anchor escrow program (`G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF`) on Solana Devnet with real SPL Devnet USDC entry fees, 5% platform fee, prize claims and refunds, plus Phantom wallet auth. |
| Setup and `env.example` | [Local setup](#3-local-setup) and [`.env.example`](.env.example). |
| 2–4 screenshots | [Screenshots](#screenshots). |
| Demo video, 3 minutes max | 2:45 shot list in [`docs/SUBMISSION.md`](docs/SUBMISSION.md); the published link is attached to the submission. |
| Public GitHub repository | [github.com/ndiuel/coinleague](https://github.com/ndiuel/coinleague). |
| Live application | [coinleague.onrender.com](https://coinleague.onrender.com) — Docker on Render with Postgres and a server-side CoinGecko Pro key. |

CoinLeague was built for Long Tail during the 1–15 December 2026 build window; the first commit is 7 December 2026. It is not an older product with a feature bolted on for the hackathon.

### 60-second judge tour

1. Open the app and choose **Explore demo** — no wallet or installation required.
2. Open **The Longtail Open** to see a live, eight-player leaderboard on real CoinGecko prices.
3. Open the **trading desk**, buy a long or open a collateralized short, and watch cash, positions and P&L update.
4. Open **Genesis Meme Cup** to see a completed competition settled with locked historical prices and a simulated prize table.
5. Join a private league with **`DEMO26`**, open **Create league** to see the Devnet USDC escrow option, or open **Rules** for the on-chain flow and trust model.

The playable demo world uses simulated credits; paid user-created leagues on the live deployment use Devnet USDC escrow (see [Devnet escrow](docs/ESCROW.md)).

### Screenshots

| | |
| --- | --- |
| ![CoinLeague landing page: dark editorial hero with a live league ledger](docs/screenshots/01-landing.png) | ![Live league standings ranked by percentage return](docs/screenshots/02-league-standings.png) |
| ![Trading desk with two longs, two collateralized shorts and a short order ticket](docs/screenshots/03-trading-desk.png) | ![Settled Genesis Meme Cup with locked historical prices and simulated prizes](docs/screenshots/04-genesis-cup.png) |
| ![Live production Create League page in Devnet USDC escrow mode with 5.0% platform fee](docs/screenshots/05-devnet-create-league.png) | ![Verified live paid Devnet league cancelled and refunded on-chain](docs/screenshots/06-devnet-paid-league-verified.png) |
| ![Rules page describing the Solana Devnet Anchor escrow flow and trust model](docs/screenshots/07-solana-escrow-rules.png) | ![CoinLeague mobile landing page](docs/screenshots/08-mobile-landing.png) |

---

## 1. Product overview

CoinLeague turns portfolio construction into a social competition:

1. Join or create a league with a fixed virtual budget (default **$10,000 virtual USDC**).
2. Draft a portfolio from an eligible universe. Leagues can restrict the universe by CoinGecko category, blockchain ecosystem, market cap, 24h volume, stablecoin exclusion and explicit exclusions.
3. Compete for the highest percentage return over 24 hours, 3, 7, 14 or 30 days.
4. Follow a live leaderboard backed by real market prices.
5. Settle at a fixed end time with locked prices, deterministic ranking and a simulated prize table.

The app has a full demo mode, a pre-populated demo world, a protected admin console, real Solana Devnet escrow and receipt verification, light/dark themes and a mobile-first layout with Phantom support on desktop and mobile (in-app browser).

### What is real vs simulated

| Real | Simulated / demo |
| --- | --- |
| CoinGecko prices, volumes, market caps and 7-day sparklines | Virtual portfolio balances |
| Historical demo start/end prices from CoinGecko's official 7-day sparkline | Seeded demo leagues, demo players and demo portfolios |
| Solana Devnet Anchor escrow with Devnet USDC transfers (paid leagues) | Demo entry fees and prize pools shown as demo credits |
| Solana Devnet memo receipts (optional participation proofs) | Devnet SOL/USDC value (test tokens have no real value) |
| Server-side valuation, settlement and ranking | |
| Backend-enforced eligibility and transfer rules | |

The UI labels demo players, demo leagues, cached prices, simulated fees and Devnet USDC pools throughout. No transaction is shown as confirmed until Solana RPC confirms it. No market price or transaction signature is invented.

Devnet escrow trust model: portfolios and rankings are computed off-chain by the backend from CoinGecko prices; the settlement authority submits the ordered winners. The Anchor program enforces custody, exact fees, one payment per wallet, exact integer payout splits, authority-only settlement, single claims and single refunds. The authority cannot redirect funds to itself or alter the snapshotted split. Full details: [`docs/ESCROW.md`](docs/ESCROW.md).

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────────────┐
│ Browser                                                      │
│ React 18 + TypeScript + Vite + Tailwind + Recharts           │
│ React Query · React Router · Phantom Wallet Adapter          │
└───────────────────────────┬──────────────────────────────────┘
                            │ /api (same origin in production)
┌───────────────────────────▼──────────────────────────────────┐
│ Flask modular monolith                                       │
│ auth · market · leagues · portfolios · leaderboards          │
│ dashboard · demo · admin · health · Solana receipts          │
│                                                              │
│ services: CoinGecko client · market universe · eligibility   │
│ valuation · settlement · demo seed · Solana verification     │
└──────────────┬───────────────────────────────┬───────────────┘
               │                               │
      ┌────────▼────────┐              ┌───────▼────────┐
      │ PostgreSQL      │              │ CoinGecko API  │
      │ (SQLite local)  │              │ + DB cache     │
      └─────────────────┘              └────────────────┘
               │
      ┌────────▼─────────┐
      │ Solana Devnet    │
      │ RPC + explorer   │
      └──────────────────┘
```

**Stack:** Flask 3, SQLAlchemy 2, Flask-Migrate/Alembic, PostgreSQL (SQLite fallback), React 18, TypeScript, Vite, Tailwind CSS, shadcn-style primitives, Lucide, Recharts, React Router, React Query, Solana Web3.js and the wallet adapter, Phantom, CoinGecko, Docker, Render blueprint.

No microservices. No client-side CoinGecko calls. No API keys in the frontend.

### Repository layout

```
backend/
  app/
    api/             auth, market, leagues, portfolios, leaderboards,
                     dashboard, demo, admin, solana, health
    services/        coingecko, market, eligibility, valuation,
                     seed_demo, solana
    models.py        SQLAlchemy models
    serializers.py   API serializers
    config.py        environment configuration
  migrations/        Alembic migration history
  seed_data/         timestamped real CoinGecko snapshot
  scripts/           capture_market_seed.py
  tests/             pytest suite (31 tests)
  wsgi.py
frontend/
  src/
    components/      design system, league cards, leaderboards, charts
    lib/             API client, session, wallet signing, theme, toasts
    pages/           landing, leagues, league detail, create wizard,
                     trading desk, dashboard, demo, wallet, admin, rules
  scripts/           Solana memo smoke script
  Dockerfile is at repository root
docs/
  SUBMISSION.md      form answers, demo-video shot list, checklist
  screenshots/       README screenshots (real app, no mockups)
docker-compose.yml
render.yaml
.env.example
REPORT.md
```

---

## 3. Local setup

### Prerequisites

- Python 3.12+
- Node.js 20+ (Node 22 tested)
- Optional: PostgreSQL 16 (SQLite works out of the box)
- Optional: Docker (for the container path)
- Optional: Phantom wallet on Solana Devnet

### Backend

```bash
cd backend
python -m venv ../.venv
# Windows:
..\.venv\Scripts\activate
# macOS/Linux:
# source ../.venv/bin/activate

pip install -r requirements.txt
cp ../.env.example ../.env       # edit if you want a CoinGecko key
flask --app wsgi db upgrade      # apply migrations
flask --app wsgi seed-demo       # optional: rebuild demo competitions
flask --app wsgi run --port 5000
```

The app auto-creates tables locally (`AUTO_CREATE_DB=true`) and auto-seeds the demo on a fresh database. The API is at `http://127.0.0.1:5000/api/health`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite runs on `http://localhost:5173` and proxies `/api` to `http://127.0.0.1:5000`. If the port is taken, use the port Vite prints.

### Production-style local run

```bash
cd frontend && npm run build
cd ../backend
flask --app wsgi run --port 5000
```

Flask serves `frontend/dist` with SPA fallback. The built app is available at `http://127.0.0.1:5000`.

### Demo commands

```bash
cd backend
flask --app wsgi seed-demo          # create demo leagues if missing
flask --app wsgi demo-reset         # delete and rebuild all demo leagues
flask --app wsgi market-refresh     # refresh CoinGecko universe/prices
flask --app wsgi league-tick        # start due leagues, settle finished ones, persist ranks
```

The seed is deterministic apart from live prices: eight fictional players, five leagues, an open private league (`DEMO26`), a completed meme cup settled with real historical prices, and a live microcap league.

---

## 4. Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `SECRET_KEY` | production | Flask session signing key. Generate a long random value. |
| `DATABASE_URL` | production | PostgreSQL URL. Defaults to SQLite at `backend/instance/coinleague.db`. |
| `CORS_ORIGINS` | if separate frontend | Comma-separated origins. Same-origin production needs none. |
| `ADMIN_TOKEN` | production | Admin console token. Default `coinleague-admin` is for local demos only. |
| `SESSION_COOKIE_SECURE` | production | Set `true` on HTTPS. |
| `AUTO_CREATE_DB` | optional | `true` locally; `false` when running migrations in production. |
| `AUTO_SEED_DEMO` | optional | Seeds demo competitions on an empty database. |
| `COINGECKO_API_KEY` | optional | Demo or Pro key. Server-side only. |
| `COINGECKO_PLAN` | optional | `demo` (default) or `pro`. |
| `COINGECKO_MIN_INTERVAL_SECONDS` | optional | Client-side throttle between CoinGecko calls. |
| `PRICE_STALE_AFTER_MINUTES` | optional | Prices older than this are labelled cached and block price-locking updates. |
| `PRICE_REFRESH_SECONDS` | optional | How often a used price is refreshed from CoinGecko. Default 60. |
| `SOLANA_RPC_URL` | optional | Devnet RPC. Default `https://api.devnet.solana.com`. |
| `SOLANA_NETWORK` | optional | Explorer cluster label, default `devnet`. |
| `ENTRY_FEE_MODE` | optional | `simulated` (default) or `devnet` to enable Devnet USDC escrow for paid user-created leagues. |
| `SOLANA_ESCROW_PROGRAM_ID` | devnet mode | Deployed escrow program: `G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF`. |
| `SOLANA_USDC_MINT` | optional | Must be canonical Devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`; other mints are rejected. |
| `PLATFORM_FEE_BPS` | optional | Platform fee in basis points, default `500` (5%), snapshotted per league at creation. |
| `SOLANA_TREASURY_WALLET` | devnet mode | Treasury wallet that receives the platform fee token account. |
| `SOLANA_SETTLEMENT_AUTHORITY_SECRET` | devnet mode | Backend settlement authority keypair (base58 or JSON byte array). Server-side secret. |
| `SENTRY_DSN` | optional | Enables Sentry if the SDK is installed. |
| `PUBLIC_APP_URL` | optional | Public origin for docs/copy. The UI uses the browser origin for invite links. |
| `VITE_API_URL` | optional | Leave empty for same-origin deployments. |
| `VITE_SOLANA_RPC` | optional | Frontend RPC override. |

Never prefix a secret with `VITE_`; Vite exposes those values to the browser.

---

## 5. How CoinGecko API is used

CoinGecko is not decoration: it is the market, the scoring input and the settlement source. Every price, change, sparkline, category and historical demo result comes from the API; the application never invents or hard-codes a price. All CoinGecko traffic is server-side in `backend/app/services/coingecko.py`.

- **Endpoints used:** `/ping`, `/coins/markets`, `/simple/price`, `/coins/{id}`, `/coins/{id}/market_chart`, `/search/trending`, `/coins/categories`, `/coins/categories/list`, `/global`.
- **Universe:** a local SQL table stores 1,690+ assets from the captured snapshot, including long-tail category members and Solana/microcap names. Category membership is metadata captured from CoinGecko; prices refresh live.
- **Caching:** responses are cached in `market_cache` with TTLs. The browser never calls CoinGecko.
- **Throttling and retries:** a process lock enforces a minimum interval; 429/5xx responses back off; 401/403 endpoints are treated as plan-limited and fail gracefully.
- **Stale data:** if the live API fails, cached data is returned with an explicit `stale: true` source. The UI shows “Cached prices” and portfolio changes that would lock in prices are paused.
- **Price snapshots:** valuations use stored market prices and recorded timestamps. Settlement persists one price map for the whole league, so all participants settle on the same data.
- **Live tail:** the trading desk and token chart poll short-lived endpoints every 30 seconds. The chart has 24H/7D views, a live price marker and an auto-refresh indicator. This is polling, not a websocket feed.
- **Missing prices:** a missing settlement price falls back deterministically to the latest stored snapshot before the end time, then to the start price, and the source is recorded.
- **Demo history:** `seed_data/market_seed.json` is a timestamped capture of real CoinGecko data. The 7-day hourly sparkline provides demo start/end prices; it is never presented as live.

The endpoint `/api/market/status` exposes asset count, last refresh and stale state. `/api/admin/market/refresh` refreshes the universe (one market request by default).

---

## 6. How Solana is used

Solana Devnet powers wallet authentication and the entry-fee escrow. Devnet USDC and SOL are test assets with no real monetary value.

### 6.1 Anchor escrow program (paid leagues)

- **Program:** `coinleague_escrow`, Anchor 0.31.1, program ID `G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF`, deployed on Solana Devnet.
- **Mint:** canonical Solana Devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 decimals). The program hardcodes this mint for production builds; the backend rejects any other configured mint.
- **Accounts:** `league` PDA (`["league", league_id]`), program-owned `vault` PDA (`["vault", league]`) and one `payment` PDA per participant wallet (`["payment", league, participant]`).
- **Instructions:** `initialize_league` (snapshots entry fee, treasury, platform fee bps and prize split), `pay_entry` (exact entry deposit + one payment per wallet), `close_entries`, `settle_league` (authority recomputes fee and allocations, pays the treasury, records winners), `claim_prize` (one claim per winner), `cancel_league`, `refund_entry` (one refund per paid wallet after cancellation).
- **Fees and payouts:** default platform fee 500 bps (5%), deducted once at settlement; splits are winner-takes-all 100%, top two 70/30, or top three 60/25/15, normalised over actual winners. All amounts are integer base units using largest-remainder allocation so the sum is exact.
- **Creator is not auto-enrolled:** creating a league makes you commissioner only. The creator joins and pays the same entry fee through `pay_entry` like every other player.
- **Verification:** the backend builds/signs authority transactions and verifies client transactions with `getTransaction` (`jsonParsed`): exact instruction, accounts, signer, canonical mint, token balance deltas, freshness and single-use signature. It never records a payment, claim or refund before RPC confirmation.
- **Frontend:** Phantom on desktop (extension) and mobile (Phantom in-app browser, with an "Open in Phantom" deep link when no provider is detected) signs `pay_entry`, `claim_prize` and `refund_entry`; the backend verifies the confirmed transaction.
- **Trust model:** rankings and winner ordering remain off-chain (CoinGecko prices + backend scoring). The settlement authority submits winners; the program enforces custody, exact fees, single payment/settlement/claim/refund and conservation of funds, but does not independently verify the leaderboard.
- **Source and tests:** [`anchor/`](anchor/), [`docs/ESCROW.md`](docs/ESCROW.md), [`backend/app/services/escrow.py`](backend/app/services/escrow.py), [`frontend/src/lib/escrow.ts`](frontend/src/lib/escrow.ts).

The default configuration stays `ENTRY_FEE_MODE=simulated` for local/demo runs; seeded demo leagues and free leagues remain simulated. Setting `ENTRY_FEE_MODE=devnet` enables Devnet USDC escrow for paid, user-created leagues.

### 6.2 Wallet authentication and optional memo receipts

- **Wallet sign-in:** Phantom signs a one-time UTF-8 nonce message. The backend verifies the Ed25519 signature with PyNaCl, stores the wallet and marks the nonce used (replay-safe).
- **Phantom formatting:** the frontend calls the injected Phantom provider directly with `display: "utf8"` for message signing.
- **Memo receipts (simulated/free leagues):** optional participation (`coinleague:join:<league_id>:<user_id>`) and league registration (`coinleague:create:<league_id>`) memos. Simulated prizes are never claimable on-chain (the API returns `simulated_prizes`).
- **Verification and explorer:** receipts are verified with `getTransaction` (`jsonParsed`) and linked to `explorer.solana.com` on Devnet. Virtual portfolio balances are separate from wallet balances.

---

## 7. Data model and business rules

Main tables: `User`, `Wallet`, `AuthNonce`, `League`, `LeagueRules`, `LeagueParticipant`, `Portfolio`, `PortfolioAsset`, `AssetSnapshot`, `MarketAsset`, `MarketPriceSnapshot`, `MarketCache`, `PortfolioTransaction`, `LeagueInvitation`, `PrizeDistribution`, `BlockchainTransaction`, `Activity`, `AuditLog`.

- **Trading:** users hold virtual cash and positions. Market buys debit cash; market sells credit cash and realise P&L. Orders fill at the latest CoinGecko price and post a transaction record. Before kick-off the desk builds a draft; at kick-off the draft is normalised to the starting capital at official start prices, with cash preserved as a weight.
- **Shorts:** a fully collateralized 1x short. The collateral leaves cash, the position earns `(entry − price) × quantity`, the value is floored at zero, and the position liquidates at 2× entry. Maximum loss is the collateral, so there is no debt and no negative balance. One side per asset: close the long before shorting, and cover the short before buying.
- **Equal fill prices:** at kick-off the backend freezes the eligible asset list, captures start prices and computes quantities from the fixed starting capital for every participant.
- **Eligibility:** the backend filters by category, ecosystem/network, min/max market cap, min volume, stablecoin exclusion and excluded IDs. The eligible list is frozen at kick-off; held assets are grandfathered if metadata shifts.
- **Transfers:** default five free transfers per rolling seven days, configurable penalty per extra transfer, and a configurable final lock (default 24h). Penalties reduce ranked return, not portfolio value.
- **Valuation:** `value = cash + Σ(quantity × latest price)`; return is measured against the original starting capital even after a rebalance.
- **Ranking:** adjusted return descending, then earlier portfolio submission, then handle. Ranking is server-side and clients cannot submit scores.
- **Settlement:** a single stored price map, final values, deterministic ranks and a prize table. Idempotent: settling twice does not duplicate prizes.
- **Prize splits:** winner-takes-all, 70/30, or 60/25/15; when fewer players exist than payout slots, awarded shares are normalised to 100%.
- **Entry fees and prizes:** demo/free leagues use simulated credits. Paid leagues in Devnet mode use Devnet USDC in the Anchor escrow: a 5% platform fee is transferred to the treasury at settlement and net prizes are claimed from the vault by winners. League creators are not auto-enrolled; they must join and pay like every other player. Devnet tokens have no real monetary value.

---

## 8. Demo mode

Open the app and choose **Explore demo**. No wallet is needed.

- 5 seeded leagues: two live, two open (including a private invite table), one completed.
- 8 fictional demo players with portfolios built from real historical prices.
- Live leaderboard with real current prices.
- Completed Genesis Meme Cup with real historical start/end prices and a simulated prize table.
- Private invite code **`DEMO26`** — use `/join/DEMO26`.
- Demo users and demo leagues are flagged in the API and UI.
- A demo user can join leagues, create a league, draft a portfolio, start a competition and view settlement.
- **Solo multiplayer testing:** a league creator can add up to eight clearly-labelled demo rivals from the league page. Each rival gets a simulated portfolio, so one person can test a populated leaderboard, start the league and watch settlement without opening multiple browser profiles.
- Admins can reset the demo world from `/admin` or `flask --app wsgi demo-reset`.
- A standalone **vanilla HTML/JS illustration** of one trader moving up the leaderboard lives at `frontend/public/trading-illustration.html` and is served at `/trading-illustration.html`. Open it directly to show the trading → ranking mechanic without the rest of the app.

The demo snapshot was captured from CoinGecko at **2026-12-07T03:29:24Z**. It is labeled as cached data rather than live when stale.

---

## 9. API overview

Base path: `/api`

- **Auth:** `GET /auth/session`, `POST /auth/demo`, `POST /auth/wallet/nonce`, `POST /auth/wallet/verify`, `POST /auth/logout`, `PATCH /auth/profile`
- **Market:** `GET /market/assets`, `GET /market/assets/:id`, `GET /market/chart/:id`, `GET /market/categories`, `GET /market/overview`, `GET /market/status`, `POST /market/eligibility/preview`
- **Leagues:** list/create/detail/update/cancel, `POST /leagues/:id/join`, `POST /leagues/:id/start`, `GET /leagues/:id/leaderboard`, `/eligible`, `/participants`, `/activity`, `/invite`, `/prizes`, `POST /leagues/:id/settle`, `POST /leagues/:id/onchain`
- **Invitations:** `GET /invitations/:code`
- **Portfolios & trading:** `GET/PUT /leagues/:id/portfolio`, `POST /leagues/:id/trade`, `GET /leagues/:id/transactions`, `GET /leagues/:id/participants/:pid/portfolio`
- **Leaderboards:** `GET /leaderboard/global?period=all|week`, `GET /dashboard`, `GET /stats`, `GET /feed`
- **Solana:** `GET /solana/status`, `GET /solana/transactions`, `GET /solana/balance/:address`, `POST /solana/verify`, `POST /leagues/:id/prize-claim`
- **Demo:** `GET /demo/status`, `POST /demo/reset`, `GET /demo/invite`
- **Admin:** `POST /admin/login`, `/admin/overview`, `/admin/leagues`, `/admin/leagues/:id/start|settle`, `/admin/market/refresh`, `/admin/sync`, `/admin/audit`, `/admin/transactions`
- **Health:** `GET /health`, `GET /health?deep=1`, `GET /version`

Errors use `{ "error": { "code", "message", "details", "request_id" } }`. Write endpoints are rate-limited. Admin routes require an admin session. All league and portfolio mutations require authentication and enforce ownership/participation.

---

## 10. Testing

Backend tests use pytest, an in-memory SQLite database and deterministic mock prices. They do not call CoinGecko or Solana.

```bash
cd backend
python -m pytest -q
```

**Result:** `37 passed`.

Coverage includes the original suite (demo login/session, league creation and validation, eligibility, private invitations and expiry, capacity and duplicate entries, portfolio validation, valuation/ranking, long/short trading and liquidation, transfers and penalties, settlement/idempotency, tie-breaking, admin auth, global leaderboard, wallet signature verification, RPC failure handling) plus escrow coverage in `backend/tests/test_escrow.py`:

- platform fee and largest-remainder integer payout splits conserve every base unit;
- creator is **not** auto-enrolled and must pay to join (plus duplicate join, wrong wallet, demo-account and second-participant checks);
- Devnet settlement calls on-chain settle once, applies the 5% fee and splits, is idempotent, allows a single winner claim, and rejects non-winners;
- cancellation enables one refund per paid wallet, duplicate refunds are idempotent, cancelled leagues cannot settle, and simulated prize claims are rejected (`simulated_prizes`);
- transaction verifier rejects wrong signer, wrong mint, wrong amount, wrong league account and replayed signatures.

Anchor program tests (local validator, test-only mint via `testing` feature):

```bash
cd anchor
npm install
anchor build --no-idl -- --features testing
anchor test --skip-build --provider.cluster localnet
```

**Result:** `5 passing` — covers exact entry deposits, duplicate-deposit and wrong-mint rejection, 5% platform fee with top-three payouts, top-two and winner-takes-all rounding conservation, one claim per winner, duplicate-settlement rejection, cancellation/refunds and post-cancel guards. See [`docs/ESCROW.md`](docs/ESCROW.md).

Frontend checks:

```bash
cd frontend
npm run build       # TypeScript + production build (passes)
npm run typecheck
```

CI runs both jobs on every push: [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

Solana connectivity and Devnet config:

```bash
curl http://127.0.0.1:5000/api/solana/status
curl http://127.0.0.1:5000/api/solana/config
```

The escrow program is deployed on Solana Devnet and the live deployment runs with `ENTRY_FEE_MODE=devnet`; seeded demo leagues remain simulated. Real Devnet transactions require a Phantom wallet funded with Devnet SOL (fees) and Devnet USDC (entry fee). Devnet token faucets are external services; users can get Devnet SOL from `faucet.solana.com` and Devnet USDC from `faucet.circle.com`.

### Live Devnet verification (production)

On 15 December 2026 the production deployment at `https://coinleague.onrender.com` (Render commit `b348228`, `/api/solana/config` → `mode: "devnet"`) was verified end-to-end with a real funded Devnet wallet (`CGgKR5sC8F5xtuA9Nd6ZPrGv6qwt4ecj9tezAdeLXjsD`, 20 Devnet USDC from Circle's faucet):

1. Phantom-style wallet auth (`/api/auth/wallet/nonce` + Ed25519 `/verify`) succeeded.
2. Created paid league **Live Devnet E2E 1797366057**; backend submitted `initialize_league` on Devnet — tx [`3DwiyhSN6rDweCNSFQQ9jzuf2cSqQc74nBaq9FuZvp3tKWTCVFcQCnLAp3meCmBP7mELqayU1iPZ3TP57mxfW9xh`](https://explorer.solana.com/tx/3DwiyhSN6rDweCNSFQQ9jzuf2cSqQc74nBaq9FuZvp3tKWTCVFcQCnLAp3meCmBP7mELqayU1iPZ3TP57mxfW9xh?cluster=devnet). Response: `entry_fee_mode: "devnet"`, creator `is_member: false`, `participant_count: 0`.
3. Joining without payment was rejected with `422 payment_required`.
4. Participant signed and submitted `pay_entry` for exactly 5.00 Devnet USDC — tx [`XypLaaqETQFti2x9YaZZqRZfxYnzSEXp9PSxsxLUvtrqhLhRfGfBb8McMBEdbAcZju6Z9yKW2sSrnhMetesLfrS`](https://explorer.solana.com/tx/XypLaaqETQFti2x9YaZZqRZfxYnzSEXp9PSxsxLUvtrqhLhRfGfBb8McMBEdbAcZju6Z9yKW2sSrnhMetesLfrS?cluster=devnet). On-chain vault balance became `5,000,000` base units (5.00 USDC), wallet balance `15,000,000`; the backend verified the transaction and registered the participant with `payment_status: "confirmed"`.
5. Cancelling the league submitted `cancel_league` — tx [`5JaSJXqXCsZLEdkH2gJPrbur3akbncpWhjizYkuKmAoBfmwH6n3ueWeEh4NEAsi456NdRhud5UCVnns4PcvECgmq`](https://explorer.solana.com/tx/5JaSJXqXCsZLEdkH2gJPrbur3akbncpWhjizYkuKmAoBfmwH6n3ueWeEh4NEAsi456NdRhud5UCVnns4PcvECgmq?cluster=devnet).
6. Participant signed `refund_entry` — tx [`xkWJ9f4bNUi5skMfD1wxxXUJfkeY4L9Lnico3WuzzvVtDUkWxywy3F6tnXvSbXEJDKPcJJVftEzkK1Mv8nKzwTb`](https://explorer.solana.com/tx/xkWJ9f4bNUi5skMfD1wxxXUJfkeY4L9Lnico3WuzzvVtDUkWxywy3F6tnXvSbXEJDKPcJJVftEzkK1Mv8nKzwTb?cluster=devnet). On-chain vault balance returned to `0`, wallet restored to `20,000,000` base units (20.00 USDC), backend `payment_status: "refunded"`.
7. The live league page shows `Cancelled · On Solana`, a `$4.75` net Devnet USDC pool (5% fee on $5) and the participant. See `docs/screenshots/06-devnet-paid-league-verified.png`.

Settlement/prize-claim paths are covered by the 5 Anchor local-validator tests and the backend Devnet tests; the live E2E verifies deploy → initialize → pay_entry → join → cancel → refund_entry on the production stack. Devnet tokens have no real monetary value.

---

## 11. Deployment

### Docker

```bash
docker compose up --build
# app: http://localhost:8000
```

The image builds the frontend, installs Python dependencies, runs `flask db upgrade`, and starts Gunicorn with 2 workers. PostgreSQL is a separate Compose service with a persistent volume. `AUTO_CREATE_DB=false`; migrations are the deployment mechanism.

### Render

`render.yaml` defines a free web service and PostgreSQL database:

1. Push the repository to GitHub.
2. Create a new Blueprint on Render and point it at the repository.
3. Provide `COINGECKO_API_KEY` if you have one (optional).
4. Change the hard-coded `coinleague.onrender.com` origin in `render.yaml` if your service name differs.
5. Set `ADMIN_TOKEN` to the generated value; it is generated automatically by the blueprint.

The service health check is `/api/health`. The first boot runs migrations and seeds the demo. Free instances sleep, so the first request after inactivity may be slow.

### Railway / Fly.io / any container host

Use the root `Dockerfile`. Required environment: `DATABASE_URL`, `SECRET_KEY`, `ADMIN_TOKEN`, `SESSION_COOKIE_SECURE=true`, `AUTO_CREATE_DB=false`, `AUTO_SEED_DEMO=true`. Expose the port from `PORT` (default 8000). Run migrations once per deploy; the container command does it automatically.

### Production checklist

- [ ] Replace `SECRET_KEY` and `ADMIN_TOKEN`.
- [ ] Use PostgreSQL, not SQLite.
- [ ] Set `SESSION_COOKIE_SECURE=true` and serve over HTTPS.
- [ ] Restrict `CORS_ORIGINS` to the real origin.
- [ ] Add a CoinGecko API key if you expect traffic; the public plan is rate-limited.
- [ ] Configure `SENTRY_DSN` for error monitoring.
- [ ] Keep `AUTO_SEED_DEMO=true` for a judge-friendly demo; set it false for a clean production world.
- [ ] Use a cron/scheduled job for `flask --app wsgi league-tick` if you want state transitions even without page traffic. The API also lazily starts/settles due leagues on read.

**Deployment status:** **live** at [https://coinleague.onrender.com](https://coinleague.onrender.com) on Render (Docker web service + Render Postgres, `oregon`). The service was created through the Render API by [`scripts/deploy_render.py`](scripts/deploy_render.py), uses a server-side CoinGecko Pro key, and seeded the five demo competitions. Render's free web instance spins down after 15 minutes without traffic, so the first request after idle can take about a minute; a GitHub Actions keep-alive workflow (`.github/workflows/keepalive.yml`) pings `/api/health` every five minutes to reduce idle spin-downs. The free Postgres instance expires 30 days after creation. Auto-deploy is enabled from the `master` branch of [ndiuel/coinleague](https://github.com/ndiuel/coinleague).

---

## 12. Admin console

- URL: `/admin`
- Local/demo token: `coinleague-admin`
- Features: platform counts, coin/market health, Solana RPC health, pending settlements, failed settlement audit entries, league start/settle actions, market refresh, job tick, audit trail, on-chain transaction inspection and demo reset.

Admins cannot silently change participant scores. Settlement is deterministic and audited; the admin endpoints trigger the same service functions used by the normal lifecycle.

---

## 13. Known limitations

1. **No real money, ever.** Portfolio balances are virtual; demo/free leagues use simulated credits and Devnet USDC leagues use Solana Devnet test tokens with no real monetary value. The trading desk is a virtual **market-order** interface: no limit/stop orders, no leverage and no real exchange execution. Shorts are fully collateralized at 1x, capped at the collateral and liquidated at 2× entry.
2. **Rankings are off-chain.** The Anchor escrow program enforces custody, exact entry fees, single payment per wallet, platform fee, exact allocations, single claims and refunds, but the settlement authority submits the ordered winners computed by the backend from CoinGecko data. This trust boundary is documented in [`docs/ESCROW.md`](docs/ESCROW.md).
3. **Devnet transactions require a funded Phantom wallet.** Entry fees need Devnet USDC (external faucet) and fees need Devnet SOL. The live app depends on the public Devnet RPC; if it rate-limits, transactions may need a retry. Live Phantom signing requires a browser with the extension or the Phantom mobile in-app browser. `ENTRY_FEE_MODE=simulated` remains the default for local/demo runs.
4. **CoinGecko public plan limits.** The universe/category metadata is a captured snapshot; live prices are refreshed server-side. If the public API is rate-limited, cached prices are shown and price-locking updates pause.
5. **Demo historical prices use CoinGecko's 7-day hourly sparkline.** They are real data anchored to the capture time, not a live feed for past dates.
6. **No email/password accounts.** Auth is demo mode or Solana wallet signature. This keeps the hackathon flow simple and avoids storing credentials.
7. **Admin auth is a single shared token**, not RBAC. Replace it for real production use.
8. **Rate limiting is in-process**, suitable for one web dyno. Use Redis/upstash or an edge limiter for multi-instance deployments.
9. **Notifications and scheduled settlement** are lazy/cron-driven, not a message queue.
10. **JS is code-split by route.** The initial bundle is ~320 KB minified (~100 KB gzip); Recharts and the Solana SDK load on demand when a chart or wallet action needs them. Fonts are self-hosted woff2 (no runtime Google Fonts request). The Render free instance (0.1 CPU, spins down after 15 min) is the main remaining latency source; a paid instance removes the cold start.
11. **The demo world can be reset by an admin**, which removes real users' participation in demo leagues. The UI warns about this.
12. **Docker was not executed here** because Docker is not installed in this environment. The Dockerfile and Compose file are provided and follow the verified local build/runtime path.

---

## 14. Security notes

- API keys live only on the server. No `VITE_` secret exists.
- Sessions are HTTP-only, SameSite cookies; set Secure in production.
- Wallet messages are one-time nonces with expiry; used nonces are rejected.
- Solana signatures are unique, confirmed and checked for explicit signer/memo.
- All writes validate inputs, ownership and league status server-side.
- Admin endpoints are protected by a token-backed session and write audit entries.
- SQLAlchemy parameterised queries; no raw user SQL.
- Rate limits on auth, joins, portfolio writes, Solana verification and admin actions.
- Structured JSON logs with request IDs; optional Sentry hook.
- CSP/HTTPS termination is expected at the reverse proxy; basic security headers are set in Flask.

---

## 15. Credits and data

- Market data: [CoinGecko](https://www.coingecko.com/) via the official API. Read their terms before commercial use.
- Blockchain: [Solana Devnet](https://solana.com/) and Phantom.
- Design: dark-first “night match” sports-editorial direction with a paper theme toggle. Flat surfaces, no decorative gradients, muted chartreuse accents sparingly, cobalt actions on paper and paper actions on dark, coral losses; Space Grotesk, DM Sans, Instrument Serif italic accents and IBM Plex Mono data labels.
- This is a hackathon demonstration, not a financial product, investment service or gambling product. Crypto assets are volatile; virtual returns are not advice.
