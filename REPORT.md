# CoinLeague — Final Project Report

**Date:** 12 December 2026  
**Product:** CoinLeague — fantasy crypto leagues  
**Tagline:** Draft your portfolio. Challenge your friends. Rule the market.

---

## 1. Implementation status

CoinLeague is a functional full-stack application with a complete core user journey:

- Landing page, public league discovery, league detail, private invitation links.
- Demo mode and Solana wallet sign-in.
- League creation with visibility, duration, entry fee, capacity, virtual capital, max assets, prize split and long-tail eligibility filters.
- Trading desk with virtual cash, market buy/sell orders, fully collateralized 1x shorts, positions, average entry, realised/unrealised P&L, close/cover flows, liquidation at 2× entry, eligibility enforcement, charts, transfer budget and order history.
- Live leaderboards, global leaderboards, ranking movement, prize tables.
- Server-side start/freeze, valuation, transfer penalties, deterministic settlement and idempotent prizes.
- CoinGecko market discovery, trending, categories, gainers/losers, global stats, caching and graceful stale-data handling.
- Solana Devnet wallet verification, memo receipt verification, explorer links, and an admin transaction view.
- Admin console with health, league inspection/actions, market refresh, audit trail and demo reset.
- Demo world with five leagues, eight players, a completed historical cup and a private invitation code.
- Responsive dark-first “night match” design system with a paper toggle: flat surfaces, no decorative gradients, muted chartreuse accents, cobalt actions on paper and paper actions on dark, coral losses; Space Grotesk + DM Sans + Instrument Serif italic + IBM Plex Mono.

### Core journey verification

| Step | Status | Evidence |
| --- | --- | --- |
| Visit and understand the product | Working | Landing page, rules page, demo page |
| Explore leagues | Working | Public discovery with filters, pagination |
| Demo sign-in | Working | `POST /api/auth/demo`; exercised in browser |
| Wallet sign-in | Implemented | Nonce + Ed25519 verification; unit-tested signature roundtrip |
| Create league | Working | Wizard + API; automated tests |
| Share invitation | Working | Code, copy link, native share, QR code |
| Join league | Working | Public and private code flows; tests and browser |
| Build portfolio | Working | Browser and API tests |
| Start league | Working | Creator start endpoint and lazy lifecycle |
| Live valuation | Working | Real CoinGecko prices, tested ranking |
| Leaderboard | Working | Live and completed boards, movement |
| Settlement | Working | Automated tests, deterministic/idempotent |
| Prize table | Working | Simulated 60/25/15, 70/30, winner-takes-all |
| Admin | Working | Token session, overview, actions, audit |
| Solana receipts | Implemented | RPC verification, unique signatures; live transaction blocked by faucet |

---

## 2. Architecture

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Recharts, React Router, React Query, Lucide, Phantom wallet adapter, Solana Web3.js.
- **Backend:** Python 3.12, Flask 3, SQLAlchemy 2, Flask-Migrate/Alembic, modular monolith.
- **Database:** PostgreSQL in production; SQLite for local/dev/test. Migration included.
- **Market data:** CoinGecko only, server-side, database-cached, throttled, retried, stale-labelled.
- **Blockchain:** Solana Devnet memo receipts verified with `getTransaction`; wallet sign-in with Ed25519.
- **Infrastructure:** Multi-stage Dockerfile, Docker Compose with PostgreSQL, Render blueprint, environment configuration, health endpoint, structured logs, optional Sentry hook.

The backend enforces league eligibility and all portfolio/ranking rules. The frontend never calculates authoritative scores. Settlement prices are stored once and reused.

---

## 3. Working functionality

1. **Authentication:** demo accounts, wallet nonce/verify flow, session persistence, profile editing.
2. **Market:** 1,690+ asset local universe captured from CoinGecko; live prices; categories; gainers/losers; trending; global stats; charts; eligibility preview.
3. **Leagues:** creation, update, cancellation, public discovery, private invite links, capacity/minimum, auto-start, manual start, settlement, on-chain registration.
4. **Trading and portfolios:** virtual cash ledger, market buy/sell, fully collateralized 1x shorts with a 2× entry liquidation, close/cover position, weighted average entry, realised and unrealised P&L, max assets, minimum position checks, eligible-only assets, stale-price blocking, start-price normalisation, transfer rules, penalties and order history.
5. **Valuation:** per-asset quantity/price, profit/loss, percentage return, penalty, deterministic ranking, movement, biggest gainer/loser.
6. **Settlement:** locked price map, missing-price fallback, final ranks, prize distributions, idempotency, audit entries.
7. **Solana:** wallet signature verification, participation memo verification, league registration memo, prize claim memo, explorer links, unique receipt storage.
8. **Admin:** platform/market/chain health, league actions, failed settlement visibility, audit log, transaction inspection, demo reset.
9. **Demo:** pre-populated real-price world, fictional players, invitation code `DEMO26`, reset mechanism, and a creator-only "add demo rivals" action for solo multiplayer testing.
10. **Design:** editorial visual system, responsive mobile navigation, light/dark themes, loading/empty/error states.

---

## 4. Test results

### Backend

```text
31 passed
```

The suite covers auth, league creation/validation, invitations/expiry, capacity/duplicates, portfolio validation, trading buys/sells/close, collateralized shorts, short profit/loss, 2× liquidation, short settlement, one-side-per-asset enforcement, cash accounting, realised P&L, asset limits, eligibility, stale/missing prices, valuation, transfers, lock windows, settlement/idempotency, negative returns, tie-breaking, market filters, admin auth, global leaderboard, dashboard, wallet signature verification and Solana RPC failure handling.

### Frontend

```text
tsc -b && vite build
✓ 2344 modules transformed
✓ built in ~9s (route-split chunks)
```

No TypeScript errors. The production bundle is served by Flask and the SPA fallback works.

### External services

- CoinGecko: live API connected; real snapshot captured; price refresh verified.
- Solana Devnet: RPC health `ok`, version `4.5.0-rc.1`, latency ~1s.
- A real memo transaction could not be submitted because the public Devnet faucet is closed and no funded Devnet wallet was available. Signature cryptography and transaction-verification failure/success semantics are covered by tests; the wallet UI path needs a funded Phantom wallet for a live receipt.

### Browser checks

- Landing, leagues, league detail, demo, rules, wallet, dashboard, leaderboard and trading desk were loaded and inspected in dark mode (the default) and light mode.
- Demo login, joining an open league, buying NEAR with 25% of cash, verifying the position and cash update, and closing the position were exercised in the browser.
- Four real screenshots were captured for the submission in `docs/screenshots/`; they show live stands, a trading desk with two longs and two shorts, and a settled historical cup.
- A settled-league label bug was found in the screenshots: completed competitions now say “Settlement prices locked” instead of “Live market data”.
- Tiny floating-point drift could render “-$0.00” in the trading desk; currency formatting now normalises values below the displayed precision.
- React hooks order bug in the portfolio builder was found and fixed during browser QA.
- Mobile layout was inspected at narrow widths.

---

## 5. Known limitations

1. All money is simulated. There is no real deposit, real order execution, prize payout or custody. The trading desk uses virtual cash and live market prices. Orders are market-only: no limit/stop orders or leverage. Shorts are fully collateralized at 1x, capped at the collateral and liquidated at 2× entry.
2. No Anchor escrow program or on-chain prize distribution. Devnet memo receipts are the blockchain deliverable.
3. Live Solana receipt submission requires funded Devnet SOL; the public faucet was unavailable.
4. CoinGecko’s public plan is rate-limited; stale data is labelled and price-locking modifications pause.
5. Demo historical prices are from the official 7-day hourly sparkline anchored at capture time, not a live historical API.
6. No email/password auth; demo or wallet only.
7. Admin is a single shared token, not a full RBAC system.
8. In-process rate limiting; use a shared store for multi-instance deployments.
9. Lifecycle transitions run lazily on reads or via the `league-tick` command; no queue/scheduler is bundled.
10. The client is code-split by route: the initial bundle is ~320 KB minified (~100 KB gzip), with Recharts and the Solana SDK loaded on demand. Fonts are self-hosted (no Google Fonts request at runtime). The Render free instance (0.1 CPU, idle spin-down) is the main remaining latency source.
11. Docker was not executed here because the environment has no Docker daemon. The local production-style run and migrations were verified directly.

---

## 6. Deployment status

- **Public deployment:** completed on Render (Docker web service + Render Postgres, `oregon`), created through the Render API by `scripts/deploy_render.py`.
- **Live application URL:** https://coinleague.onrender.com
- **GitHub repository URL:** https://github.com/ndiuel/coinleague (public, `master` branch, auto-deploy enabled on Render).
- **Runtime configuration:** server-side CoinGecko Pro key (`COINGECKO_PLAN=pro`), `SESSION_COOKIE_SECURE=true`, `AUTO_CREATE_DB=false`, `AUTO_SEED_DEMO=true`, one Gunicorn worker. Health check returns ok with five demo leagues and live CoinGecko prices.
- **Free-tier limits:** the web service spins down after 15 minutes without traffic (about a minute to wake), and the free Postgres expires 30 days after creation.
- **Deployment-ready assets:** Dockerfile, Docker Compose with PostgreSQL, Render blueprint, Alembic migration, health checks, environment example and production configuration documentation.
- **Verified locally:** production frontend build, Flask SPA serving, migrations against an empty database, demo seeding, API health, CoinGecko live refresh, Solana RPC health, 31 backend tests.
- **Submission assets:** pitch and track in `README.md`, paste-ready form answers and a 2:45 video shot list in `docs/SUBMISSION.md`, four screenshots in `docs/screenshots/`, and CI for both test suites in `.github/workflows/ci.yml`.

To deploy, follow `README.md` → Deployment. The Render blueprint can be imported after pushing to GitHub; set `COINGECKO_API_KEY` if available and update the origin in `render.yaml` if the service name differs.

---

## 7. Honesty notes

- Demo players and demo portfolios are fictional; they are marked as demo in API payloads and UI.
- Simulated entry fees and prize pools are never described as real money.
- Solana transactions are real Devnet transactions when a wallet can produce them; the app only displays confirmed signatures returned by RPC.
- Cached prices are labelled. Portfolio changes that would lock in prices are blocked while data is stale.
- No transaction signature, market price, ranking or prize is generated by the frontend.
- Where functionality is incomplete (Anchor escrow, live funded-wallet receipt test), this report says so explicitly.
