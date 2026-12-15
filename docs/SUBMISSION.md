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
| Demo video (≤3 min, public link) | https://x.com/Ndiuel/status/2132979546656006271 (2:35, 1080p, posted on X; backup: https://gofile.io/d/fSdTGChM and `docs/demo/coinleague_demo.mp4`) |
| Live application | https://coinleague.onrender.com |
| Escrow program (Solana Devnet) | https://explorer.solana.com/address/G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF?cluster=devnet |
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

### Live Devnet verification (can be pasted as extra proof)

```text
Production live at https://coinleague.onrender.com (Render commit b348228, /api/solana/config -> mode: devnet, platform_fee_bps: 500, canonical Devnet USDC mint). Anchor program G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF is deployed and executable on Solana Devnet (deploy tx 5U7bWHx7C9RgeNVswxzyYpEW2XuxQGTeayMMgbTKbqi3yrRYadk3LEsEK5ZaKSzB3Z7kt2p13Xqs7XctAPwZVJVi). Live paid-league E2E with a funded Devnet wallet: initialize_league tx 3DwiyhSN6rDweCNSFQQ9jzuf2cSqQc74nBaq9FuZvp3tKWTCVFcQCnLAp3meCmBP7mELqayU1iPZ3TP57mxfW9xh (creator not enrolled); unpaid join rejected 422 payment_required; pay_entry 5.00 Devnet USDC tx XypLaaqETQFti2x9YaZZqRZfxYnzSEXp9PSxsxLUvtrqhLhRfGfBb8McMBEdbAcZju6Z9yKW2sSrnhMetesLfrS (vault balance 5.00 USDC; participant joined with payment_status confirmed); cancel_league tx 5JaSJXqXCsZLEdkH2gJPrbur3akbncpWhjizYkuKmAoBfmwH6n3ueWeEh4NEAsi456NdRhud5UCVnns4PcvECgmq; refund_entry tx xkWJ9f4bNUi5skMfD1wxxXUJfkeY4L9Lnico3WuzzvVtDUkWxywy3F6tnXvSbXEJDKPcJJVftEzkK1Mv8nKzwTb (vault 0, wallet restored to 20.00 Devnet USDC, payment_status refunded). Tests: 37 backend pytest tests, 5 Anchor local-validator tests, production frontend build passing.
```

### Feedback on building with CoinGecko API (optional)

```text
The long-tail coverage is excellent and the category metadata made league eligibility easy to design. Two requests: clearer guidance on attribution placement for consumer apps, and a stable way to request historical prices for past dates inside the free/analyst plans. I worked around the second by anchoring demo history to the 7-day hourly sparkline and labelling it as captured data.
```

---

## Demo video (2:35, 1080p)

**Link:** https://x.com/Ndiuel/status/2132979546656006271 (public X post with the video attached; backup: https://gofile.io/d/fSdTGChM and `docs/demo/coinleague_demo.mp4`)

The video was generated from the live production app after the Devnet deployment and live paid-league verification. It is 2 minutes 35 seconds, 1920x1080 at 30 fps, with a neural male voiceover, non-overlapping split-panel captions, and a live trading-desk screen recording.

| Time | Chapter | What it shows |
| --- | --- | --- |
| 0:00-0:10 | Title | CoinLeague: social crypto portfolio leagues, live URL, repo, Solana Devnet escrow |
| 0:10-0:25 | Real market engine | Landing page, CoinGecko 1,691-asset universe, virtual $10,000 budgets |
| 0:25-0:39 | Leagues | Public/private leagues, long & short, prize splits, creator not auto-enrolled |
| 0:39-0:52 | Demo + live leaderboards | Seeded demo competitions, Genesis Meme Cup historical settlement, simulated credits labelled |
| 0:52-1:10 | Devnet USDC escrow | Live Create League page in Devnet USDC mode, 5.0% fee, one payment per wallet |
| 1:10-1:37 | Anchor program + trust model | Rules page and instruction flow: initialize_league -> pay_entry -> settle_league -> claim_prize / refund_entry |
| 1:37-1:57 | Live trading desk | Recorded screen capture: buy 25% NEAR, open 25% TAO short, order ticket, positions, cash/equity/P&L |
| 1:57-2:17 | Live paid league proof | Real cancelled Devnet league page and four confirmed transaction signatures; vault 5 -> 0 USDC |
| 2:17-2:35 | Close | Live app, GitHub repo, 37 backend tests, 5 Anchor tests, mobile Phantom support |

---

## Pre-submission checklist

- [x] Repository is **public** and the default branch contains this README — `https://github.com/ndiuel/coinleague`.
- [x] `README.md` opens with the submission block, pitch, track and screenshots.
- [x] `README.md` has the exact sections **How CoinGecko API is used** and **How Solana is used**.
- [x] `README.md` includes screenshots from the real app, including live Devnet mode (eight in `docs/screenshots/`).
- [x] `.env.example` is committed and contains **no real secrets**.
- [x] No `VITE_` variable holds a private key. The CoinGecko Pro key and settlement authority secret exist only in Render's server-side environment.
- [x] `COINGECKO_API_KEY` is set on the host and `COINGECKO_PLAN=pro`.
- [x] `SECRET_KEY` and `ADMIN_TOKEN` are generated on Render, not the local defaults.
- [x] Demo data is seeded and the **Explore demo** button works without a wallet.
- [x] The private invite code `DEMO26` works.
- [x] The live URL loads over HTTPS and `/api/health` is healthy — `https://coinleague.onrender.com`.
- [x] The live app runs with `ENTRY_FEE_MODE=devnet` and `/api/solana/config` returns `mode: "devnet"`.
- [x] Anchor escrow program is deployed and executable on Solana Devnet, and a live paid league completed initialize → pay_entry → join → cancel → refund_entry with confirmed Devnet transactions.
- [x] Demo video is **under 3:00**, public with link access, and shows the real product - https://x.com/Ndiuel/status/2132979546656006271 (2:35, video attached to the X post).
- [ ] Submission form has the repository, video, pitch, CoinGecko answer, Solana answer and X handle.
- [ ] The project is entered in **one** track: Consumer Apps.

---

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

- **Real:** CoinGecko prices, changes, market caps, categories and historical demo prices; Solana Devnet RPC, Phantom wallet signatures, Anchor escrow initialize/pay_entry/settle/claim/refund transactions and confirmed signatures; server-side valuation, ranking and settlement.
- **Simulated:** virtual portfolio cash and positions; demo/free league entry fees and prizes; demo players and demo portfolios. Devnet USDC and Devnet SOL are test tokens with no real monetary value.

There is no real-money trading, custody, deposit, withdrawal, token sale or mainnet asset anywhere in the product. Rankings and winner ordering are computed off-chain from CoinGecko data; the program enforces escrow custody, exact fees, allocations and single-use payouts.
