# CoinLeague

> **Draft your portfolio. Challenge your friends. Rule the market.**

CoinLeague is a social crypto portfolio competition: equal virtual budgets, real CoinGecko market prices, private and public leagues, live leaderboards and simulated prize pools. You never buy, deposit or transfer real cryptocurrency.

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
| Working product, not a mockup | Full app with auth, leagues, a long/short trading desk, settlement and an admin console; 31 backend tests and a production build pass. |
| CoinGecko API is core | [How CoinGecko API is used](#5-how-coingecko-api-is-used) — universe, prices, categories, charts, valuation, settlement and demo history. |
| Solana is used | [How Solana is used](#6-how-solana-is-used) — Phantom sign-in and confirmed Devnet memo receipts. |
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
5. Join a private league with **`DEMO26`**, or open **Wallet & receipts** to see the Solana Devnet flow.

### Screenshots

| | |
| --- | --- |
| ![CoinLeague landing page: dark editorial hero with a live league ledger](docs/screenshots/01-landing.png) | ![Live league standings ranked by percentage return](docs/screenshots/02-league-standings.png) |
| ![Trading desk with two longs, two collateralized shorts and a short order ticket](docs/screenshots/03-trading-desk.png) | ![Settled Genesis Meme Cup with locked historical prices and simulated prizes](docs/screenshots/04-genesis-cup.png) |

---

## 1. Product overview

CoinLeague turns portfolio construction into a social competition:

1. Join or create a league with a fixed virtual budget (default **$10,000 virtual USDC**).
2. Draft a portfolio from an eligible universe. Leagues can restrict the universe by CoinGecko category, blockchain ecosystem, market cap, 24h volume, stablecoin exclusion and explicit exclusions.
3. Compete for the highest percentage return over 24 hours, 3, 7, 14 or 30 days.
4. Follow a live leaderboard backed by real market prices.
5. Settle at a fixed end time with locked prices, deterministic ranking and a simulated prize table.

The app has a full demo mode, a pre-populated demo world, a protected admin console, real Solana Devnet receipt verification, light/dark themes and a mobile-first layout.

### What is real vs simulated

| Real | Simulated / demo |
| --- | --- |
| CoinGecko prices, volumes, market caps and 7-day sparklines | Entry fees and prize pools |
| Historical demo start/end prices from CoinGecko's official 7-day sparkline | All demo players and demo portfolios |
| Solana Devnet memo transactions and their confirmed signatures | Virtual portfolio balances |
| Server-side valuation, settlement and ranking | Prizes shown as demo credits |
| Backend-enforced eligibility and transfer rules | Devnet SOL balances (test tokens have no value) |

The UI labels demo players, demo leagues, cached prices, simulated fees and simulated prizes throughout. No transaction is shown as confirmed until Solana RPC confirms it. No market price is invented.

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

Solana Devnet is used for **verifiable proofs**, not for money. There are two distinct paths:

1. **Wallet authentication** — prove a user controls a Solana address.
2. **Memo receipts** — prove a league action happened on-chain, with a signature anyone can look up.

- **Wallet sign-in:** Phantom signs a one-time UTF-8 nonce message. The backend verifies the Ed25519 signature with PyNaCl, stores the wallet and marks the nonce used (replay-safe).
- **Phantom formatting:** the frontend calls the injected Phantom provider directly with `display: "utf8"` for message signing. The wallet-adapter path can otherwise produce Phantom's “signature request cannot be shown due to invalid formatting” error.
- **Participation receipt:** optional memo transaction `coinleague:join:<league_id>:<user_id>`.
- **League registration:** memo transaction `coinleague:create:<league_id>`, stored on the league.
- **Prize receipt:** winner memo `coinleague:prize:<league_id>:<rank>`.
- **Verification:** the backend calls `getTransaction` with `jsonParsed`, requires confirmation, no transaction error, a valid memo prefix and the expected signer. Signatures are unique in the database. A transaction is never shown before RPC confirms it.
- **Explorer links:** every stored receipt links to `explorer.solana.com` on Devnet.
- **Separation:** virtual portfolio balances are not wallet balances. Devnet SOL is displayed separately. No deposit, approval to move funds or real transfer exists.

A full Anchor program is intentionally not included. The deliverable prioritises working, verifiable Devnet receipts over shipping untested on-chain escrow. This is listed in [Known limitations](#13-known-limitations).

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
- **Entry fees and prizes:** simulated demo credits only. No real funds are collected or paid.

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

**Result:** `31 passed`.

Coverage includes: demo login/session, league creation and validation, empty eligibility, private invitations and expiry, capacity and duplicate entries, portfolio validation, asset eligibility, max assets, stale price blocking, missing prices, valuation and ranking, long/short valuation, short profit and loss, short liquidation, short settlement, one-side-per-asset enforcement, live transfers with penalties and final lock, settlement/idempotency, negative returns, tie-breaking, market filters, eligibility preview, admin auth, global leaderboard, dashboard aggregates, wallet signature verification, and Solana RPC failure handling.

Frontend checks:

```bash
cd frontend
npm run build       # TypeScript + production build
npm run typecheck
```

CI runs both jobs on every push: [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

Solana connectivity:

```bash
curl http://127.0.0.1:5000/api/solana/status
```

The live Devnet RPC returned `ok: true` during verification. A real memo transaction could not be submitted in this environment because the public Devnet faucet is closed and no funded Devnet wallet was provided. The signing/verification path is covered by unit tests, and the transaction-verification path is covered with a mocked RPC; the Phantom flow must be exercised with a funded wallet.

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

1. **No real money, ever.** Entry fees, prize pools and portfolio balances are simulated demo credits. This is intentional and labelled. The trading desk is a virtual **market-order** interface: no limit/stop orders, no leverage and no real exchange execution. Shorts are fully collateralized at 1x, capped at the collateral and liquidated at 2× entry.
2. **No Anchor escrow program.** The Solana deliverable is wallet sign-in plus verified Devnet memo receipts for league registration, participation and prize claims. Full on-chain escrow/prize distribution would require a deployed Anchor program and a funded treasury wallet; it is not claimed.
3. **Live Solana receipt submission requires a funded Devnet wallet.** The public Devnet faucet was closed during this build. Signature verification and RPC handling are tested; a live receipt needs test SOL from `https://faucet.solana.com`.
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
