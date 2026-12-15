import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  Clock,
  Coins,
  Database,
  HelpCircle,
  Lock,
  ShieldCheck,
  Sparkles,
  Trophy,
  Wallet,
} from "lucide-react";
import { Badge, Button, Card, SectionHeading } from "../components/ui";

const FAQ = [
  {
    q: "Do I need to buy crypto or deposit real money?",
    a: "No. Every league gives you a virtual USDC budget and demo leagues use simulated entry fees and prizes. Leagues marked Devnet USDC accept test tokens on Solana Devnet, held in the league's on-chain escrow vault. Devnet USDC has no real monetary value. CoinLeague never asks for real funds.",
  },
  {
    q: "Do I need a wallet?",
    a: "Not for demo leagues: demo mode gives you the full experience without a wallet. A Phantom wallet on Solana Devnet is required to pay a Devnet USDC entry fee, join a paid league, claim a Devnet prize or request a refund. On desktop use the Phantom extension; on mobile open the site in Phantom's in-app browser.",
  },
  {
    q: "Is the league creator automatically entered?",
    a: "No. Creating a league makes you its commissioner, not a participant. You join and pay the same entry fee as everyone else. The smart contract accepts only the exact entry fee per wallet, so no account can enter twice.",
  },
  {
    q: "When are portfolio prices locked in?",
    a: "When the league starts. If you submit early, your allocation percentages are saved, but the quantities are calculated from the league-start price for every player. That keeps the starting line equal.",
  },
  {
    q: "How are ties broken?",
    a: "By the earlier portfolio submission time, then alphabetically by user handle. Every ranking is computed on the backend from stored quantities, never from client-supplied scores.",
  },
  {
    q: "What happens if CoinGecko is unavailable?",
    a: "Cached prices are shown with a clear 'Cached prices' label. Portfolio changes that would lock in prices are paused until fresh data returns. Settlement falls back to the last stored price before the end time and records the source.",
  },
  {
    q: "Are the Solana transactions real?",
    a: "Yes, on Solana Devnet. Entry fees, settlements, prize claims and refunds are real SPL token transfers executed by the open-source Anchor escrow program and verified against Solana RPC before CoinLeague records them. Devnet tokens have no real monetary value. Rankings stay off-chain: the backend scores portfolios from CoinGecko prices and the settlement authority submits the ordered winners.",
  },
  {
    q: "Why is my league waiting to start?",
    a: "Leagues auto-start at kick-off only when the minimum player count is met. The creator can start early once the minimum is reached. If it stays short, the league waits for more players instead of starting empty.",
  },
  {
    q: "Can I change my portfolio after kick-off?",
    a: "Within the league's transfer rules. The default allows five free transfers per seven days, adds a configurable ranking penalty for extras, and locks all changes 24 hours before settlement.",
  },
];

export function Rules() {
  return (
    <div className="shell py-7 sm:py-10">
      <div className="max-w-3xl">
        <div className="flex items-center gap-2">
          <p className="eyebrow">The rulebook</p>
          <Badge tone="info">Fair play</Badge>
        </div>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">How CoinLeague works</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          A virtual portfolio competition built on real market prices. Equal budgets, transparent scoring,
          no real money and no hidden edge.
        </p>
      </div>

      <div className="mt-7 grid gap-4 md:grid-cols-3">
        {[
          { icon: Coins, title: "Equal budgets", text: "Every player in a league receives exactly the same virtual starting capital." },
          { icon: Calculator, title: "Server-side scoring", text: "Portfolio values and ranks are calculated from stored quantities and real prices." },
          { icon: ShieldCheck, title: "No real money", text: "Portfolio balances are virtual. Devnet USDC leagues use test tokens with no real value; demo leagues are fully simulated." },
        ].map((item) => (
          <Card key={item.title} className="p-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-300">
              <item.icon className="h-4 w-4" />
            </span>
            <p className="mt-3 text-sm font-bold">{item.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{item.text}</p>
          </Card>
        ))}
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card className="p-5" id="virtual">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-mint" />
              <h2 className="text-lg font-bold">Virtual investing, explained</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              You are not buying cryptocurrency. You are choosing a simulated portfolio and letting its
              percentage return compete against everyone else. Each league sets a virtual budget
              (usually $10,000) and a maximum number of assets.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-elevated/40 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">This is</p>
                <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-muted">
                  <li>• A skill competition using market data</li>
                  <li>• Virtual USDC and simulated prizes</li>
                  <li>• Public rankings and private leagues</li>
                  <li>• A way to test a thesis without risk</li>
                </ul>
              </div>
              <div className="rounded-xl border border-line bg-elevated/40 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">This is not</p>
                <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-muted">
                  <li>• An exchange or brokerage</li>
                  <li>• A deposit, staking or yield product</li>
                  <li>• Investment advice</li>
                  <li>• Real-money gambling</li>
                </ul>
              </div>
            </div>
          </Card>

          <Card className="p-5" id="scoring">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-brand-500" />
              <h2 className="text-lg font-bold">Scoring & ranking</h2>
            </div>
            <div className="mt-3 rounded-xl bg-navy p-4 font-mono text-[11px] leading-relaxed text-white/80">
              <p><span className="text-mint">long_value</span> = quantity × current_price</p>
              <p className="mt-1"><span className="text-mint">short_value</span> = max(0, collateral + (entry − price) × quantity)</p>
              <p className="mt-1"><span className="text-mint">portfolio_value</span> = cash + Σ long_value + Σ short_value</p>
              <p className="mt-1"><span className="text-mint">return_pct</span> = ((value / starting_capital) − 1) × 100</p>
              <p className="mt-1"><span className="text-mint">ranked_return</span> = return_pct − transfer_penalty_pct</p>
            </div>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-muted">
              <li><span className="font-bold text-ink">Starting capital:</span> fixed per league and identical for everyone.</li>
              <li><span className="font-bold text-ink">Starting prices:</span> captured when the league starts and stored for every holding.</li>
              <li><span className="font-bold text-ink">Live values:</span> long positions use quantity × the latest CoinGecko price; shorts use the formula above, refreshed server-side.</li>
              <li><span className="font-bold text-ink">Shorts:</span> fully collateralized at 1x. The collateral leaves cash, max loss is the collateral, and the position liquidates at 2× entry. One side per asset.</li>
              <li><span className="font-bold text-ink">Ranking:</span> highest adjusted return wins. Ties break by earlier submission, then handle.</li>
              <li><span className="font-bold text-ink">Settlement:</span> a single stored price snapshot is used for everyone, with the source recorded.</li>
            </ul>
          </Card>

          <Card className="p-5" id="transfers">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-violet" />
              <h2 className="text-lg font-bold">Transfers and locks</h2>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[
                { value: "5", label: "free transfers", hint: "per rolling 7 days" },
                { value: "0.5%", label: "extra penalty", hint: "per transfer beyond free" },
                { value: "24h", label: "final lock", hint: "before settlement" },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-line bg-elevated/40 p-3 text-center">
                  <p className="mono text-xl font-bold">{item.value}</p>
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{item.label}</p>
                  <p className="mt-0.5 text-[9px] text-muted">{item.hint}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Creators can configure these defaults. Portfolio changes after kick-off rebalance your current
              value; the leaderboard return is always measured against your original starting capital.
              The penalty is subtracted from your ranked return, not your portfolio value.
            </p>
          </Card>

          <Card className="p-5" id="data">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-teal-600 dark:text-mint" />
              <h2 className="text-lg font-bold">Market data and reliability</h2>
            </div>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted">
              <li><span className="font-bold text-ink">Source:</span> CoinGecko is the only price source. No invented prices, ever.</li>
              <li><span className="font-bold text-ink">Caching:</span> backend responses are cached in the database with timestamps. The browser never calls CoinGecko directly.</li>
              <li><span className="font-bold text-ink">Freshness:</span> prices older than the safety window are labelled "Cached prices", and price-locking portfolio updates are paused.</li>
              <li><span className="font-bold text-ink">Settlement:</span> missing prices fall back deterministically to the latest stored snapshot before the end time, and the fallback is recorded.</li>
              <li><span className="font-bold text-ink">Demo history:</span> demo leagues use the official 7-day hourly sparkline captured from CoinGecko, timestamped at capture.</li>
            </ul>
          </Card>

          <Card className="p-5" id="solana">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet" />
              <h2 className="text-lg font-bold">Solana Devnet escrow</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Paid leagues settle entry fees in canonical Devnet USDC through the CoinLeague Anchor escrow
              program. Each participant signs a <span className="font-mono">pay_entry</span> transfer of the exact
              entry fee into a league vault PDA, with one payment record per wallet. At settlement the backend
              ranks portfolios from CoinGecko prices and the authority signs <span className="font-mono">settle_league</span>:
              a 5% platform fee goes to the treasury and the net pool is allocated to the published winners.
              Winners sign <span className="font-mono">claim_prize</span>; cancelled leagues allow
              <span className="font-mono"> refund_entry</span>. All amounts are integer base units (6 decimals) and
              the contract rejects duplicate settlement, claims and refunds.
            </p>
            <div className="mt-3 rounded-xl border border-violet/25 bg-violet/5 p-3 font-mono text-[10px] leading-relaxed text-violet">
              pay_entry · close_entries · settle_league · claim_prize · cancel_league · refund_entry
            </div>
            <p className="mt-2 text-[10px] text-muted">
              Trust model: rankings and winner selection are computed off-chain by the backend and submitted by
              the settlement authority; the program enforces escrow custody, exact fees, single payment, single
              settlement and conservation of funds. Devnet USDC and SOL have no monetary value.
            </p>
          </Card>

          <div>
            <SectionHeading eyebrow="FAQ" title="Questions judges ask" />
            <div className="mt-4 space-y-2">
              {FAQ.map((item) => (
                <details key={item.q} className="group rounded-xl border border-line bg-surface p-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                    <span className="text-sm font-bold">{item.q}</span>
                    <HelpCircle className="h-4 w-4 shrink-0 text-muted transition group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-xs leading-relaxed text-muted">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-brand-500" />
              <h3 className="text-sm font-bold">On this page</h3>
            </div>
            <div className="mt-3 flex flex-col gap-1.5 text-[11px]">
              {[
                ["virtual", "Virtual investing"],
                ["scoring", "Scoring & ranking"],
                ["transfers", "Transfers & locks"],
                ["data", "Market data"],
                ["solana", "Solana receipts"],
              ].map(([anchor, label]) => (
                <a key={anchor} href={`#${anchor}`} className="rounded-lg px-2 py-1.5 text-muted transition hover:bg-elevated hover:text-ink">{label}</a>
              ))}
            </div>
          </Card>
          <Card className="overflow-hidden">
            <div className="border-b border-line bg-elevated/50 p-4">
              <Trophy className="h-6 w-6 text-gold" />
              <h3 className="mt-2 text-base font-bold">Ready to draft?</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Join a public league, or create one with your own long-tail rules.
              </p>
            </div>
            <div className="space-y-2 p-4">
              <Link to="/leagues"><Button className="w-full" icon={<ArrowRight className="h-4 w-4" />}>Browse leagues</Button></Link>
              <Link to="/create"><Button variant="outline" className="w-full">Create a league</Button></Link>
            </div>
          </Card>
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            CoinLeague is a hackathon demonstration, not a financial product or investment service. Crypto assets are volatile; virtual results are not advice.
          </div>
        </aside>
      </div>
    </div>
  );
}
