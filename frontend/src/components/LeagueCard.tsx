import { Link } from "react-router-dom";
import { ArrowUpRight, Coins, Timer, Trophy, Users } from "lucide-react";
import type { LeagueSummary } from "../lib/types";
import { cn, countdownLabel, money, plural } from "../lib/utils";
import { AvatarPile, CategoryBadge, Countdown, ProgressBar, StatusBadge } from "./ui";

const THEME_ACCENT: Record<string, string> = {
  blue: "border-t-action-600",
  violet: "border-t-plum",
  teal: "border-t-sage",
  amber: "border-t-ochre",
  rose: "border-t-coral",
  green: "border-t-brand-600",
  indigo: "border-t-action-500",
  orange: "border-t-coral",
  sky: "border-t-[#3b82a0]",
};

export function LeagueCard({ league, className, compact = false }: { league: LeagueSummary; className?: string; compact?: boolean }) {
  const isLive = league.status === "live";
  const isOpen = league.status === "open";
  const fill = Math.min(100, (league.participant_count / Math.max(1, league.max_participants)) * 100);
  const timeTarget = isLive ? league.end_at : league.start_at;
  const timeLabel = isLive ? "Ends in" : isOpen ? "Starts in" : "Settled";
  return (
    <Link
      to={`/leagues/${league.id}`}
      className={cn(
        "card card-hover group flex flex-col overflow-hidden border-t-[4px]",
        THEME_ACCENT[league.theme] || THEME_ACCENT.blue,
        className,
      )}
    >
      <div className="relative border-b border-line p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <CategoryBadge category={league.category} theme={league.theme} short={league.category_short} />
            {league.is_demo ? <span className="border border-ink/20 bg-electric px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-[0.1em] text-[#3f3a12]">Demo</span> : null}
          </div>
          <StatusBadge phase={league.phase} status={league.status} />
        </div>
        <h3 className="mt-3 font-display text-[22px] font-bold leading-snug tracking-[-0.02em] transition group-hover:text-action-600 dark:group-hover:text-electric">
          {league.name}
        </h3>
        {!compact ? (
          <p className="mt-1.5 line-clamp-2 min-h-[2.4rem] text-[11px] leading-relaxed text-muted">
            {league.description}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line/80 pt-2.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted">
          <span className="inline-flex items-center gap-1">
            <Trophy className="h-3 w-3" />
            {league.prize_pool_usd > 0 ? `${money(league.prize_pool_usd)} pool` : "Glory only"}
          </span>
          <span className="inline-flex items-center gap-1">
            <Coins className="h-3 w-3" />
            {league.entry_fee_usd > 0 ? `${money(league.entry_fee_usd)} ${league.entry_fee_mode === "devnet" ? "Devnet USDC" : "simulated"}` : "Free entry"}
          </span>
          <span className="inline-flex items-center gap-1">
            <Timer className="h-3 w-3" />
            {Math.round(league.duration_hours / 24) || 1}d
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="rule-label">{timeLabel}</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <Countdown target={timeTarget} className="text-[12px] font-semibold" />
              {isLive ? <span className="h-1 w-1 animate-pulse rounded-full bg-brand-600" /> : null}
            </div>
          </div>
          <div className="text-right">
            <p className="rule-label">Players</p>
            <p className="mono mt-0.5 text-[12px] font-semibold">
              {league.participant_count}<span className="text-muted">/{league.max_participants}</span>
            </p>
          </div>
        </div>
        <div>
          <ProgressBar value={fill} tone={isLive ? "success" : "brand"} className="h-1" />
          <div className="mt-2.5 flex items-center justify-between gap-2">
            {league.avatar_pile.length ? (
              <AvatarPile participants={league.avatar_pile} max={4} />
            ) : (
              <span className="text-[10px] font-medium text-muted">Be the first to join</span>
            )}
            <span className="inline-flex items-center gap-1 border-b border-transparent text-[10px] font-bold text-action-600 transition group-hover:border-action-600 dark:text-electric dark:group-hover:border-electric">
              {league.is_member ? "Open league" : isOpen ? "Join league" : "View"}
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

export function LeagueRow({ league }: { league: LeagueSummary }) {
  return (
    <Link to={`/leagues/${league.id}`} className="card card-hover flex items-center gap-3 p-3.5 sm:gap-4 sm:p-4">
      <div className="hidden sm:block">
        <CategoryBadge category={league.category} theme={league.theme} short={league.category_short} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate font-display text-[15px] font-semibold">{league.name}</p>
          <StatusBadge phase={league.phase} status={league.status} />
          {league.is_demo ? <span className="border border-ink/20 bg-electric px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-[0.1em] text-[#3f3a12]">Demo</span> : null}
        </div>
        <p className="mt-0.5 truncate text-[10px] text-muted">
          {league.category_label} · {plural(league.participant_count, "player")} · {league.prize_pool_usd > 0 ? `${money(league.prize_pool_usd)} ${league.entry_fee_mode === "devnet" ? "Devnet USDC pool" : "simulated pool"}` : "Glory only"}
        </p>
      </div>
      {league.my_stats ? (
        <div className="hidden text-right sm:block">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Your return</p>
          <p className={cn("mono text-sm font-bold", league.my_stats.return_pct >= 0 ? "metric-up" : "metric-down")}>
            {league.my_stats.return_pct > 0 ? "+" : ""}{league.my_stats.return_pct.toFixed(2)}%
          </p>
        </div>
      ) : null}
      <div className="text-right">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">
          {league.status === "live" ? "Ends" : league.status === "open" ? "Starts" : "Settled"}
        </p>
        <p className="text-xs font-bold">{league.status === "completed" ? "Final" : countdownLabel(league.status === "live" ? league.end_at : league.start_at)}</p>
      </div>
      <ArrowUpRight className="h-4 w-4 shrink-0 text-muted" />
    </Link>
  );
}
