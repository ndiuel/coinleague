import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Crown, Info, Medal, Plus, Sparkles, Trophy } from "lucide-react";
import { api } from "../lib/api";
import type { GlobalLeaderboard as GlobalBoard } from "../lib/types";
import { useSession } from "../lib/session";
import { cn, money, pct } from "../lib/utils";
import { Avatar, Badge, Button, Card, EmptyState, LoadingPage, SectionHeading, Tabs } from "../components/ui";

const RANK_STYLE = [
  "border-gold/40 bg-gradient-to-b from-gold/20 to-transparent",
  "border-line bg-surface",
  "border-orange-400/30 bg-gradient-to-b from-orange-400/10 to-transparent",
];

export function GlobalLeaderboard() {
  const [period, setPeriod] = useState("all");
  const { session } = useSession();
  const query = useQuery<GlobalBoard>({
    queryKey: ["global-leaderboard", period],
    queryFn: () => api(`/api/leaderboard/global?period=${period}`),
    staleTime: 30_000,
  });

  const rows = query.data?.rows || [];
  const top = rows.slice(0, 3);

  return (
    <div className="shell py-7 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="eyebrow">Hall of fame</p>
            <Badge tone="gold">Settled leagues only</Badge>
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Global leaderboard</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            The sharpest portfolio builders across every CoinLeague competition.
            Demo players are clearly labelled.
          </p>
        </div>
        <div className="flex gap-2">
          <Tabs
            tabs={[{ value: "all", label: "All time" }, { value: "week", label: "This week" }]}
            value={period}
            onChange={setPeriod}
          />
          <Link to="/create"><Button icon={<Plus className="h-4 w-4" />}>Create league</Button></Link>
        </div>
      </div>

      {query.isLoading ? (
        <LoadingPage label="Loading leaderboard" />
      ) : query.isError ? (
        <div className="mt-8">
          <EmptyState icon={<Trophy className="h-5 w-5" />} title="Leaderboard unavailable" description={(query.error as any)?.message} action={<Button onClick={() => query.refetch()}>Retry</Button>} />
        </div>
      ) : !rows.length ? (
        <div className="mt-8">
          <EmptyState
            icon={<Trophy className="h-5 w-5" />}
            title={period === "week" ? "No leagues settled this week" : "No settled leagues yet"}
            description="The global table fills up when competitions finish. Join a live league or explore the finished demo cup."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link to="/leagues"><Button>Browse leagues</Button></Link>
                <Link to="/demo"><Button variant="outline" icon={<Sparkles className="h-4 w-4" />}>Explore demo</Button></Link>
              </div>
            }
          />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {[top[1], top[0], top[2]].filter(Boolean).map((row) => {
              const isFirst = row.position === 1;
              return (
                <Card key={row.user.id} className={cn("relative flex flex-col items-center p-5 text-center", isFirst ? RANK_STYLE[0] : row.position === 2 ? RANK_STYLE[1] : RANK_STYLE[2], isFirst && "sm:-mt-3 sm:pb-7")}>
                  {isFirst ? <Crown className="absolute -top-4 h-7 w-7 text-gold" /> : null}
                  <div className="relative">
                    <Avatar name={row.user.display_name} color={row.user.avatar_color} size={isFirst ? "xl" : "lg"} isDemo={row.is_demo} />
                    <span className={cn("absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[9px] font-black", isFirst ? "bg-gold text-[#2a1c00]" : "bg-navy text-white")}>
                      #{row.position}
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-bold">{row.user.display_name}</p>
                  <p className="text-[10px] text-muted">@{row.user.handle}</p>
                  <p className={cn("mono mt-2 text-xl font-bold", row.avg_return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.avg_return_pct)}</p>
                  <p className="text-[10px] text-muted">avg across {row.leagues} league{row.leagues === 1 ? "" : "s"}</p>
                  <div className="mt-2 flex gap-1.5">
                    {row.is_demo ? <Badge tone="gold">Demo</Badge> : null}
                    {row.wins > 0 ? <Badge tone="gold">{row.wins} win{row.wins === 1 ? "" : "s"}</Badge> : null}
                  </div>
                </Card>
              );
            })}
          </div>

          <Card className="mt-5 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 className="text-sm font-bold">{period === "week" ? "This week's table" : "All-time table"}</h2>
                <p className="text-[10px] text-muted">{query.data?.leagues_counted} settled league{query.data?.leagues_counted === 1 ? "" : "s"} counted</p>
              </div>
              <Badge tone="neutral">{rows.length} players</Badge>
            </div>
            <div className="hidden md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-muted">
                    <th className="w-16 py-2.5 pl-4">Rank</th>
                    <th className="py-2.5">Player</th>
                    <th className="py-2.5 text-right">Leagues</th>
                    <th className="py-2.5 text-right">Avg return</th>
                    <th className="py-2.5 text-right">Best</th>
                    <th className="py-2.5 text-right">Wins</th>
                    <th className="py-2.5 pr-4 text-right">Prizes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const isMe = session?.user?.id === row.user.id;
                    return (
                      <tr key={row.user.id} className={cn("table-row", isMe && "bg-brand-500/[0.06]")}>
                        <td className="py-3 pl-4">
                          <span className={cn("mono inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold", row.position === 1 ? "bg-gold/20 text-amber-700 dark:text-gold" : row.position === 2 ? "bg-slate-300/25 text-slate-600 dark:text-slate-300" : row.position === 3 ? "bg-orange-400/15 text-orange-700 dark:text-orange-300" : "text-muted")}>
                            {row.position}
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={row.user.display_name} color={row.user.avatar_color} size="sm" isDemo={row.is_demo} />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <p className="text-[13px] font-bold">{row.user.display_name}</p>
                                {isMe ? <Badge tone="info">You</Badge> : null}
                                {row.is_demo ? <span className="rounded bg-gold/15 px-1 text-[8px] font-bold uppercase text-amber-700 dark:text-gold">Demo</span> : null}
                              </div>
                              <p className="text-[10px] text-muted">@{row.user.handle}</p>
                            </div>
                          </div>
                        </td>
                        <td className="mono py-3 text-right text-xs font-semibold">{row.leagues}</td>
                        <td className={cn("mono py-3 text-right text-[13px] font-bold", row.avg_return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.avg_return_pct)}</td>
                        <td className={cn("mono py-3 text-right text-xs", row.best_return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.best_return_pct)}</td>
                        <td className="py-3 text-right"><span className="chip">{row.wins}</span></td>
                        <td className="mono py-3 pr-4 text-right text-xs font-semibold">{row.prize_usd > 0 ? money(row.prize_usd) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2 p-3 md:hidden">
              {rows.map((row) => (
                <div key={row.user.id} className={cn("flex items-center gap-2.5 rounded-xl border border-line p-2.5", session?.user?.id === row.user.id && "border-brand-500/30 bg-brand-500/[0.05]")}>
                  <span className="mono w-5 text-[11px] font-bold text-muted">{row.position}</span>
                  <Avatar name={row.user.display_name} color={row.user.avatar_color} size="sm" isDemo={row.is_demo} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">{row.user.display_name}</p>
                    <p className="text-[9px] text-muted">{row.leagues} leagues · {row.wins} wins</p>
                  </div>
                  <div className="text-right">
                    <p className={cn("mono text-xs font-bold", row.avg_return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.avg_return_pct)}</p>
                    <p className="mono text-[9px] text-muted">{money(row.prize_usd, { digits: 0 })}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="mt-5 flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-[10px] leading-relaxed text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {query.data?.scoring}
          </div>
        </>
      )}
    </div>
  );
}
