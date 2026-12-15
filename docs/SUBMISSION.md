# Long Tail submission pack

Everything needed to submit CoinLeague to **Long Tail: a CoinGecko API hackathon on Solana**.

- **Build window:** 1–15 December 2026, 23:59 UTC
- **Results:** 22 December 2026
- **Track:** Consumer Apps
- **Project:** CoinLeague
- **One-line pitch:** Social crypto portfolio leagues — draft a long-tail CoinGecko portfolio with friends, trade it with virtual cash and settle on one verified leaderboard.

Fill these in before submitting:

| Item | Value |
| --- | --- |
| Public GitHub repository | https://github.com/ndiuel/coinleague |
| Demo video (≤3 min, YouTube/Loom/X) | _add URL after recording_ |
| Live application | https://coinleague.onrender.com |
| Team X handles | `@ndiuel` (https://x.com/ndiuel) |

---

## Form answers (paste-ready)

### Project name

```text
CoinLeague
```

### One-line pitch

```text
Social crypto portfolio leagues: draft a long-tail CoinGecko portfolio with friends, trade it with virtual cash and settle on one verified leaderboard.
```

### What role does CoinGecko API play in your project?

```text
CoinGecko is the market engine, not a decoration. The backend builds a 1,600+ asset universe from CoinGecko markets and category endpoints, then uses it for league discovery, eligibility filters (category, ecosystem, market cap, volume, stablecoin exclusion) and the live asset picker. Every price, 24h/7d change, sparkline and market cap comes from CoinGecko and is cached server-side with timestamps. Portfolios are valued as cash plus quantity times the latest CoinGecko price. At settlement the backend freezes one CoinGecko price map and ranks every participant on the same data, so results are reproducible. The seeded Genesis Meme Cup uses CoinGecko's official 7-day hourly history for its start and end prices. If the API is stale or unavailable, the UI labels cached data and pauses price-locking actions instead of inventing a number. The browser never calls CoinGecko and no key is exposed to the client.
```

### How does your project use Solana?

```text
Solana Devnet provides wallet identity and real on-chain league escrow. Users sign in with Phantom: the backend issues a one-time nonce, verifies the Ed25519 signature with PyNaCl and rejects replays. For paid leagues, CoinLeague deploys and integrates its own Anchor program, coinleague_escrow (G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF), holding canonical Devnet USDC (4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU) in a program-owned vault PDA. The creator is not auto-enrolled: every participant, including the commissioner, signs pay_entry for the exact entry fee into the vault, with one payment PDA per wallet. At kick-off the authority closes entries. Settlement stays transparent about its trust boundary: CoinLeague ranks portfolios off-chain from CoinGecko prices, then the backend settlement authority submits the ordered winners to settle_league. The program recomputes the 5% platform fee and the snapshot prize split with integer base-unit largest-remainder math, rejects any mismatch, pays the fee to the treasury, locks winner allocations, and lets each winner claim once via claim_prize. Cancelled leagues let each paid wallet call refund_entry once. The backend verifies every client transaction with getTransaction (jsonParsed): exact instruction, expected accounts, signer, canonical mint, token balance deltas, freshness and single-use signature, so nothing is recorded before RPC confirmation. Phantom works on desktop and in Phantom's mobile in-app browser. Devnet USDC is a test token with no real monetary value; simulated demo leagues remain clearly labelled.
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
| 0:00–0:12 | Landing | “CoinLeague is a social crypto portfolio league. Equal virtual budgets, real CoinGecko prices, private leagues and one live leaderboard.” |
| 0:12–0:30 | Landing ledger + ticker | Point at the featured league, real prices and the “Data by CoinGecko API” label. “No wallet is needed to try it.” |
| 0:30–0:55 | `/demo` → Explore demo | Enter demo mode. Open **The Longtail Open**. “Eight players, a frozen eligible universe and live percentage-return ranking.” |
| 0:55–1:20 | League standings | Scroll the standings. “Ranking is server-side: cash plus positions at the latest CoinGecko price, measured against the same starting capital.” |
| 1:20–1:45 | Trading desk | Buy one asset, then open a fully collateralized short on another. Show cash, positions, liquidation price, P&L and the order ticket. “Market orders fill at the live CoinGecko price. This is virtual USDC — no real money, no custody.” |
| 1:45–2:05 | Genesis Meme Cup | Open the completed cup. “Settled with one locked price map from CoinGecko’s historical data. Prizes are simulated and labelled.” |
| 2:05–2:25 | Wallet & receipts | Show the Solana Devnet card and the receipt flow. “Phantom sign-in, then a native Memo transaction verified through RPC before it is stored.” |
| 2:25–2:45 | Close on landing or rules | “CoinGecko powers the market; Solana proves participation. Built for Long Tail, December 2026.” |

If a live Devnet receipt is available, show the explorer link for five seconds at 2:15. Do not stage or fake a signature.

### Recording workflow

**Tool — pick one:**

- **Loom (easiest).** Install the Loom desktop app or Chrome extension, choose **Screen and camera** or **Screen only**, select the Chrome window, record, trim the ends in Loom, and copy the share link. Make sure the link is viewable by anyone with the link (test it in a logged-out window). Loom accepts videos up to 5 minutes on the free plan; 2:30 is well inside it.
- **OBS Studio (free, offline, best quality).** Add **Display Capture** and **Audio Input**. Set Settings → Video to 1920×1080 at 30 fps, Output → Recording to MP4. Record, trim in Clipchamp (built into Windows 11) or DaVinci Resolve, then upload to YouTube as **Unlisted** (anyone with the link can view) or Public.
- **Windows Game Bar (fallback).** `Win + Alt + R` records the active window to `Videos\Captures`. It has no camera and less control, but it works for a quick take.

**Before you record:**

1. Open `https://coinleague.onrender.com` two to three minutes early and click around. The Render free instance spins down after 15 minutes of inactivity; wake it before recording so you do not film a cold start.
2. Use a clean Chrome profile or Incognito, hide the bookmarks bar (`Ctrl + Shift + B`), close notifications, and use the dark theme (default). Browser zoom around 110–125% keeps the dense trading desk readable in 1080p.
3. Log in with **Explore demo**. Create one public league called **Long & Short Desk** and place two longs (for example BTC and ETH) and two collateralized shorts (for example SOL and LINK). Keep it open in a tab so the short segment is ready.
4. Open these tabs in order: the landing page, **The Longtail Open**, **Long & Short Desk**, **Genesis Meme Cup**, and **Wallet & receipts**.
5. Test your microphone for ten seconds. Use a headset if possible, record in a quiet room, and speak slightly slower than normal. Do not show the admin token, environment variables, or any secret.
6. Record two or three takes. Aim for **2:30**; the hard limit is **3:00**. Trim long pauses, not the substance. A simple title card and end card with the live URL and GitHub URL are enough.

**Publish:**

- A Loom link set to “anyone with the link can view,” or a YouTube **Unlisted** video, satisfies the demo-video requirement. Test the final link in a logged-out/Incognito window before submitting.
- Paste the link into the submission form.

### Read-ready voiceover (about 2:30)

Speak naturally and pause while you click. These are talking points, not a word-for-word performance.

> **0:00 — Landing.** “CoinLeague is a social crypto portfolio league. Every player gets the same virtual budget, drafts a portfolio, and competes on one live leaderboard using real CoinGecko market prices. No wallet is required, and no real cryptocurrency is ever bought, deposited, or transferred.”
>
> **0:15 — Explore demo → The Longtail Open.** “Let's open the demo. This is The Longtail Open — eight players, a frozen universe of three hundred long-tail assets, ranked by percentage return since kick-off. Every price and twenty-four-hour move comes from CoinGecko.”
>
> **0:35 — Standings → Genesis Meme Cup.** “Ranking is server-side: virtual cash plus positions at the latest price, measured against the same starting capital. CoinLeague also ships a completed cup settled with one locked price map from CoinGecko's historical data, with simulated prizes clearly labelled.”
>
> **0:55 — Trading desk.** “This is the trading desk. Market orders fill at the latest CoinGecko price. I can go long, or open a fully collateralized short to profit when a token falls. A short uses cash as collateral, has a liquidation price at two times entry, and its maximum loss is the collateral — so there is no debt and no negative balance. The ticket is fully typed: I can enter any amount, see the estimated size, liquidation, max loss, and cash after, then submit.”
>
> **1:35 — CoinGecko integration.** “CoinGecko is the market engine, not decoration. It powers a universe of more than sixteen hundred assets, category and ecosystem filters, prices, charts, valuation, and settlement. The backend caches every response with timestamps. If data is stale, the interface labels cached prices and pauses price-locking actions instead of inventing a number. The browser never calls CoinGecko directly, and the API key lives only on the server.”
>
> **2:00 — Wallet & receipts.** “Solana Devnet provides identity and proof. Phantom signs a one-time nonce to sign in, and league actions can post a native Memo transaction, such as a join or a prize receipt. The backend verifies the confirmed transaction, the memo and the signer before storing the signature and linking to the explorer. Virtual balances stay separate from Devnet SOL.”
>
> **2:25 — Close.** “CoinLeague is live at coinleague.onrender.com, with the source on GitHub and thirty-one backend tests passing. Real market data, virtual money, verifiable receipts. Built for Long Tail, December 2026.”

---

## Pre-submission checklist

- [x] Repository is **public** and the default branch contains this README — `https://github.com/ndiuel/coinleague`.
- [x] `README.md` opens with the submission block, pitch, track and screenshots.
- [x] `README.md` has the exact sections **How CoinGecko API is used** and **How Solana is used**.
- [x] `README.md` includes **2–4 screenshots** from the real app (four in `docs/screenshots/`).
- [x] `.env.example` is committed and contains **no real secrets**.
- [x] No `VITE_` variable holds a private key. The CoinGecko Pro key exists only in Render's server-side environment.
- [x] `COINGECKO_API_KEY` is set on the host and `COINGECKO_PLAN=pro`.
- [x] `SECRET_KEY` and `ADMIN_TOKEN` are generated on Render, not the local defaults.
- [x] Demo data is seeded and the **Explore demo** button works without a wallet.
- [x] The private invite code `DEMO26` works.
- [x] The live URL loads over HTTPS and `/api/health` is healthy — `https://coinleague.onrender.com`.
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
