import { AlertTriangle, CheckCircle2, Database, Lock } from "lucide-react";
import type { MarketAsset } from "../lib/types";
import { cn, money, pct, relativeTime } from "../lib/utils";
import { CoinLogo, PriceChange, Sparkline } from "./ui";

export function PriceTicker({ assets }: { assets: MarketAsset[] }) {
  const list = assets.filter((a) => a.price > 0).slice(0, 10);
  if (!list.length) return null;
  const doubled = [...list, ...list];
  return (
    <div className="ticker-mask overflow-hidden border-y border-ink bg-ink text-[#f5f1e4] dark:border-[#3b402e] dark:bg-[#171711]">
      <div className="flex w-max animate-ticker items-center">
        {doubled.map((asset, index) => (
          <div key={`${asset.id}-${index}`} className="flex items-center gap-2 border-r border-white/10 px-4 py-2.5">
            <CoinLogo src={asset.image} symbol={asset.symbol} size={18} />
            <span className="text-[11px] font-bold">{asset.symbol}</span>
            <span className="mono text-[11px] text-white/55">{money(asset.price, { digits: asset.price < 1 ? 4 : 2 })}</span>
            <span className={cn("mono text-[10px] font-bold", asset.change_24h >= 0 ? "text-electric" : "text-[#ff8a6b]")}>
              {pct(asset.change_24h)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MarketFreshness({
  market,
  className,
  compact = false,
  locked = false,
}: {
  market?: { as_of?: string | null; stale: boolean; source?: string; asset_count?: number } | null;
  className?: string;
  compact?: boolean;
  locked?: boolean;
}) {
  if (locked) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[10px] font-semibold text-muted",
          className,
        )}
        title="Settlement prices are locked; this competition is final."
      >
        <Lock className="h-3 w-3" />
        Prices locked
      </span>
    );
  }
  if (!market) return null;
  const isStale = market.stale;
  const Icon = isStale ? AlertTriangle : CheckCircle2;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold",
        isStale
          ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        className,
      )}
      title={isStale ? "CoinGecko data is cached and older than the safety window." : "Live CoinGecko market data."}
    >
      <Icon className="h-3 w-3" />
      {isStale ? "Cached prices" : "Live prices"}
      <span className="font-normal opacity-70">
        {market.as_of ? `· ${relativeTime(market.as_of)}` : ""}
      </span>
    </span>
  );
}

export function CoinRow({
  asset,
  onAdd,
  added,
  right,
  onClick,
}: {
  asset: MarketAsset;
  onAdd?: () => void;
  added?: boolean;
  right?: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 transition",
        onClick && "cursor-pointer hover:border-line hover:bg-elevated",
      )}
      onClick={onClick}
    >
      <CoinLogo src={asset.image} symbol={asset.symbol} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-xs font-bold">{asset.symbol}</p>
          {asset.market_cap_rank ? <span className="text-[9px] font-semibold text-muted">#{asset.market_cap_rank}</span> : null}
        </div>
        <p className="truncate text-[10px] text-muted">{asset.name}</p>
      </div>
      <Sparkline data={asset.sparkline} width={54} height={20} strokeWidth={1.4} fill={false} className="hidden sm:block" />
      <div className="w-[72px] text-right">
        <p className="mono text-[11px] font-semibold">{money(asset.price, { digits: asset.price < 1 ? 4 : 2 })}</p>
        <PriceChange value={asset.change_24h} />
      </div>
      {right}
      {onAdd ? (
        <button
          onClick={(event) => {
            event.stopPropagation();
            onAdd();
          }}
          className={cn(
            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold transition",
            added ? "bg-emerald-500/15 text-emerald-600" : "bg-brand-500/10 text-brand-600 hover:bg-brand-500/20 dark:text-brand-300",
          )}
          aria-label={added ? "Added" : `Add ${asset.symbol}`}
        >
          {added ? "✓" : "+"}
        </button>
      ) : null}
    </div>
  );
}

export function DataSourceNote({
  market,
  className,
  locked = false,
  lockedAt,
}: {
  market?: { as_of?: string | null; stale: boolean; asset_count?: number } | null;
  className?: string;
  locked?: boolean;
  lockedAt?: string | null;
}) {
  if (locked) {
    return (
      <p className={cn("flex items-start gap-1.5 text-[10px] leading-relaxed text-muted", className)}>
        <Database className="mt-0.5 h-3 w-3 shrink-0" />
        Settlement prices locked {lockedAt ? relativeTime(lockedAt) : "at the final whistle"}. Historical market data by CoinGecko API. No prices are updated after settlement.
      </p>
    );
  }
  if (!market) return null;
  return (
    <p className={cn("flex items-start gap-1.5 text-[10px] leading-relaxed text-muted", className)}>
      <Database className="mt-0.5 h-3 w-3 shrink-0" />
      {market.stale ? (
        <>Cached market data by CoinGecko API from {relativeTime(market.as_of)}. Portfolio changes that lock in prices are paused until fresh data returns.</>
      ) : (
        <>Live market data by CoinGecko API, updated {relativeTime(market.as_of)}.</>
      )}
      {market.asset_count ? ` ${market.asset_count.toLocaleString()} assets in the local universe.` : ""}
    </p>
  );
}

export function AssetMeta({ asset }: { asset: MarketAsset }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {asset.market_cap > 0 ? <span className="chip">MCap {money(asset.market_cap, { compact: true })}</span> : null}
      {asset.volume_24h > 0 ? <span className="chip">Vol {money(asset.volume_24h, { compact: true })}</span> : null}
      {asset.network ? <span className="chip">{asset.network}</span> : null}
      {asset.categories?.slice(0, 2).map((category) => (
        <span key={category} className="chip">{category.replace(/-/g, " ")}</span>
      ))}
    </div>
  );
}
