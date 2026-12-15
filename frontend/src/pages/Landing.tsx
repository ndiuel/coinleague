import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Coins,
  Gamepad2,
  Landmark,
  Layers,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type { DemoStatus, Leaderboard, LeagueSummary, MarketOverview, StatsPayload } from "../lib/types";
import { useSession } from "../lib/session";
import { cn, money, pct, relativeTime } from "../lib/utils";
import { CoinRow, MarketFreshness, PriceTicker } from "../components/MarketBits";
import { LeagueCard } from "../components/LeagueCard";
import { LeaderboardTable, Podium } from "../components/LeaderboardTable";
import { Badge, Button, Card, EmptyState, SectionHeading, Skeleton } from "../components/ui";

const CATEGORY_CARDS = [
  { id: "ai", label: "AI League", icon: Bot, text: "Agents, compute and intelligence tokens.", iconClass: "bg-plum/10 text-plum dark:text-[#c49aac]" },
  { id: "defi", label: "DeFi League", icon: Landmark, text: "Lending, DEXs and on-chain finance.", iconClass: "bg-sage/20 text-brand-700 dark:text-sage" },
  { id: "meme", label: "Meme League", icon: Zap, text: "High-conviction community chaos.", iconClass: "bg-ochre/15 text-[#8a611d] dark:text-ochre" },
  { id: "solana", label: "Solana League", icon: Layers, text: "The fastest ecosystem, start to finish.", iconClass: "bg-brand-600/10 text-brand-700 dark:text-brand-300" },
  { id: "gaming", label: "Gaming League", icon: Gamepad2, text: "Play-to-own worlds and GameFi.", iconClass: "bg-copper/10 text-copper dark:text-[#d97a5e]" },
  { id: "microcap", label: "Microcap League", icon: Target, text: "Sub-$50M assets. Maximum upside.", iconClass: "bg-copper/15 text-[#9a3d23] dark:text-[#d97a5e]" },
];

function HeroLedger({ league, rows }: { league?: LeagueSummary; rows: any[] }) {
  const top = rows.slice(0, 3);
  return (
    <div className="relative mx-auto w-full max-w-[500px] lg:max-w-none">
      <div className="absolute -right-3 -top-3 hidden h-full w-full border border-line bg-elevated/40 sm:block" />
      <div className="relative border border-ink/25 border-t-[4px] border-t-action-600 bg-surface dark:border-[#f1ebdd]/25 dark:border-t-electric">
        <div className="flex items-center justify-between border-b border-ink/15 px-4 py-2.5 dark:border-[#f1ebdd]/15">
          <span className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-action-700 dark:text-electric">League ledger · No. 008</span>
          <span className="inline-flex items-center gap-1.5 text-[8px] font-bold uppercase tracking-[0.12em] text-brand-700 dark:text-brand-300">
            <span className="h-1.5 w-1.5 rounded-full bg-electric ring-1 ring-ink/50 dark:ring-0" /> Live fixture
          </span>
        </div>
        <div className="p-5 sm:p-6">
          <p className="rule-label">Featured competition</p>
          <h3 className="mt-1.5 font-display text-2xl font-semibold leading-tight tracking-tight sm:text-[28px]">
            {league?.name || "The Longtail Open"}
          </h3>
          <div className="mt-4 grid grid-cols-3 divide-x divide-ink/15 border-y border-ink/20 py-3 dark:divide-[#f1ebdd]/15 dark:border-[#f1ebdd]/20">
            {[
              { label: "Prize pool", value: money(league?.prize_pool_usd || 0) },
              { label: "Players", value: `${league?.participant_count ?? 0}/${league?.max_participants ?? 50}` },
              { label: "Duration", value: `${Math.round((league?.duration_hours || 168) / 24)} days` },
            ].map((stat) => (
              <div key={stat.label} className="px-3 first:pl-0 last:pr-0">
                <p className="rule-label text-[8px]">{stat.label}</p>
                <p className="mono mt-1 text-[13px] font-semibold">{stat.value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <p className="rule-label">Standings</p>
              <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted">Return since kick-off</p>
            </div>
            <div className="mt-1">
              {top.length ? top.map((row, index) => (
                <div key={row.participant_id} className={cn("flex items-center gap-3 border-b border-line/80 py-2.5 last:border-0", index === 0 && "bg-action-500/[0.06] px-2")}>
                  <span className="mono w-5 text-[10px] font-semibold text-muted">{String(row.position).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{row.user?.display_name}</span>
                  <span className={cn("mono text-[12px] font-semibold", row.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.return_pct)}</span>
                </div>
              )) : (
                <p className="border-b border-line py-6 text-[11px] leading-relaxed text-muted">
                  Entries are open. The table begins at kick-off, when every portfolio is filled at the same prices.
                </p>
              )}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span className="editorial-stamp text-coral">Simulated prizes</span>
            <Link to={league ? `/leagues/${league.id}` : "/leagues"} className="inline-flex items-center gap-1 border-b border-ink pb-0.5 text-[11px] font-semibold transition hover:border-action-600 hover:text-action-600 dark:border-[#f1ebdd] dark:hover:border-electric dark:hover:text-electric">
              Open fixture <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between px-1 font-mono text-[8px] uppercase tracking-[0.12em] text-muted">
        <span>Data by CoinGecko API</span>
        <span>Virtual capital · $10,000</span>
      </div>
    </div>
  );
}

export function Landing() {
  const { openAuth, isAuthenticated } = useSession();
  const overview = useQuery<MarketOverview>({
    queryKey: ["market-overview"],
    queryFn: () => api("/api/market/overview"),
    staleTime: 60_000,
  });
  const featured = useQuery<{ leagues: LeagueSummary[] }>({
    queryKey: ["featured-leagues"],
    queryFn: () => api("/api/leagues?status=open,live&sort=popular&per_page=3"),
    staleTime: 30_000,
  });
  const stats = useQuery<StatsPayload>({
    queryKey: ["stats"],
    queryFn: () => api("/api/stats"),
    staleTime: 60_000,
  });
  const demo = useQuery<DemoStatus>({
    queryKey: ["demo-status"],
    queryFn: () => api("/api/demo/status"),
    staleTime: 60_000,
  });
  const completed = demo.data?.leagues?.find((l) => l.status === "completed");
  const board = useQuery<{ leaderboard: Leaderboard }>({
    queryKey: ["example-leaderboard", completed?.id],
    queryFn: () => api(`/api/leagues/${completed?.id}/leaderboard`),
    enabled: Boolean(completed?.id),
    staleTime: 120_000,
  });

  const leagues = featured.data?.leagues?.length ? featured.data.leagues : (demo.data?.leagues?.filter((l) => l.status !== "completed").slice(0, 3) || []);
  const heroLeague = leagues.find((l) => l.status === "live") || leagues[0];
  const heroBoard = useQuery<{ leaderboard: Leaderboard }>({
    queryKey: ["hero-leaderboard", heroLeague?.id],
    queryFn: () => api(`/api/leagues/${heroLeague?.id}/leaderboard`),
    enabled: Boolean(heroLeague?.id && heroLeague.status !== "open"),
    staleTime: 60_000,
  });
  const rowData = board.data?.leaderboard?.rows?.slice(0, 5) || [];
  const platform = stats.data?.platform;
  const marketGlobal = stats.data?.market?.data || overview.data?.global?.data;
  const tickerAssets = overview.data?.top?.length ? overview.data.top : (overview.data?.gainers || []);

  return (
    <div>
      {/* Hero */}
      <section className="border-b border-line">
        <div className="hero-mesh relative overflow-hidden">
          <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" />
          <div className="shell relative grid items-center gap-12 py-12 sm:py-16 lg:grid-cols-[1.04fr_0.96fr] lg:gap-16 lg:py-20">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 border border-ink/30 bg-electric px-3 py-1 text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#171711]">
                  <span className="h-1 w-1 rounded-full bg-[#171711]" /> Season 01 · Entries open
                </span>
                <span className="inline-flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.12em] text-action-700 dark:text-electric">
                  <span className="relative flex h-1.5 w-1.5"><span className="absolute h-full w-full animate-ping rounded-full bg-action-600 opacity-50" /><span className="relative h-1.5 w-1.5 rounded-full bg-action-600 dark:bg-electric" /></span>
                  Real market data
                </span>
              </div>
              <h1 className="mt-6 max-w-[620px] font-display text-[46px] font-semibold leading-[0.98] tracking-[-0.035em] sm:text-[64px] lg:text-[76px]">
                Your portfolio.<br />
                Your league.<br />
                <span className="serif-italic text-action-600 dark:text-electric">Your victory.</span>
              </h1>
              <p className="mt-6 max-w-[470px] text-[15px] leading-relaxed text-muted">
                Build a virtual crypto portfolio, challenge your friends and compete for the top spot.
                The market is your playing field — and no real money is ever at stake.
              </p>
              <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
                <Link to="/leagues">
                  <Button size="lg" className="w-full sm:w-auto" icon={<Swords className="h-4 w-4" />}>
                    Explore leagues
                  </Button>
                </Link>
                <Link to="/create">
                  <Button size="lg" variant="outline" className="w-full sm:w-auto" icon={<Sparkles className="h-4 w-4" />}>
                    Create a league
                  </Button>
                </Link>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 text-[10px] font-medium text-muted">
                <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-brand-600 dark:text-brand-300" /> No wallet needed</span>
                <span className="inline-flex items-center gap-1.5"><Coins className="h-3.5 w-3.5 text-ochre" /> $10,000 virtual starting budget</span>
                <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-copper" /> Data by CoinGecko API</span>
              </div>
            </div>
            <HeroLedger league={heroLeague} rows={heroBoard.data?.leaderboard.rows || []} />
          </div>
        </div>
      </section>

      <PriceTicker assets={tickerAssets} />

      {/* Stats band */}
      <section className="border-b border-line">
        <div className="shell">
          <div className="grid grid-cols-2 divide-x divide-line sm:grid-cols-4">
            {[
              { label: "Players", value: platform?.players ?? "—", sub: `${platform?.demo_players ?? 0} demo accounts` },
              { label: "Competitions", value: platform?.leagues ?? "—", sub: `${platform?.active_leagues ?? 0} live now` },
              { label: "Simulated prizes", value: money(platform?.simulated_prizes_usd ?? 0), sub: "Demo credits only" },
              { label: "Assets available", value: (platform?.market?.asset_count ?? 0).toLocaleString(), sub: "Long-tail universe" },
            ].map((stat, index) => (
              <div key={stat.label} className={cn("px-4 py-5 sm:px-6", index === 0 && "pl-0", index === 3 && "pr-0")}>
                <p className="rule-label">{stat.label}</p>
                <p className="mono mt-1.5 text-[22px] font-semibold tracking-tight sm:text-2xl">{stat.value}</p>
                <p className="mt-0.5 text-[10px] text-muted">{stat.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="shell section">
        <SectionHeading
          eyebrow="How it works"
          title={<>Bragging rights.<br /><span className="serif-italic text-action-600 dark:text-electric">Market reality.</span></>}
          description="Three decisions stand between you and the top of the table. No real money, no leverage, no real risk."
        />
        <div className="mt-10 grid gap-0 border-t border-line md:grid-cols-3">
          {[
            {
              n: "I",
              icon: Users,
              title: "Join a league",
              text: "Create a private table or join a public competition. Every player receives the same virtual starting capital.",
            },
            {
              n: "II",
              icon: Sparkles,
              title: "Draft your portfolio",
              text: "Pick assets and submit before kick-off. Go long or open a fully collateralized short; long-tail leagues can restrict the market by category, size, chain or volume.",
            },
            {
              n: "III",
              icon: Trophy,
              title: "Rule the leaderboard",
              text: "Portfolio values update with real CoinGecko prices. Highest percentage return at settlement wins the simulated prize pool.",
            },
          ].map((step, index) => (
            <div key={step.n} className={cn("border-b border-line py-7 md:border-b-0 md:px-7", index === 0 ? "md:pl-0" : "md:border-l md:border-line", index === 2 && "md:pr-0")}>
              <div className="flex items-center justify-between">
                <span className="font-display text-2xl font-bold text-action-600 dark:text-electric">{step.n}</span>
                <step.icon className="h-4 w-4 text-muted" />
              </div>
              <h3 className="mt-5 font-display text-xl font-semibold">{step.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Featured leagues */}
      <section className="border-y border-line bg-surface">
        <div className="shell py-14 sm:py-16">
          <SectionHeading
            eyebrow="Featured competitions"
            title="There's a table with your name on it"
            description="Public leagues you can join right now, or use as inspiration for your own."
            action={
              <Link to="/leagues">
                <Button variant="outline" icon={<ArrowRight className="h-4 w-4" />}>Browse all leagues</Button>
              </Link>
            }
          />
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {featured.isLoading ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-[290px] rounded-2xl" />)
            ) : leagues.length ? (
              leagues.slice(0, 3).map((league) => <LeagueCard key={league.id} league={league} />)
            ) : (
              <div className="md:col-span-3">
                <EmptyState
                  icon={<Trophy className="h-5 w-5" />}
                  title="The fixture list is being drawn"
                  description="No public leagues are open right now. Create the first one and invite your friends."
                  action={<Link to="/create"><Button>Create a league</Button></Link>}
                />
              </div>
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <MarketFreshness market={platform?.market} />
            <p className="text-[10px] text-muted">Demo leagues use simulated credits; Devnet USDC leagues use test tokens with no real value.</p>
          </div>
        </div>
      </section>

      {/* Example leaderboard */}
      <section className="shell py-16 sm:py-20">
        <div className="grid items-start gap-10 lg:grid-cols-[0.88fr_1.12fr]">
          <div>
            <SectionHeading
              eyebrow="Proof of competition"
              title={<>A finished cup, settled with <span className="serif-italic text-coral">real prices</span></>}
              description="The Genesis Meme Cup is a completed demo competition. Seven days of real CoinGecko history, eight portfolios and a full prize table. No fabricated results."
            />
            <div className="mt-6 border-t border-line">
              {[
                { icon: TrendingUp, title: "Real historical settlement", text: "Start and end prices come from genuine CoinGecko data, timestamped and locked." },
                { icon: ShieldCheck, title: "Server-side scoring", text: "Rankings are computed on the backend from submitted quantities. Users cannot edit scores." },
                { icon: Trophy, title: "Simulated prize table", text: "60/25/15 prize splits, clearly labelled as demo credits — never presented as real money." },
              ].map((item, index) => (
                <div key={item.title} className={cn("flex items-start gap-3 border-b border-line py-4", index === 0 && "pt-0")}>
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border border-line text-brand-700 dark:text-brand-300">
                    <item.icon className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold">{item.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link to={completed ? `/leagues/${completed.id}` : "/leagues"}>
                <Button variant="outline" icon={<ArrowUpRight className="h-4 w-4" />}>Open the finished cup</Button>
              </Link>
              {completed?.is_demo ? <Badge tone="gold">Demo competition</Badge> : null}
            </div>
          </div>
          <Card className="overflow-hidden p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <p className="rule-label">Final standings</p>
                <p className="mt-1 font-display text-base font-semibold">{completed?.name || "Genesis Meme Cup"}</p>
              </div>
              <Badge tone="neutral" dot>{completed ? "Settled" : "Loading"}</Badge>
            </div>
            {rowData.length ? (
              <>
                <div className="mt-5">
                  <Podium rows={rowData} />
                </div>
                <div className="mt-5">
                  <LeaderboardTable rows={rowData} showPrize compact />
                </div>
              </>
            ) : (
              <div className="mt-4 space-y-2">
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}
              </div>
            )}
          </Card>
        </div>
      </section>

      {/* Categories */}
      <section className="border-y border-line bg-surface">
        <div className="shell py-14 sm:py-16">
          <SectionHeading
            eyebrow="Long-tail leagues"
            title="Pick your corner of the market"
            description="Every league can restrict eligible assets by category, market cap, volume, chain and exclusions. The backend enforces the rules, not just the UI."
            action={<Link to="/create"><Button variant="outline">Build a custom league</Button></Link>}
          />
          <div className="mt-8 grid border-t border-line sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORY_CARDS.map((category) => (
              <Link
                key={category.id}
                to={`/leagues?category=${category.id}`}
                className="group flex items-center gap-3.5 border-b border-line py-4 transition hover:bg-elevated/40 sm:px-4 sm:[&:nth-child(odd)]:border-r lg:[&:nth-child(3n+1)]:border-r lg:[&:nth-child(3n+2)]:border-r lg:px-5"
              >
                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center border border-line", category.iconClass)}>
                  <category.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-[15px] font-semibold">{category.label}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{category.text}</p>
                </div>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted transition group-hover:text-brand-700 dark:group-hover:text-brand-300" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Market pulse */}
      <section className="shell py-14 sm:py-16">
        <SectionHeading
          eyebrow="Market pulse"
          title="The playing field, live"
          description="Real prices and 24-hour movement from CoinGecko. You draft the exposure; the market does the rest."
          action={<MarketFreshness market={platform?.market} />}
        />
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {[
            { title: "Top gainers", icon: TrendingUp, rows: overview.data?.gainers || [], tone: "text-brand-700 dark:text-brand-300" },
            { title: "Top losers", icon: TrendingDown, rows: overview.data?.losers || [], tone: "text-copper dark:text-[#d97a5e]" },
          ].map((panel) => (
            <div key={panel.title} className="border border-line">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div className={cn("flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em]", panel.tone)}>
                  <panel.icon className="h-3.5 w-3.5" /> {panel.title}
                </div>
                <Link to="/leagues" className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted hover:text-ink">Draft them →</Link>
              </div>
              <div className="divide-y divide-line/80 px-2">
                {panel.rows.length ? (
                  panel.rows.slice(0, 5).map((asset) => <CoinRow key={asset.id} asset={asset} />)
                ) : (
                  <div className="space-y-2 py-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
                )}
              </div>
            </div>
          ))}
        </div>
        {marketGlobal ? (
          <div className="mt-5 grid grid-cols-2 divide-x divide-line border-y border-line sm:grid-cols-4">
            {[
              { label: "Total market cap", value: money(marketGlobal.total_market_cap_usd, { compact: true }) },
              { label: "24h volume", value: money(marketGlobal.total_volume_usd, { compact: true }) },
              { label: "BTC dominance", value: `${Number(marketGlobal.btc_dominance || 0).toFixed(1)}%` },
              { label: "Fear & greed", value: marketGlobal.fear_greed?.sentiment ? String(marketGlobal.fear_greed.sentiment).replace(/_/g, " ") : "—" },
            ].map((item, index) => (
              <div key={item.label} className={cn("px-4 py-3", index === 0 && "pl-0")}>
                <p className="rule-label">{item.label}</p>
                <p className="mono mt-1 text-sm font-semibold capitalize">{item.value}</p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Virtual investing */}
      <section className="shell pb-16 sm:pb-20">
        <div className="border border-line bg-surface">
          <div className="grid lg:grid-cols-2">
            <div className="border-b border-line p-6 sm:p-9 lg:border-b-0 lg:border-r">
              <Badge tone="warning">A competition, not an investment</Badge>
              <h2 className="mt-4 font-display text-3xl font-semibold leading-tight sm:text-4xl">
                Virtual capital.<br /><span className="serif-italic text-action-600 dark:text-electric">Real competition.</span>
              </h2>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
                CoinLeague never asks you to deposit, buy or transfer real cryptocurrency. Every portfolio uses
                virtual USDC supplied by the platform. Demo leagues use simulated fees and prizes; paid leagues
                escrow test USDC on Solana Devnet through an Anchor program. Devnet tokens are not money.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-5">
                {[
                  { icon: ShieldCheck, label: "No deposits" },
                  { icon: Wallet, label: "No wallet required" },
                  { icon: Coins, label: "Virtual $10,000 budgets" },
                  { icon: Target, label: "Pure percentage returns" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-2 text-[11px] font-semibold">
                    <item.icon className="h-3.5 w-3.5 text-brand-700 dark:text-brand-300" /> {item.label}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex flex-col justify-center p-6 sm:p-9">
              <p className="eyebrow">What you actually win</p>
              <h3 className="mt-2 font-display text-2xl font-semibold">Rankings, trophies and bragging rights.</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Demo prize pools are simulated credits, clearly labelled throughout the product.
                In Devnet USDC leagues, entry fees sit in an Anchor escrow vault and winners claim real
                Devnet token transfers after settlement — with a 5% platform fee and no real monetary value.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link to="/demo"><Button icon={<Sparkles className="h-4 w-4" />}>Explore the demo</Button></Link>
                <Link to="/rules"><Button variant="outline">How scoring works</Button></Link>
              </div>
              {!isAuthenticated ? (
                <button onClick={openAuth} className="mt-4 self-start border-b border-ink/30 pb-0.5 text-[11px] font-semibold text-muted transition hover:border-ink hover:text-ink dark:border-[#f1ebdd]/30 dark:hover:border-[#f1ebdd] dark:hover:text-[#f1ebdd]">
                  Jump straight in with a demo account →
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="shell pb-16">
        <div className="relative overflow-hidden border border-line bg-ink px-6 py-12 text-[#f7f3e9] dark:bg-[#1b2015] dark:text-[#e8e2d4] sm:px-10 sm:py-16">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full border border-current opacity-[0.08]" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full border border-current opacity-[0.06]" />
          <div className="relative max-w-2xl">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.2em] opacity-50">Draft day is open</p>
            <h2 className="mt-3 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-5xl">
              The market is your<br /><span className="serif-italic text-electric">playing field.</span>
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed opacity-65">
              Join a public league in under a minute, or build a private competition with your own rules.
            </p>
            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
              <Link to="/leagues"><Button variant="gold" size="lg" icon={<Swords className="h-4 w-4" />}>Find your league</Button></Link>
              <Link to="/create">
                <Button size="lg" variant="outline" className="w-full border-current/30 bg-transparent text-current hover:bg-current/10 sm:w-auto" icon={<Sparkles className="h-4 w-4" />}>
                  Create your own
                </Button>
              </Link>
            </div>
            <p className="mt-6 font-mono text-[8px] uppercase tracking-[0.14em] opacity-40">
              Demo data refreshed {relativeTime(demo.data?.server_time)} · Data by CoinGecko API · Devnet only
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
