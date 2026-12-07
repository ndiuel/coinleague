import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  CircleDollarSign,
  Compass,
  Gauge,
  Plus,
  Sparkles,
  Target,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import type { DashboardPayload, LeaderboardRow } from "../lib/types";
import { cn, countdownLabel, money, pct, relativeTime } from "../lib/utils";
import { LeagueCard, LeagueRow } from "../components/LeagueCard";
import { MarketFreshness } from "../components/MarketBits";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CategoryBadge,
  Countdown,
  EmptyState,
  LoadingPage,
  Metric,
  ProgressBar,
  Skeleton,
  StatusBadge,
} from "../components/ui";

export function Dashboard() {
  const { session, isAuthenticated, isDemo, openAuth } = useSession();
  const dashboard = useQuery<DashboardPayload>({
    queryKey: ["dashboard"],
    queryFn: () => api("/api/dashboard"),
    enabled: isAuthenticated,
    staleTime: 20_000,
  });

  if (!isAuthenticated) {
    return (
      <div className="shell py-16">
        <div className="mx-auto max-w-2xl text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-300">
            <Gauge className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight">Your command centre</h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            Track your leagues, portfolios and global rank. Sign in with a demo account or Phantom wallet to get started.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button size="lg" onClick={openAuth} icon={<Sparkles className="h-4 w-4" />}>Explore in demo mode</Button>
            <Link to="/leagues"><Button size="lg" variant="outline">Browse leagues</Button></Link>
          </div>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {[
              { icon: Target, title: "Build portfolios", text: "Virtual budgets, real prices." },
              { icon: Trophy, title: "Compete", text: "Public and private leagues." },
              { icon: ShieldCheckIcon, title: "No real money", text: "Simulated fees and prizes." },
            ].map((item) => (
              <div key={item.title} className="rounded-2xl border border-line bg-surface p-4 text-left">
                <item.icon className="h-4 w-4 text-brand-600 dark:text-brand-300" />
                <p className="mt-2 text-xs font-bold">{item.title}</p>
                <p className="mt-0.5 text-[10px] text-muted">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (dashboard.isLoading) return <LoadingPage label="Loading your dashboard" />;
  if (dashboard.isError || !dashboard.data) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Gauge className="h-5 w-5" />}
          title="Dashboard unavailable"
          description={(dashboard.error as any)?.message || "Try refreshing the page."}
          action={<Button onClick={() => dashboard.refetch()}>Retry</Button>}
        />
      </div>
    );
  }

  const data = dashboard.data;
  const user = data.user;
  const summary = data.summary;
  const active = data.leagues.filter((l) => l.status === "live");
  const open = data.leagues.filter((l) => l.status === "open");
  const completed = data.leagues.filter((l) => l.status === "completed");
  const needsPortfolio = data.leagues.filter((l) => l.my_stats?.needs_portfolio);
  const hasLeagues = data.leagues.length > 0;

  return (
    <div className="shell py-7 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">Your dashboard</p>
            {isDemo ? <Badge tone="gold">Demo account</Badge> : <Badge tone="success">Wallet verified</Badge>}
            {summary.global_rank ? <Badge tone="info">Global #{summary.global_rank}</Badge> : null}
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Welcome back, {user.display_name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {active.length ? `${active.length} live league${active.length === 1 ? "" : "s"} · ${money(summary.active_portfolio_value)} virtual at work` : "No live leagues yet. Your next competition is waiting."}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/create"><Button icon={<Plus className="h-4 w-4" />}>Create league</Button></Link>
          <Link to="/leagues"><Button variant="outline" icon={<Compass className="h-4 w-4" />}>Discover</Button></Link>
        </div>
      </div>

      {/* Summary */}
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Global rank",
            value: summary.global_rank ? `#${summary.global_rank}` : "Unranked",
            hint: summary.global_rank ? `${pct(summary.global_avg_return_pct)} average` : "Finish a league to rank",
            icon: Trophy,
            tone: "gold",
          },
          {
            label: "Active return",
            value: pct(summary.avg_active_return_pct),
            hint: `${summary.active_leagues} live league${summary.active_leagues === 1 ? "" : "s"}`,
            icon: Gauge,
            tone: summary.avg_active_return_pct >= 0 ? "up" : "down",
          },
          {
            label: "Active value",
            value: money(summary.active_portfolio_value, { digits: 0 }),
            hint: `${summary.portfolios_submitted} portfolios submitted`,
            icon: CircleDollarSign,
            tone: "default",
          },
          {
            label: "Simulated prizes",
            value: money(summary.total_prizes_usd),
            hint: "Demo credits only",
            icon: Sparkles,
            tone: "default",
          },
        ].map((stat) => (
          <Card key={stat.label} className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{stat.label}</p>
              <stat.icon className={cn("h-4 w-4", stat.tone === "gold" ? "text-ochre" : stat.tone === "up" ? "text-brand-700 dark:text-brand-300" : stat.tone === "down" ? "text-copper" : "text-muted")} />
            </div>
            <p className={cn("mono mt-1.5 text-xl font-bold sm:text-2xl", stat.tone === "up" && "metric-up", stat.tone === "down" && "metric-down")}>{stat.value}</p>
            <p className="mt-0.5 text-[10px] text-muted">{stat.hint}</p>
          </Card>
        ))}
      </div>

      {needsPortfolio.length ? (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Target className="mt-0.5 h-5 w-5 text-amber-600" />
            <div>
              <p className="text-sm font-bold text-amber-900 dark:text-amber-100">You haven't drafted a portfolio yet</p>
              <p className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-200/70">
                {needsPortfolio.map((l) => l.name).join(", ")} will start without one, leaving you at 0% return.
              </p>
            </div>
          </div>
          <Link to={`/leagues/${needsPortfolio[0].id}/portfolio`}>
            <Button size="sm" variant="gold">Build portfolio</Button>
          </Link>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {!hasLeagues ? (
            <Card className="p-6">
              <div className="mx-auto max-w-md text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-300">
                  <Users className="h-5 w-5" />
                </div>
                <h2 className="mt-3 text-lg font-bold">Your first league awaits</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">
                  Join a demo competition with one click, or browse public leagues. You can always create your own.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link to="/demo"><Button icon={<Sparkles className="h-4 w-4" />}>Explore demo leagues</Button></Link>
                  <Link to="/leagues"><Button variant="outline">Browse public leagues</Button></Link>
                </div>
              </div>
            </Card>
          ) : null}

          {active.length ? (
            <Card className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">Live leagues</h2>
                  <p className="text-[11px] text-muted">Your portfolios are in play.</p>
                </div>
                <Badge tone="success" dot>{active.length} live</Badge>
              </div>
              <div className="mt-3 space-y-2.5">
                {active.map((league) => (
                  <Link
                    key={league.id}
                    to={`/leagues/${league.id}`}
                    className="flex items-center gap-3 rounded-xl border border-line p-3 transition hover:border-brand-400/40 hover:bg-elevated/50"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-300">
                      <Trophy className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-bold">{league.name}</p>
                        <StatusBadge phase={league.phase} status={league.status} />
                        {league.is_demo ? <span className="rounded bg-gold/15 px-1 text-[8px] font-bold uppercase text-amber-700 dark:text-gold">Demo</span> : null}
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">
                        {league.my_stats?.rank ? `Rank #${league.my_stats.rank}` : "Unranked"} · {league.my_stats?.asset_count || 0} assets · ends {countdownLabel(league.end_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={cn("mono text-sm font-bold", (league.my_stats?.return_pct || 0) >= 0 ? "metric-up" : "metric-down")}>
                        {pct(league.my_stats?.return_pct || 0)}
                      </p>
                      <p className="mono text-[10px] text-muted">{money(league.my_stats?.value || league.starting_capital, { digits: 0 })}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted" />
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}

          {open.length ? (
            <Card className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">Open leagues</h2>
                  <p className="text-[11px] text-muted">Kick-off is coming. Submit before it's too late.</p>
                </div>
                <Badge tone="info">{open.length}</Badge>
              </div>
              <div className="mt-3 space-y-2.5">
                {open.map((league) => (
                  <div key={league.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
                    <CategoryBadge category={league.category} theme={league.theme} short={league.category_short} />
                    <div className="min-w-0 flex-1">
                      <Link to={`/leagues/${league.id}`} className="truncate text-xs font-bold hover:underline">{league.name}</Link>
                      <p className="mt-0.5 text-[10px] text-muted">
                        Starts {relativeTime(league.start_at)} · {league.participant_count}/{league.max_participants} players
                      </p>
                    </div>
                    {league.my_stats?.portfolio_submitted ? <Badge tone="success">Portfolio in</Badge> : <Badge tone="warning">No portfolio</Badge>}
                    <Link to={`/leagues/${league.id}/portfolio`}>
                      <Button size="sm" variant={league.my_stats?.portfolio_submitted ? "outline" : "primary"}>
                        {league.my_stats?.portfolio_submitted ? "Edit" : "Draft"}
                      </Button>
                    </Link>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {completed.length ? (
            <Card className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Recent results</h2>
                <Badge tone="neutral">{completed.length} completed</Badge>
              </div>
              <div className="mt-3 space-y-2">
                {completed.slice(0, 4).map((league) => (
                  <Link key={league.id} to={`/leagues/${league.id}`} className="flex items-center gap-3 rounded-xl border border-line/60 px-3 py-2.5 transition hover:bg-elevated/50">
                    <span className="mono flex h-7 w-7 items-center justify-center rounded-full bg-elevated text-[10px] font-bold text-muted">
                      {league.my_stats?.rank ? `#${league.my_stats.rank}` : "—"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold">{league.name}</p>
                      <p className="text-[10px] text-muted">Settled {relativeTime(league.settled_at)}</p>
                    </div>
                    <p className={cn("mono text-xs font-bold", (league.my_stats?.return_pct || 0) >= 0 ? "metric-up" : "metric-down")}>{pct(league.my_stats?.return_pct || 0)}</p>
                    <p className="mono hidden w-20 text-right text-[10px] text-muted sm:block">{money(league.my_stats?.prize_usd || 0)}</p>
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}

          {data.recommended.length ? (
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-bold">Recommended for you</h2>
                <Link to="/leagues" className="text-[11px] font-bold text-brand-600 hover:underline dark:text-brand-300">View all</Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.recommended.map((league) => <LeagueCard key={league.id} league={league} compact />)}
              </div>
            </div>
          ) : null}
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Global top 5</h3>
              <Link to="/leaderboard" className="text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">Full board</Link>
            </div>
            <div className="mt-3 space-y-2">
              {data.global_leaderboard.map((row) => (
                <div key={row.user.id} className="flex items-center gap-2">
                  <span className="mono w-4 text-[10px] font-bold text-muted">{row.position}</span>
                  <Avatar name={row.user.display_name} color={row.user.avatar_color} size="xs" isDemo={row.is_demo} />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{row.user.display_name}</span>
                  <span className={cn("mono text-[10px] font-bold", row.avg_return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.avg_return_pct)}</span>
                </div>
              ))}
              {!data.global_leaderboard.length ? <p className="text-[11px] text-muted">No settled leagues yet.</p> : null}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Activity</h3>
              <span className="text-[10px] text-muted">{data.activities.length}</span>
            </div>
            <div className="mt-3 space-y-3">
              {data.activities.slice(0, 6).map((activity) => (
                <div key={activity.id} className="flex gap-2.5">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium leading-relaxed">{activity.message}</p>
                    <p className="mt-0.5 text-[9px] text-muted">{relativeTime(activity.created_at)}</p>
                  </div>
                </div>
              ))}
              {!data.activities.length ? <p className="text-[11px] text-muted">Nothing yet. Join a league to get started.</p> : null}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-mint" />
              <h3 className="text-sm font-bold">Wallet & receipts</h3>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              {isDemo
                ? "You're in demo mode. Connect Phantom to add verifiable Devnet receipts, or keep exploring without a wallet."
                : "Your wallet is verified. Participation and prize receipts are stored with confirmed Devnet signatures."}
            </p>
            <Link to="/wallet" className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">
              Open wallet <ArrowRight className="h-3 w-3" />
            </Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ShieldCheckIcon(props: any) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
