import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MarketAsset, PortfolioAsset } from "../lib/types";
import { money, pct } from "../lib/utils";

export const CHART_COLORS = ["#1e5b3a", "#b0492b", "#c08a2e", "#6d4c5d", "#7fa88e", "#4c5a70", "#8a611d", "#5f7a8a", "#2f4f3a", "#9a3d23"];

export function AssetChart({ points, color = "#3f6fff", height = 220 }: { points: { t: number; price: number }[]; color?: string; height?: number }) {
  const data = points.map((point) => ({
    t: point.t,
    price: point.price,
    label: new Date(point.t).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric" }),
  }));
  if (!data.length) {
    return <div className="flex items-center justify-center text-xs text-muted" style={{ height }}>Price history unavailable.</div>;
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`assetFill-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 5" />
          <XAxis dataKey="label" hide />
          <YAxis
            domain={["auto", "auto"]}
            tickFormatter={(v) => money(Number(v), { compact: true, digits: 4 })}
            width={54}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: "1px solid rgb(var(--line))", background: "rgb(var(--surface))", fontSize: 11 }}
            labelStyle={{ color: "rgb(var(--muted))" }}
            formatter={(value: any) => [money(Number(value), { digits: 4 }), "Price"]}
          />
          <Area type="monotone" dataKey="price" stroke={color} strokeWidth={2} fill={`url(#assetFill-${color.replace("#", "")})`} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AllocationDonut({
  assets,
  height = 220,
  centerLabel,
  centerValue,
}: {
  assets: { symbol: string; value: number; allocation_pct?: number; image?: string | null }[];
  height?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const data = assets.map((asset, index) => ({
    name: asset.symbol,
    value: asset.value || asset.allocation_pct || 0,
    pct: asset.allocation_pct ?? 0,
    color: CHART_COLORS[index % CHART_COLORS.length],
  }));
  if (!data.length) {
    return <div className="flex items-center justify-center text-xs text-muted" style={{ height }}>No assets selected yet.</div>;
  }
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="63%" outerRadius="88%" paddingAngle={2} strokeWidth={0}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{ borderRadius: 12, border: "1px solid rgb(var(--line))", background: "rgb(var(--surface))", fontSize: 11 }}
            formatter={(value: any, name: any, item: any) => [`${money(Number(value))} · ${Number(item.payload.pct).toFixed(1)}%`, name]}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">{centerLabel || "Portfolio"}</p>
        <p className="mono mt-0.5 text-lg font-bold">{centerValue || money(data.reduce((s, d) => s + d.value, 0), { digits: 0 })}</p>
      </div>
    </div>
  );
}

export function ReturnDistribution({ rows }: { rows: { user: { display_name: string }; return_pct: number }[] }) {
  const data = rows.slice(0, 12).map((row) => ({
    name: row.user.display_name.split(" ")[0],
    return: Number(row.return_pct.toFixed(2)),
  }));
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 5" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} />
          <YAxis tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: "1px solid rgb(var(--line))", background: "rgb(var(--surface))", fontSize: 11 }}
            formatter={(value: any) => [pct(Number(value)), "Return"]}
          />
          <Bar dataKey="return" radius={[2, 2, 0, 0]}>
            {data.map((entry, index) => (
              <Cell key={index} fill={entry.return >= 0 ? "#1e5b3a" : "#b0492b"} fillOpacity={0.85} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PortfolioAssetsList({ assets }: { assets: PortfolioAsset[] }) {
  return (
    <div className="space-y-2.5">
      {assets.map((asset) => (
        <div key={asset.id} className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500/10 text-[10px] font-bold text-brand-600 dark:text-brand-300">
            {asset.symbol.slice(0, 3)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">{asset.symbol}</p>
              <p className="mono text-xs font-semibold">{asset.weight_pct.toFixed(1)}%</p>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line/60">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, asset.weight_pct)}%` }} />
            </div>
          </div>
          <div className="w-20 text-right">
            <p className="mono text-[11px] font-semibold">{money(asset.value, { digits: 0 })}</p>
            <p className={`mono text-[10px] font-semibold ${asset.return_pct >= 0 ? "metric-up" : "metric-down"}`}>{pct(asset.return_pct)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function MiniAllocationBar({ assets }: { assets: MarketAsset[] }) {
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-line/50">
      {assets.map((asset, index) => (
        <div key={asset.id} className="h-full" style={{ background: CHART_COLORS[index % CHART_COLORS.length], width: `${100 / Math.max(1, assets.length)}%` }} />
      ))}
    </div>
  );
}
