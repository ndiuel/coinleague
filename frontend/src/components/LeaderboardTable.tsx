import { ChevronRight, Crown, Medal, Trophy } from "lucide-react";
import type { LeaderboardRow } from "../lib/types";
import { cn, money, pct, signedMoney } from "../lib/utils";
import { Avatar, Badge, Movement } from "./ui";

const RANK_STYLES = [
  "bg-gold/20 text-amber-700 ring-gold/30 dark:text-gold",
  "bg-slate-300/25 text-slate-600 ring-slate-400/30 dark:text-slate-300",
  "bg-orange-400/15 text-orange-700 ring-orange-400/30 dark:text-orange-300",
];

export function RankBadge({ position }: { position: number }) {
  if (position <= 3) {
    const Icon = position === 1 ? Crown : position === 2 ? Medal : Trophy;
    return (
      <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-full ring-1", RANK_STYLES[position - 1])}>
        <Icon className="h-4 w-4" />
      </span>
    );
  }
  return <span className="mono inline-flex h-8 w-8 items-center justify-center text-sm font-bold text-muted">{position}</span>;
}

export function LeaderboardTable({
  rows,
  currentUserId,
  onRowClick,
  showPrize = false,
  compact = false,
  status,
}: {
  rows: LeaderboardRow[];
  currentUserId?: string | null;
  onRowClick?: (row: LeaderboardRow) => void;
  showPrize?: boolean;
  compact?: boolean;
  status?: string;
}) {
  if (!rows.length) {
    return <div className="rounded-xl border border-dashed border-line px-5 py-10 text-center text-sm text-muted">No participants yet.</div>;
  }
  return (
    <div>
      {/* Desktop */}
      <div className="hidden md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-muted">
              <th className="w-16 py-2.5 pl-3">Rank</th>
              <th className="py-2.5">Player</th>
              <th className="py-2.5 text-right">Portfolio</th>
              <th className="py-2.5 text-right">Return</th>
              {!compact ? <th className="py-2.5 text-right">P/L</th> : null}
              {showPrize ? <th className="py-2.5 pr-3 text-right">Prize</th> : <th className="py-2.5 pr-3 text-right">Move</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const isMe = currentUserId && row.user.id === currentUserId;
              return (
                <tr
                  key={row.participant_id}
                  onClick={() => onRowClick?.(row)}
                  className={cn(
                    "table-row animate-fade-in",
                    onRowClick && "cursor-pointer",
                    isMe && "bg-brand-500/[0.06]",
                  )}
                  style={{ animationDelay: `${Math.min(index * 25, 300)}ms` }}
                >
                  <td className="py-3 pl-3">
                    <div className="flex items-center gap-1.5">
                      <RankBadge position={row.position} />
                      <Movement value={row.movement} compact />
                    </div>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={row.user.display_name} color={row.user.avatar_color} size="sm" isDemo={row.is_demo} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[13px] font-bold">{row.user.display_name}</p>
                          {isMe ? <Badge tone="info">You</Badge> : null}
                          {row.is_demo ? <span className="rounded bg-gold/15 px-1 text-[8px] font-bold uppercase text-amber-700 dark:text-gold">Demo</span> : null}
                        </div>
                        <p className="truncate text-[10px] text-muted">
                          @{row.user.handle} · {row.portfolio.asset_count} assets
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="mono py-3 text-right text-[13px] font-semibold">{money(row.value, { digits: 2 })}</td>
                  <td className={cn("mono py-3 text-right text-[13px] font-bold", row.return_pct >= 0 ? "metric-up" : "metric-down")}>
                    {pct(row.return_pct)}
                    {row.penalty_pct > 0 ? <span className="ml-1 text-[9px] font-semibold text-amber-600">−{row.penalty_pct.toFixed(2)}</span> : null}
                  </td>
                  {!compact ? (
                    <td className={cn("mono py-3 text-right text-[12px]", row.profit >= 0 ? "metric-up" : "metric-down")}>
                      {signedMoney(row.profit)}
                    </td>
                  ) : null}
                  {showPrize ? (
                    <td className="mono py-3 pr-3 text-right text-[13px] font-bold">
                      {row.prize_usd > 0 ? money(row.prize_usd) : <span className="text-muted">—</span>}
                    </td>
                  ) : (
                    <td className="py-3 pr-3 text-right">
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-muted">
                        {row.position_change === "up" ? "Up" : row.position_change === "down" ? "Down" : row.position_change === "new" ? "New" : "—"}
                        {onRowClick ? <ChevronRight className="h-3.5 w-3.5" /> : null}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="space-y-2 md:hidden">
        {rows.map((row) => {
          const isMe = currentUserId && row.user.id === currentUserId;
          return (
            <button
              key={row.participant_id}
              onClick={() => onRowClick?.(row)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface p-2.5 text-left transition",
                onRowClick && "active:bg-elevated",
                isMe && "border-brand-500/30 bg-brand-500/[0.05]",
              )}
            >
              <RankBadge position={row.position} />
              <Avatar name={row.user.display_name} color={row.user.avatar_color} size="sm" isDemo={row.is_demo} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="truncate text-xs font-bold">{row.user.display_name}</p>
                  {isMe ? <span className="rounded bg-brand-500/10 px-1 text-[8px] font-bold uppercase text-brand-600">You</span> : null}
                </div>
                <p className="text-[10px] text-muted">{row.portfolio.asset_count} assets · {money(row.value, { digits: 0 })}</p>
              </div>
              <div className="text-right">
                <p className={cn("mono text-xs font-bold", row.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.return_pct)}</p>
                <div className="flex items-center justify-end gap-1">
                  <Movement value={row.movement} compact />
                  {showPrize ? <span className="text-[9px] font-semibold text-muted">{row.prize_usd > 0 ? money(row.prize_usd, { digits: 0 }) : ""}</span> : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {status === "live" ? (
        <p className="mt-3 px-1 text-[10px] leading-relaxed text-muted">
          Rankings update with the latest CoinGecko prices. Ties break by earlier portfolio submission, then handle.
        </p>
      ) : null}
    </div>
  );
}

export function Podium({ rows }: { rows: LeaderboardRow[] }) {
  const top = rows.slice(0, 3);
  if (!top.length) return null;
  const order = [top[1], top[0], top[2]].filter(Boolean);
  return (
    <div className="grid grid-cols-3 items-end gap-2 sm:gap-4">
      {order.map((row) => {
        const isFirst = row.position === 1;
        return (
          <div
            key={row.participant_id}
            className={cn(
              "relative flex flex-col items-center rounded-2xl border px-2 pb-4 pt-5 text-center",
              isFirst
                ? "border-gold/40 bg-gradient-to-b from-gold/15 to-transparent shadow-[0_18px_40px_-24px_rgb(245_184_75/0.8)]"
                : "border-line bg-surface",
            )}
          >
            {isFirst ? <Crown className="absolute -top-4 h-7 w-7 text-gold drop-shadow" /> : null}
            <div className="relative">
              <Avatar name={row.user.display_name} color={row.user.avatar_color} size={isFirst ? "xl" : "lg"} isDemo={row.is_demo} />
              <span className={cn("absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[9px] font-black", isFirst ? "bg-gold text-[#2a1c00]" : "bg-navy text-white")}>
                #{row.position}
              </span>
            </div>
            <p className="mt-3 w-full truncate text-xs font-bold sm:text-sm">{row.user.display_name}</p>
            <p className={cn("mono mt-0.5 text-sm font-bold sm:text-base", row.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.return_pct)}</p>
            <p className="mono text-[10px] text-muted">{money(row.value, { digits: 0 })}</p>
            {row.prize_usd > 0 ? <span className="mt-1.5 rounded-full bg-gold/15 px-2 py-0.5 text-[9px] font-bold text-amber-700 dark:text-gold">{money(row.prize_usd)}</span> : null}
          </div>
        );
      })}
    </div>
  );
}
