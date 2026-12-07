import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Coins,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { api, qs } from "../lib/api";
import { useSession } from "../lib/session";
import type { LeagueDetail, MarketAsset, Portfolio, PortfolioAsset } from "../lib/types";
import { cn, formatDate, money, pct, relativeTime, signedMoney } from "../lib/utils";
import { useToast } from "../lib/toast";
import { AssetChart, AllocationDonut } from "../components/Charts";
import { CoinRow, DataSourceNote, MarketFreshness } from "../components/MarketBits";
import {
  Badge,
  Button,
  Card,
  CoinLogo,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingPage,
  Modal,
  ProgressBar,
  StatusBadge,
} from "../components/ui";

type EligibleResponse = { assets: MarketAsset[]; total: number; frozen: boolean; market: any };

export function PortfolioBuilder() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { isAuthenticated, openAuth, session } = useSession();

  const [allocations, setAllocations] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedAsset, setSelectedAsset] = useState<MarketAsset | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const initialSnapshot = useRef<string>("");

  const leagueQuery = useQuery<{ league: LeagueDetail }>({
    queryKey: ["league", id],
    queryFn: () => api(`/api/leagues/${id}`),
    enabled: Boolean(id),
  });
  const league = leagueQuery.data?.league;

  const portfolioQuery = useQuery<{ portfolio: Portfolio }>({
    queryKey: ["portfolio", id],
    queryFn: () => api(`/api/leagues/${id}/portfolio`),
    enabled: Boolean(id) && isAuthenticated,
    retry: false,
  });
  const portfolio = portfolioQuery.data?.portfolio;

  const eligibleQuery = useQuery<EligibleResponse>({
    queryKey: ["eligible-all", id],
    queryFn: () => api(`/api/leagues/${id}/eligible?limit=300`),
    enabled: Boolean(id) && Boolean(league),
    staleTime: 30_000,
  });

  const chartQuery = useQuery<{ chart: { points: { t: number; price: number }[] } }>({
    queryKey: ["chart", selectedAsset?.id],
    queryFn: () => api(`/api/market/chart/${selectedAsset?.id}?days=7`),
    enabled: Boolean(selectedAsset?.id),
    staleTime: 120_000,
  });

  const eligible = eligibleQuery.data?.assets || [];
  const rules = league?.rules;
  const maxAssets = rules?.max_assets ?? 5;
  const minAllocation = rules?.min_asset_allocation_pct ?? 1;
  const isOpen = league?.status === "open";
  const canEdit = isOpen ? Boolean(league?.is_member) : Boolean(portfolio?.can_edit);
  const capitalBase = isOpen ? league?.starting_capital || 0 : portfolio?.value || 0;

  const assetMap = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    eligible.forEach((asset) => map.set(asset.id, asset));
    portfolio?.assets.forEach((asset) => {
      if (!map.has(asset.id)) {
        map.set(asset.id, {
          id: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          image: asset.image,
          price: asset.price,
          market_cap: 0,
          volume_24h: 0,
          change_24h: 0,
          categories: [],
        });
      }
    });
    return map;
  }, [eligible, portfolio]);

  const selectedIds = Object.keys(allocations);
  const total = Object.values(allocations).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const totalValid = Math.abs(total - 100) <= 0.5 && selectedIds.length > 0;
  const dirty = JSON.stringify(sortAllocations(allocations)) !== initialSnapshot.current;

  useEffect(() => {
    if (!portfolio || initialized) return;
    const next: Record<string, number> = {};
    portfolio.assets.forEach((asset) => {
      next[asset.id] = Number(asset.allocation_pct.toFixed(2));
    });
    setAllocations(next);
    initialSnapshot.current = JSON.stringify(sortAllocations(next));
    setInitialized(true);
  }, [portfolio, initialized]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    eligible.forEach((asset) => (asset.categories || []).forEach((c) => set.add(c)));
    return Array.from(set).slice(0, 12);
  }, [eligible]);

  const filteredEligible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return eligible
      .filter((asset) => {
        if (category !== "all" && !(asset.categories || []).includes(category)) return false;
        if (!needle) return true;
        return asset.name.toLowerCase().includes(needle) || asset.symbol.toLowerCase().includes(needle) || asset.id.includes(needle);
      })
      .slice(0, 80);
  }, [eligible, search, category]);

  const changedCount = useMemo(() => {
    if (!portfolio || isOpen) return selectedIds.length;
    const oldIds = new Set(portfolio.assets.map((asset) => asset.id));
    const newIds = new Set(selectedIds);
    let changes = 0;
    oldIds.forEach((assetId) => { if (!newIds.has(assetId)) changes++; });
    newIds.forEach((assetId) => { if (!oldIds.has(assetId)) changes++; });
    portfolio.assets.forEach((asset) => {
      if (newIds.has(asset.id) && Math.abs((allocations[asset.id] || 0) - asset.allocation_pct) > 0.25) changes++;
    });
    return changes;
  }, [portfolio, allocations, selectedIds, isOpen]);

  if (leagueQuery.isLoading || (isAuthenticated && portfolioQuery.isLoading)) return <LoadingPage label="Loading your portfolio" />;

  if (!league) {
    return (
      <div className="shell py-16">
        <EmptyState icon={<Coins className="h-5 w-5" />} title="League not found" action={<Link to="/leagues"><Button>Back to leagues</Button></Link>} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Wallet className="h-5 w-5" />}
          title="Sign in to build your portfolio"
          description="Use demo mode for instant access, or verify a Phantom wallet. Either way, portfolios are virtual."
          action={<Button onClick={openAuth} icon={<Sparkles className="h-4 w-4" />}>Enter demo mode</Button>}
        />
      </div>
    );
  }

  if (portfolioQuery.isError) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Join this league first"
          description={(portfolioQuery.error as any)?.message || "You need to be a participant before building a portfolio."}
          action={<Link to={`/leagues/${league.id}`}><Button>Go to league</Button></Link>}
        />
      </div>
    );
  }

  const myParticipation = league.is_member;
  const remaining = Math.max(0, 100 - total);
  const remainingCash = (remaining / 100) * capitalBase;

  function setAllocation(assetId: string, value: number) {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
    setAllocations((current) => ({ ...current, [assetId]: Math.round(clamped * 100) / 100 }));
  }

  function addAsset(asset: MarketAsset) {
    if (allocations[asset.id] !== undefined) return;
    if (Object.keys(allocations).length >= maxAssets) {
      toast.error(`This league allows at most ${maxAssets} assets. Remove one first.`);
      return;
    }
    const currentTotal = Object.values(allocations).reduce((sum, value) => sum + value, 0);
    const room = Math.max(0, 100 - currentTotal);
    let value = Math.max(minAllocation, Math.min(room, 20));
    if (room < minAllocation) {
      // Rebalance existing positions down proportionally to make room.
      const scale = (100 - minAllocation) / Math.max(1, currentTotal);
      const next: Record<string, number> = {};
      Object.entries(allocations).forEach(([key, current]) => {
        next[key] = Math.max(minAllocation, Math.round(current * scale * 100) / 100);
      });
      next[asset.id] = minAllocation;
      setAllocations(next);
      return;
    }
    setAllocations((current) => ({ ...current, [asset.id]: Math.round(value * 100) / 100 }));
  }

  function removeAsset(assetId: string) {
    setAllocations((current) => {
      const next = { ...current };
      delete next[assetId];
      return next;
    });
  }

  function evenSplit() {
    const ids = Object.keys(allocations);
    if (!ids.length) return;
    const each = Math.floor((100 / ids.length) * 100) / 100;
    const next: Record<string, number> = {};
    ids.forEach((assetId, index) => {
      next[assetId] = index === ids.length - 1 ? Math.round((100 - each * (ids.length - 1)) * 100) / 100 : each;
    });
    setAllocations(next);
  }

  function fillRemaining(assetId: string) {
    const room = Math.max(0, 100 - total);
    if (room <= 0) return;
    setAllocations((current) => ({ ...current, [assetId]: Math.round((current[assetId] + room) * 100) / 100 }));
  }

  function quickStart() {
    const candidates = eligible.filter((asset) => !asset.is_stablecoin).slice(0, 3);
    if (!candidates.length) return;
    const weights = candidates.length === 3 ? [40, 35, 25] : candidates.length === 2 ? [60, 40] : [100];
    const next: Record<string, number> = {};
    candidates.forEach((asset, index) => { next[asset.id] = weights[index]; });
    setAllocations(next);
    toast.info("Added three diversified assets. Adjust the sliders to make it yours.");
  }

  const extraTransfers = Math.max(0, changedCount - (portfolio?.transfer_budget?.free_remaining ?? 5));
  const estimatedPenalty = extraTransfers * (portfolio?.transfer_budget?.extra_penalty_pct ?? 0.5);

  async function save() {
    if (!totalValid) {
      toast.error("Allocations must total exactly 100% before saving.");
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ portfolio: Portfolio; notice?: string; penalty_pct?: number }>(
        `/api/leagues/${league.id}/portfolio`,
        {
          method: "PUT",
          body: {
            allocations: Object.entries(allocations).map(([asset_id, allocation_pct]) => ({ asset_id, allocation_pct })),
          },
        },
      );
      queryClient.invalidateQueries({ queryKey: ["portfolio", id] });
      queryClient.invalidateQueries({ queryKey: ["league", id] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard", id] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["leagues"] });
      const next: Record<string, number> = {};
      response.portfolio.assets.forEach((asset) => { next[asset.id] = asset.allocation_pct; });
      setAllocations(next);
      initialSnapshot.current = JSON.stringify(sortAllocations(next));
      setConfirmOpen(false);
      toast.success(response.notice || "Portfolio saved.", isOpen ? "Portfolio submitted" : "Portfolio updated");
      if (!portfolio) {
        setInitialized(true);
      }
    } catch (error: any) {
      toast.error(error?.message || "Could not save the portfolio.");
    } finally {
      setSaving(false);
    }
  }

  function requestSave() {
    if (!totalValid) {
      toast.error(`Allocations total ${total.toFixed(2)}%. Add or adjust assets to reach exactly 100%.`);
      return;
    }
    if (!isOpen && changedCount > 0) setConfirmOpen(true);
    else save();
  }

  const readOnly = !canEdit;
  const showEditor = !readOnly;

  return (
    <div className="shell py-7 pb-24 sm:py-10">
      <Link to={`/leagues/${league.id}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to {league.name}
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{showEditor ? "Portfolio builder" : "Your portfolio"}</p>
            <StatusBadge phase={league.phase} status={league.status} />
            {dirty && showEditor ? <Badge tone="warning">Unsaved changes</Badge> : portfolio?.submitted ? <Badge tone="success">Submitted</Badge> : null}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{league.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {isOpen
              ? "Draft now. Fill prices lock at kick-off, not when you save."
              : league.status === "live"
                ? "Rebalance within the league's transfer rules."
                : "Final portfolio and performance."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <MarketFreshness market={portfolio ? { stale: portfolio.prices_stale, as_of: portfolio.price_as_of } : null} />
          <Link to={`/leagues/${league.id}`}>
            <Button variant="outline" size="sm" icon={<ArrowRight className="h-3.5 w-3.5" />}>League</Button>
          </Link>
        </div>
      </div>

      {readOnly && portfolio?.edit_locked_reason ? (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" /> {portfolio.edit_locked_reason}
        </div>
      ) : null}

      {!isOpen && showEditor ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface p-3 text-[11px]">
          <span className="font-semibold">Transfer budget</span>
          <span className="text-muted">{portfolio?.transfer_budget.free_remaining ?? 5} free this week</span>
          <span className="text-muted">{portfolio?.transfer_budget.used_last_7_days ?? 0} used</span>
          <span className="text-muted">{portfolio?.transfer_budget.extra_penalty_pct ?? 0.5}% penalty per extra</span>
          <span className="text-muted">Locks {portfolio?.transfer_budget.locked_before_end_hours ?? 24}h before settlement</span>
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">{showEditor ? "Your allocation" : "Submitted allocation"}</h2>
                <p className="text-[11px] text-muted">
                  {selectedIds.length}/{maxAssets} assets · {isOpen ? `${money(capitalBase, { digits: 0 })} virtual budget` : "Rebalances your current value"}
                </p>
              </div>
              {showEditor ? (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" onClick={quickStart}>Quick start</Button>
                  <Button size="sm" variant="ghost" onClick={evenSplit} disabled={!selectedIds.length}>Even split</Button>
                </div>
              ) : null}
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-elevated/60 px-3 py-2.5">
              <span className="text-[11px] font-semibold text-muted">
                Allocated <span className={cn("mono", totalValid ? "text-emerald-600" : total > 100 ? "text-rose-600" : "text-amber-600")}>{total.toFixed(2)}%</span>
              </span>
              <span className="mono text-[11px] font-semibold text-muted">
                {remaining > 0 ? `${money(remainingCash)} unallocated` : total > 100 ? `${(total - 100).toFixed(2)}% over` : "Fully allocated"}
              </span>
            </div>
            <ProgressBar value={Math.min(100, total)} tone={total > 100 ? "danger" : totalValid ? "success" : "brand"} className="mt-2 h-1.5" />

            <div className="mt-4 space-y-3">
              {selectedIds.length ? selectedIds.map((assetId) => {
                const asset = assetMap.get(assetId);
                if (!asset) return null;
                const allocation = allocations[assetId] || 0;
                const amount = (allocation / 100) * capitalBase;
                return (
                  <div key={assetId} className="rounded-2xl border border-line bg-surface p-3">
                    <div className="flex items-center gap-2.5">
                      <CoinLogo src={asset.image} symbol={asset.symbol} size={30} />
                      <button onClick={() => setSelectedAsset(asset)} className="min-w-0 flex-1 text-left">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold">{asset.symbol}</p>
                          <span className={cn("mono text-[9px] font-semibold", (asset.change_24h || 0) >= 0 ? "metric-up" : "metric-down")}>
                            {pct(asset.change_24h || 0)}
                          </span>
                        </div>
                        <p className="truncate text-[10px] text-muted">{asset.name} · {money(asset.price, { digits: asset.price < 1 ? 4 : 2 })}</p>
                      </button>
                      {showEditor ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            value={allocation}
                            onChange={(event) => setAllocation(assetId, Number(event.target.value))}
                            className="input h-8 w-16 px-1.5 text-right text-xs mono"
                          />
                          <span className="text-[10px] text-muted">%</span>
                          <button onClick={() => removeAsset(assetId)} className="ml-1 rounded-lg p-1.5 text-muted transition hover:bg-rose-500/10 hover:text-rose-600" aria-label={`Remove ${asset.symbol}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <p className="mono text-xs font-bold">{allocation.toFixed(1)}%</p>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={0.5}
                        value={allocation}
                        disabled={!showEditor}
                        onChange={(event) => setAllocation(assetId, Number(event.target.value))}
                        className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-line accent-brand-600"
                      />
                      <span className="mono w-20 text-right text-[10px] font-semibold text-muted">{money(amount, { digits: 0 })}</span>
                      {showEditor && remaining > 0 ? (
                        <button onClick={() => fillRemaining(assetId)} className="text-[9px] font-bold text-brand-600 hover:underline dark:text-brand-300">Fill</button>
                      ) : null}
                    </div>
                  </div>
                );
              }) : (
                <div className="rounded-2xl border border-dashed border-line p-6 text-center">
                  <p className="text-sm font-semibold">No assets selected</p>
                  <p className="mt-1 text-xs text-muted">Add assets from the market list, or use quick start.</p>
                  {showEditor ? (
                    <Button size="sm" className="mt-3" onClick={() => setShowPicker(true)} icon={<Plus className="h-3.5 w-3.5" />}>
                      Browse eligible assets
                    </Button>
                  ) : null}
                </div>
              )}
            </div>

            {showEditor && selectedIds.length < maxAssets ? (
              <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => setShowPicker((v) => !v)} icon={<Plus className="h-3.5 w-3.5" />}>
                Add asset ({selectedIds.length}/{maxAssets})
              </Button>
            ) : null}
          </Card>

          {showPicker ? (
            <Card className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Eligible assets</h2>
                <button onClick={() => setShowPicker(false)} className="rounded p-1 text-muted hover:text-ink"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or ticker" className="pl-8 text-xs" />
                </div>
                <select value={category} onChange={(event) => setCategory(event.target.value)} className="input text-xs sm:w-44">
                  <option value="all">All categories</option>
                  {categoryOptions.map((option) => <option key={option} value={option}>{option.replace(/-/g, " ")}</option>)}
                </select>
              </div>
              <div className="mt-3 max-h-[430px] space-y-0.5 overflow-y-auto thin-scroll">
                {filteredEligible.map((asset) => (
                  <CoinRow
                    key={asset.id}
                    asset={asset}
                    added={allocations[asset.id] !== undefined}
                    onAdd={() => addAsset(asset)}
                    onClick={() => setSelectedAsset(asset)}
                  />
                ))}
                {!filteredEligible.length ? <p className="py-8 text-center text-xs text-muted">No eligible assets match.</p> : null}
              </div>
              <DataSourceNote market={eligibleQuery.data?.market} className="mt-2" />
            </Card>
          ) : null}

          {showEditor && selectedIds.length ? (
            <div className="sticky bottom-20 z-20 rounded-2xl border border-line bg-surface/95 p-3 shadow-lift backdrop-blur lg:bottom-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className={cn("text-sm font-bold", totalValid ? "text-ink" : "text-amber-600")}>
                    {totalValid ? "Ready to save" : `Total ${total.toFixed(2)}% — must equal 100%`}
                  </p>
                  <p className="text-[10px] text-muted">
                    {isOpen ? "Fills at kick-off prices" : "Uses your current portfolio value"}
                    {!isOpen && changedCount > 0 ? ` · ${changedCount} changes${estimatedPenalty > 0 ? ` · +${estimatedPenalty.toFixed(2)}% penalty` : " · free transfers"}` : ""}
                  </p>
                </div>
                <Button onClick={requestSave} disabled={!totalValid || (!dirty && Boolean(portfolio?.id))} loading={saving} icon={<CheckCircle2 className="h-4 w-4" />}>
                  {portfolio?.id ? "Save changes" : "Submit portfolio"}
                </Button>
              </div>
            </div>
          ) : null}

          {readOnly && portfolio ? (
            <Card className="p-4 sm:p-5">
              <h2 className="text-base font-bold">Performance</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-elevated/50 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Portfolio value</p>
                  <p className="mono mt-1 text-lg font-bold">{money(portfolio.value)}</p>
                </div>
                <div className="rounded-xl bg-elevated/50 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Return</p>
                  <p className={cn("mono mt-1 text-lg font-bold", portfolio.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(portfolio.return_pct)}</p>
                </div>
                <div className="rounded-xl bg-elevated/50 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Profit / loss</p>
                  <p className={cn("mono mt-1 text-lg font-bold", portfolio.profit >= 0 ? "metric-up" : "metric-down")}>{signedMoney(portfolio.profit)}</p>
                </div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-[200px_1fr]">
                <AllocationDonut
                  assets={portfolio.assets.map((asset) => ({ symbol: asset.symbol, value: asset.value, allocation_pct: asset.allocation_pct, image: asset.image }))}
                  centerValue={money(portfolio.value, { digits: 0 })}
                  height={190}
                />
                <div className="space-y-2">
                  {portfolio.assets.map((asset) => (
                    <div key={asset.id} className="flex items-center gap-2">
                      <CoinLogo src={asset.image} symbol={asset.symbol} size={24} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold">{asset.symbol}</p>
                          <p className="mono text-[10px] font-semibold">{money(asset.value, { digits: 0 })}</p>
                        </div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-line/60">
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${asset.weight_pct}%` }} />
                        </div>
                      </div>
                      <span className={cn("mono w-14 text-right text-[10px] font-semibold", asset.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(asset.return_pct)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          ) : null}

          {portfolio?.transactions?.length ? (
            <Card className="p-4 sm:p-5">
              <h2 className="text-base font-bold">Portfolio history</h2>
              <div className="mt-3 space-y-2">
                {portfolio.transactions.slice(0, 10).map((tx) => (
                  <div key={tx.id} className="flex items-start gap-2.5 rounded-xl border border-line/60 px-3 py-2">
                    <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg", tx.kind === "transfer" ? "bg-violet/10 text-violet" : "bg-brand-500/10 text-brand-600 dark:text-brand-300")}>
                      <RefreshCw className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold">{tx.note || tx.kind.replace(/_/g, " ")}</p>
                      <p className="text-[9px] text-muted">{relativeTime(tx.created_at)} {tx.symbol ? `· ${tx.symbol}` : ""} {tx.penalty_pct ? `· ${tx.penalty_pct.toFixed(2)}% penalty` : ""}</p>
                    </div>
                    {tx.value_usd ? <span className="mono text-[10px] font-semibold">{money(tx.value_usd, { digits: 0 })}</span> : null}
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>

        {/* Sidebar */}
        <aside className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold">Budget</h3>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]"><span className="text-muted">Starting capital</span><span className="mono font-semibold">{money(isOpen ? league.starting_capital : portfolio?.starting_value || league.starting_capital)}</span></div>
              <div className="flex items-center justify-between text-[11px]"><span className="text-muted">Allocated</span><span className="mono font-semibold">{money(capitalBase * Math.min(total, 100) / 100)}</span></div>
              <div className="flex items-center justify-between text-[11px]"><span className="text-muted">Unallocated</span><span className={cn("mono font-semibold", remaining > 0 ? "text-amber-600" : "text-muted")}>{money(remainingCash)}</span></div>
              <div className="flex items-center justify-between text-[11px]"><span className="text-muted">Assets</span><span className="mono font-semibold">{selectedIds.length}/{maxAssets}</span></div>
              <ProgressBar value={Math.min(100, total)} tone={totalValid ? "success" : "brand"} />
            </div>
            <div className="mt-3 rounded-xl bg-elevated p-2.5 text-[9px] leading-relaxed text-muted">
              {isOpen
                ? "Your allocations are saved now, but quantities fill at league-start prices. Everyone starts equal."
                : "Changes rebalance your current portfolio value. The leaderboard return remains measured against your original starting capital."}
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="text-sm font-bold">Rules in play</h3>
            <div className="mt-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Max assets</span><span className="font-semibold">{maxAssets}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Min allocation</span><span className="font-semibold">{minAllocation}%</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Starting capital</span><span className="font-semibold">{money(league.starting_capital, { digits: 0 })}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Free transfers / week</span><span className="font-semibold">{rules?.transfer_rules.free_transfers_per_week ?? 5}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Extra transfer penalty</span><span className="font-semibold">{rules?.transfer_rules.extra_transfer_penalty_pct ?? 0.5}%</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Final lock</span><span className="font-semibold">{rules?.transfer_rules.lock_before_end_hours ?? 24}h</span></div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ShieldIcon />
              <h3 className="text-sm font-bold">Simulated money</h3>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Your budget and any prize are virtual USDC credits. No deposit, wallet balance or real asset is involved.
            </p>
          </Card>
        </aside>
      </div>

      {/* Asset detail */}
      <Modal
        open={Boolean(selectedAsset)}
        onClose={() => setSelectedAsset(null)}
        title={selectedAsset ? `${selectedAsset.name} (${selectedAsset.symbol})` : "Asset"}
        description={selectedAsset ? `Market cap ${money(selectedAsset.market_cap, { compact: true })} · 24h volume ${money(selectedAsset.volume_24h, { compact: true })}` : ""}
        size="lg"
      >
        {selectedAsset ? (
          <div>
            <div className="flex items-center gap-3">
              <CoinLogo src={selectedAsset.image} symbol={selectedAsset.symbol} size={44} />
              <div>
                <p className="mono text-xl font-bold">{money(selectedAsset.price, { digits: selectedAsset.price < 1 ? 4 : 2 })}</p>
                <p className={cn("text-xs font-semibold", (selectedAsset.change_24h || 0) >= 0 ? "metric-up" : "metric-down")}>
                  {(selectedAsset.change_24h || 0) >= 0 ? <TrendingUp className="mr-1 inline h-3 w-3" /> : <TrendingDown className="mr-1 inline h-3 w-3" />}
                  {pct(selectedAsset.change_24h || 0)} · 24h
                </p>
              </div>
              <div className="ml-auto">
                {allocations[selectedAsset.id] === undefined ? (
                  <Button size="sm" onClick={() => { addAsset(selectedAsset); setSelectedAsset(null); }} disabled={readOnly} icon={<Plus className="h-3.5 w-3.5" />}>
                    Add to portfolio
                  </Button>
                ) : (
                  <Badge tone="success">In portfolio · {allocations[selectedAsset.id]}%</Badge>
                )}
              </div>
            </div>
            <div className="mt-4">
              {chartQuery.isLoading ? <div className="skeleton h-52" /> : <AssetChart points={chartQuery.data?.chart?.points || []} height={220} />}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {selectedAsset.network ? <span className="chip">{selectedAsset.network}</span> : null}
              {selectedAsset.categories?.slice(0, 4).map((category) => <span key={category} className="chip">{category.replace(/-/g, " ")}</span>)}
            </div>
            <p className="mt-3 text-[10px] text-muted">Price history by CoinGecko. Past performance does not predict future returns.</p>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={save}
        title="Confirm transfers"
        description={
          <div className="space-y-2">
            <p>You're changing <span className="font-bold text-ink">{changedCount} asset position{changedCount === 1 ? "" : "s"}</span>. This rebalances your current portfolio value.</p>
            {estimatedPenalty > 0 ? (
              <p className="rounded-lg bg-amber-500/10 p-2 text-amber-700 dark:text-amber-300">
                {extraTransfers} extra transfer{extraTransfers === 1 ? "" : "s"} beyond your free allowance add a <span className="font-bold">{estimatedPenalty.toFixed(2)}% ranking penalty</span>.
              </p>
            ) : (
              <p className="text-emerald-600 dark:text-emerald-400">Within your free transfer allowance.</p>
            )}
            <p className="text-[10px]">Transfers lock {portfolio?.transfer_budget.locked_before_end_hours ?? 24} hours before settlement.</p>
          </div>
        }
        confirmLabel="Confirm transfers"
        loading={saving}
      />
    </div>
  );
}

function sortAllocations(allocations: Record<string, number>) {
  return Object.keys(allocations).sort().map((key) => [key, allocations[key]]);
}

function ShieldIcon() {
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
      <CheckCircle2 className="h-3.5 w-3.5" />
    </span>
  );
}
