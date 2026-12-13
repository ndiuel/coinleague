import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ArrowUpDown,
  CheckCircle2,
  Coins,
  Info,
  Lock,
  Minus,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import type { LeagueDetail, MarketAsset, Portfolio, PortfolioAsset } from "../lib/types";
import { cn, formatDate, money, pct, relativeTime, signedMoney } from "../lib/utils";
import { useToast } from "../lib/toast";
import { AllocationDonut, AssetChart } from "../components/Charts";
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

type OrderSide = "buy" | "sell" | "short";
type TradeSide = OrderSide | "cover";
type EligibleResponse = { assets: MarketAsset[]; total: number; frozen: boolean; market: any };
type TradeResponse = { portfolio: Portfolio; order: any; notice: string };

function quantityText(value: number) {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: value < 1 ? 8 : 4,
  }).format(value);
}

export function PortfolioBuilder() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { isAuthenticated, openAuth, session } = useSession();

  const [side, setSide] = useState<OrderSide>("buy");
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [assetModal, setAssetModal] = useState<MarketAsset | null>(null);
  const [closeTarget, setCloseTarget] = useState<PortfolioAsset | null>(null);
  const [trading, setTrading] = useState(false);
  const [chartDays, setChartDays] = useState<"1" | "7">("1");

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
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const portfolio = portfolioQuery.data?.portfolio;

  const eligibleQuery = useQuery<EligibleResponse>({
    queryKey: ["eligible-all", id],
    queryFn: () => api(`/api/leagues/${id}/eligible?limit=300`),
    enabled: Boolean(id) && Boolean(league),
    staleTime: 30_000,
  });
  const chartQuery = useQuery<{ chart: { points: { t: number; price: number }[]; as_of?: string; stale?: boolean } }>({
    queryKey: ["chart", assetModal?.id, chartDays],
    queryFn: () => api(`/api/market/chart/${assetModal?.id}?days=${chartDays}`),
    enabled: Boolean(assetModal?.id),
    staleTime: 20_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const livePriceQuery = useQuery<{ prices: { id: string; price: number; change_24h: number; updated_at?: string; stale?: boolean }[]; as_of?: string; stale?: boolean }>({
    queryKey: ["live-price", selectedAssetId],
    queryFn: () => api(`/api/market/prices?ids=${selectedAssetId}`),
    enabled: Boolean(selectedAssetId),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const liveSelected = livePriceQuery.data?.prices?.find((price) => price.id === selectedAssetId);

  const positions = portfolio?.assets || [];
  const eligible = eligibleQuery.data?.assets || [];
  const capital = league?.starting_capital || 10000;
  const cash = portfolio?.cash_balance ?? capital;
  const positionTotal = portfolio?.invested_capital ?? positions.reduce((sum, a) => sum + a.value, 0);
  const totalValue = portfolio?.value ?? cash;
  const liteReturn = portfolio?.return_pct ?? 0;
  const isDraft = league?.status === "open";
  const canTrade = Boolean(
    league && (isDraft || (portfolio?.can_edit && portfolio?.submitted)),
  );
  const locked = Boolean(league && !canTrade);

  const positionMap = useMemo(() => {
    const map = new Map<string, PortfolioAsset>();
    positions.forEach((position) => map.set(position.id, position));
    return map;
  }, [positions]);

  const assetMap = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    eligible.forEach((asset) => map.set(asset.id, asset));
    positions.forEach((position) => {
      if (!map.has(position.id)) {
        map.set(position.id, {
          id: position.id,
          symbol: position.symbol,
          name: position.name,
          image: position.image,
          price: position.price,
          market_cap: 0,
          volume_24h: 0,
          change_24h: position.return_pct,
          categories: [],
        });
      }
    });
    return map;
  }, [eligible, positions]);

  useEffect(() => {
    if (selectedAssetId && assetMap.has(selectedAssetId)) return;
    const fallback = positions[0]?.id || eligible[0]?.id;
    if (fallback) setSelectedAssetId(fallback);
  }, [assetMap, eligible, positions, selectedAssetId]);

  const selectedMarket = selectedAssetId ? assetMap.get(selectedAssetId) : undefined;
  const selectedHolding = selectedAssetId ? positionMap.get(selectedAssetId) : undefined;
  const selectedPrice = Number(liveSelected?.price || selectedMarket?.price || selectedHolding?.price || 0);
  const selectedChange = Number(liveSelected?.change_24h ?? selectedMarket?.change_24h ?? selectedHolding?.return_pct ?? 0);
  const selectedSide = selectedHolding?.side || "long";
  const positionValue = selectedHolding?.value ?? 0;
  const maxAmount = side === "sell" ? positionValue : cash;
  const amountNum = Number(amount) || 0;
  const effectiveAmount = Math.min(amountNum, maxAmount);
  const estimatedQty = selectedPrice > 0 ? effectiveAmount / selectedPrice : 0;
  const cashAfter = side === "sell" ? cash + effectiveAmount : Math.max(0, cash - effectiveAmount);
  const shortLiquidation = selectedPrice * 2;
  const longCount = positions.filter((position) => (position.side || "long") === "long").length;
  const shortCount = positions.length - longCount;

  const filteredEligible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return eligible
      .filter((asset) => {
        if (category !== "all" && !(asset.categories || []).includes(category)) return false;
        if (!needle) return true;
        return asset.name.toLowerCase().includes(needle) || asset.symbol.toLowerCase().includes(needle) || asset.id.includes(needle);
      })
      .slice(0, 60);
  }, [eligible, category, search]);

  const categoryOptions = useMemo(() => {
    const values = new Set<string>();
    eligible.forEach((asset) => (asset.categories || []).forEach((value) => values.add(value)));
    return Array.from(values).slice(0, 12);
  }, [eligible]);

  function selectAsset(assetId: string, nextSide?: OrderSide) {
    setSelectedAssetId(assetId);
    if (nextSide) setSide(nextSide);
    setAmount("");
    window.setTimeout(() => {
      document.getElementById("trade-ticket")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 40);
  }

  function chooseSide(next: OrderSide) {
    setSide(next);
    setAmount("");
    if (next === "sell" && !positionMap.has(selectedAssetId || "")) {
      const firstLong = positions.find((position) => (position.side || "long") === "long");
      if (firstLong) setSelectedAssetId(firstLong.id);
    }
  }

  function setQuick(fraction: number) {
    if (maxAmount <= 0) return;
    setAmount((maxAmount * fraction).toFixed(2));
  }

  async function placeOrder(payload: { side: TradeSide; asset_id: string; amount_usd?: number; close?: boolean }) {
    setTrading(true);
    try {
      const response = await api<TradeResponse>(`/api/leagues/${id}/trade`, {
        method: "POST",
        body: payload,
      });
      queryClient.invalidateQueries({ queryKey: ["portfolio", id] });
      queryClient.invalidateQueries({ queryKey: ["league", id] });
      queryClient.invalidateQueries({ queryKey: ["leaderboard", id] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["leagues"] });
      setAmount("");
      setCloseTarget(null);
      toast.success(
        response.notice,
        payload.side === "buy" ? "Buy filled" : payload.side === "short" ? "Short opened" : payload.side === "cover" ? "Short closed" : "Sell filled",
      );
    } catch (error: any) {
      toast.error(error?.message || "Order could not be filled.");
    } finally {
      setTrading(false);
    }
  }

  function submitOrder() {
    if (!selectedAssetId) {
      toast.error("Choose an asset first.");
      return;
    }
    if (amountNum <= 0) {
      toast.error("Enter an amount greater than zero.");
      return;
    }
    if ((side === "buy" || side === "short") && amountNum > cash + 0.005) {
      toast.error(`Only ${money(cash)} virtual cash is available.`);
      return;
    }
    if (side === "short" && selectedHolding) {
      toast.error(`Close your existing ${selectedHolding.symbol} position before opening a short.`);
      return;
    }
    if (side === "buy" && selectedHolding?.side === "short") {
      toast.error(`Cover your ${selectedHolding.symbol} short before buying it.`);
      return;
    }
    if (side === "sell" && !selectedHolding) {
      toast.error("You do not hold that asset.");
      return;
    }
    if (side === "sell" && selectedSide === "short") {
      toast.error("Use Close on the position to cover a short.");
      return;
    }
    if (side === "sell" && selectedHolding && amountNum > positionValue + 0.005) {
      toast.error(`You only hold ${money(positionValue)} of ${selectedHolding.symbol}.`);
      return;
    }
    const close = side === "sell" && positionValue > 0 && amountNum >= positionValue * 0.999;
    placeOrder({
      side,
      asset_id: selectedAssetId,
      amount_usd: close ? undefined : Math.min(amountNum, maxAmount),
      close,
    });
  }

  if (leagueQuery.isLoading || (isAuthenticated && portfolioQuery.isLoading)) {
    return <LoadingPage label="Loading trading desk" />;
  }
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
          title="Sign in to trade"
          description="Use demo mode for instant access. Orders are virtual market orders filled at live CoinGecko prices."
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
          description={(portfolioQuery.error as any)?.message || "You need to be a participant before trading."}
          action={<Link to={`/leagues/${league.id}`}><Button>Go to league</Button></Link>}
        />
      </div>
    );
  }

  const market = eligibleQuery.data?.market || { stale: false, as_of: null };

  return (
    <div className="shell py-7 sm:py-10">
      <Link to={`/leagues/${league.id}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to {league.name}
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">Trading desk</p>
            <StatusBadge phase={league.phase} status={league.status} />
            {locked ? <Badge tone="neutral"><Lock className="h-3 w-3" /> Read-only</Badge> : <Badge tone="success">Market orders open</Badge>}
            {!locked ? <Badge tone="violet">Long & short</Badge> : null}
            {league.is_demo ? <Badge tone="gold">Demo league</Badge> : null}
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">{league.name}</h1>
          <p className="mt-1 text-sm text-muted">
            Virtual USDC · live CoinGecko prices · no real money or wallet funds.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <MarketFreshness market={portfolio ? { stale: portfolio.prices_stale, as_of: portfolio.price_as_of } : market} />
          <Link to={`/leagues/${league.id}`}>
            <Button variant="outline" size="sm" icon={<ArrowRightIcon />}>League</Button>
          </Link>
        </div>
      </div>

      {/* Account header */}
      <div className="mt-5 grid grid-cols-2 divide-x divide-y divide-line border border-line bg-surface sm:grid-cols-4 sm:divide-y-0">
        {[
          { label: "Virtual cash", value: money(cash), hint: `${pct(totalValue ? (cash / totalValue) * 100 : 0, { sign: false })} of equity`, icon: Wallet },
          { label: "Positions", value: money(positionTotal), hint: `${positions.length}/${league.rules.max_assets} assets · ${longCount} long · ${shortCount} short`, icon: Coins },
          { label: "Total equity", value: money(totalValue), hint: `${money(portfolio?.starting_value || capital)} starting`, icon: ArrowUpDown },
          {
            label: isDraft ? "Draft P&L" : "Return",
            value: isDraft ? money(totalValue - capital) : pct(liteReturn),
            hint: isDraft ? "Fills at kick-off" : `${signedMoney(totalValue - (portfolio?.starting_value || capital))} P&L`,
            icon: liteReturn >= 0 ? TrendingUp : TrendingDown,
            tone: liteReturn >= 0 ? "up" : "down",
          },
        ].map((stat, index) => (
          <div key={stat.label} className={cn("p-4", index === 0 && "sm:pl-5")}>
            <div className="flex items-center justify-between gap-2">
              <p className="rule-label">{stat.label}</p>
              <stat.icon className={cn("h-3.5 w-3.5", stat.tone === "up" ? "text-brand-700 dark:text-brand-300" : stat.tone === "down" ? "text-copper" : "text-muted")} />
            </div>
            <p className={cn("mono mt-1.5 text-xl font-semibold", stat.tone === "up" && "metric-up", stat.tone === "down" && "metric-down")}>{stat.value}</p>
            <p className="mt-0.5 text-[10px] text-muted">{stat.hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-elevated/50 px-3 py-2.5 text-[10px] leading-relaxed text-muted">
        <span className="inline-flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {isDraft
            ? "Draft mode: market orders build your portfolio. At kick-off, positions are normalised to your starting capital at the official start prices; cash is preserved as a weight."
            : canTrade
              ? "Live virtual market orders fill immediately at the latest CoinGecko price. Each order counts against your transfer allowance."
              : "Trading is locked for this league. Positions below are read-only."}
        </span>
        {portfolio && portfolio.transfer_budget && !isDraft ? (
          <span className="font-semibold">
            {portfolio.transfer_budget.free_remaining} free transfers left · {portfolio.transfer_budget.used_last_7_days} used
          </span>
        ) : null}
      </div>

      {canTrade ? (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_380px]">
          <div className="min-w-0 space-y-5">
            {/* Positions */}
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
                <div>
                  <h2 className="font-display text-lg font-semibold">Positions</h2>
                  <p className="text-[11px] text-muted">Mark-to-market at the latest CoinGecko price.</p>
                </div>
                <Badge tone="neutral">{positions.length}/{league.rules.max_assets} assets</Badge>
              </div>
              {positions.length ? (
                <>
                  <div className="hidden md:block">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-[9px] font-bold uppercase tracking-[0.12em] text-muted">
                          <th className="py-2.5 pl-4">Asset</th>
                          <th className="py-2.5 text-right">Quantity</th>
                          <th className="py-2.5 text-right">Avg entry</th>
                          <th className="py-2.5 text-right">Last</th>
                          <th className="py-2.5 text-right">Value</th>
                          <th className="py-2.5 text-right">P&L</th>
                          <th className="py-2.5 pr-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {positions.map((position) => (
                          <tr key={position.id} className="table-row">
                            <td className="py-3 pl-4">
                              <button onClick={() => selectAsset(position.id)} className="flex items-center gap-2.5 text-left">
                                <CoinLogo src={position.image} symbol={position.symbol} size={28} />
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-xs font-bold">{position.symbol}</p>
                                    {position.side === "short" ? (
                                      <span className="rounded bg-plum/15 px-1 py-0.5 text-[7px] font-bold uppercase tracking-wide text-plum">Short</span>
                                    ) : null}
                                  </div>
                                  <p className="text-[9px] text-muted">{position.name}</p>
                                  {position.side === "short" && position.liquidation_price ? (
                                    <p className="text-[8px] text-muted">Liq {money(position.liquidation_price, { digits: position.liquidation_price < 1 ? 6 : 2 })}</p>
                                  ) : null}
                                </div>
                              </button>
                            </td>
                            <td className="mono py-3 text-right text-[11px]">{quantityText(position.quantity)}</td>
                            <td className="mono py-3 text-right text-[11px]">{money(position.start_price, { digits: position.start_price < 1 ? 6 : 2 })}</td>
                            <td className="mono py-3 text-right text-[11px]">{money(position.price, { digits: position.price < 1 ? 6 : 2 })}</td>
                            <td className="mono py-3 text-right text-[11px] font-semibold">{money(position.value)}</td>
                            <td className={cn("mono py-3 text-right text-[11px] font-semibold", position.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(position.return_pct)}</td>
                            <td className="py-3 pr-4">
                              <div className="flex justify-end gap-1">
                                {position.side === "short" ? (
                                  <Button size="sm" variant="outline" onClick={() => { setCloseTarget(position); }}>Cover</Button>
                                ) : (
                                  <>
                                    <Button size="sm" variant="ghost" onClick={() => selectAsset(position.id, "buy")}>Buy</Button>
                                    <Button size="sm" variant="outline" onClick={() => { setCloseTarget(position); }}>Close</Button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="divide-y divide-line/70 md:hidden">
                    {positions.map((position) => (
                      <div key={position.id} className="p-3">
                        <div className="flex items-center gap-2.5">
                          <CoinLogo src={position.image} symbol={position.symbol} size={30} />
                          <button onClick={() => selectAsset(position.id)} className="min-w-0 flex-1 text-left">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold">{position.symbol}</p>
                              {position.side === "short" ? (
                                <span className="rounded bg-plum/15 px-1 py-0.5 text-[7px] font-bold uppercase tracking-wide text-plum">Short</span>
                              ) : null}
                            </div>
                            <p className="text-[9px] text-muted">{quantityText(position.quantity)} · avg {money(position.start_price, { digits: 4 })}</p>
                          </button>
                          <div className="text-right">
                            <p className="mono text-xs font-semibold">{money(position.value)}</p>
                            <p className={cn("mono text-[10px] font-semibold", position.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(position.return_pct)}</p>
                          </div>
                        </div>
                        <div className="mt-2 flex gap-2">
                          {position.side === "short" ? (
                            <Button size="sm" variant="outline" className="flex-1" onClick={() => setCloseTarget(position)}>Cover short</Button>
                          ) : (
                            <>
                              <Button size="sm" variant="outline" className="flex-1" onClick={() => selectAsset(position.id, "buy")}>Buy more</Button>
                              <Button size="sm" variant="outline" className="flex-1" onClick={() => setCloseTarget(position)}>Close position</Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="p-6">
                  <EmptyState
                    icon={<Coins className="h-5 w-5" />}
                    title="No open positions"
                    description="Use the order ticket to buy your first virtual asset. Your cash is ready."
                    action={<Button size="sm" onClick={() => selectAsset(eligible[0]?.id, "buy")} disabled={!eligible.length}>Choose an asset</Button>}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[10px] text-muted">
                <span>Cash is included in equity and earns 0%.</span>
                <span className="mono">Equity {money(totalValue)}</span>
              </div>
            </Card>

            {/* Market list */}
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold">Market</h2>
                  <p className="text-[11px] text-muted">Eligible assets for this league. Select one to trade.</p>
                </div>
                <Badge tone="info">{eligible.length} assets</Badge>
              </div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search symbol or name" className="pl-8 text-xs" />
                </div>
                <select value={category} onChange={(event) => setCategory(event.target.value)} className="input text-xs sm:w-48">
                  <option value="all">All categories</option>
                  {categoryOptions.map((option) => <option key={option} value={option}>{option.replace(/-/g, " ")}</option>)}
                </select>
              </div>
              <div className="mt-2 max-h-[410px] space-y-0.5 overflow-y-auto thin-scroll">
                {filteredEligible.map((asset) => (
                  <CoinRow
                    key={asset.id}
                    asset={asset}
                    onClick={() => selectAsset(asset.id, "buy")}
                    right={
                      <Button
                        size="sm"
                        variant={selectedAssetId === asset.id ? "secondary" : "ghost"}
                        onClick={() => selectAsset(asset.id, "buy")}
                      >
                        {selectedAssetId === asset.id ? "Selected" : "Trade"}
                      </Button>
                    }
                  />
                ))}
                {!filteredEligible.length ? <p className="py-8 text-center text-xs text-muted">No eligible assets match.</p> : null}
              </div>
              <DataSourceNote market={eligibleQuery.data?.market} className="mt-2" />
            </Card>

            {/* Orders */}
            <OrderHistory portfolio={portfolio} />
          </div>

          {/* Ticket */}
          <aside className="order-first space-y-4 lg:order-none lg:sticky lg:top-24 lg:self-start">
            <Card id="trade-ticket" className="overflow-visible">
              <div className="border-b border-line p-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-semibold">Order ticket</h2>
                  <Badge tone="neutral">Market</Badge>
                </div>
                <p className="mt-0.5 text-[10px] text-muted">Instant fill · no fees · virtual only</p>
              </div>
              <div className="p-4">
                <div className="grid grid-cols-3 rounded-xl bg-elevated p-1 ring-1 ring-line">
                  {(["buy", "sell", "short"] as OrderSide[]).map((value) => (
                    <button
                      key={value}
                      onClick={() => chooseSide(value)}
                      className={cn(
                        "rounded-lg py-2 text-xs font-bold uppercase tracking-wide transition",
                        side === value
                          ? value === "buy"
                            ? "bg-action-600 text-[#f7f3e9] shadow-sm"
                            : value === "short"
                              ? "bg-plum text-[#fbf8f1] shadow-sm"
                              : "bg-coral text-[#fbf8f1] shadow-sm"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {value}
                    </button>
                  ))}
                </div>

                <div className="mt-4">
                  <label className="label">Asset</label>
                  <select
                    value={selectedAssetId || ""}
                    onChange={(event) => { setSelectedAssetId(event.target.value); setAmount(""); }}
                    className="input text-xs"
                  >
                    <option value="" disabled>Select an asset</option>
                    {eligible.map((asset) => (
                      <option key={asset.id} value={asset.id}>{asset.symbol} — {asset.name}</option>
                    ))}
                  </select>
                  {selectedMarket ? (
                    <div className="mt-2 flex items-center justify-between rounded-lg border border-line bg-elevated/40 px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <CoinLogo src={selectedMarket.image} symbol={selectedMarket.symbol} size={22} />
                        <span className="text-xs font-bold">{selectedMarket.symbol}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="mono text-[11px] font-semibold">{money(selectedPrice, { digits: selectedPrice < 1 ? 6 : 2 })}</p>
                          <p className={cn("mono text-[9px] font-semibold", selectedChange >= 0 ? "metric-up" : "metric-down")}>{pct(selectedChange)}</p>
                        </div>
                        <button
                          onClick={() => setAssetModal(selectedMarket)}
                          className="rounded border border-line px-1.5 py-1 text-[8px] font-bold uppercase tracking-wide text-muted hover:border-action-500 hover:text-ink"
                        >
                          Chart
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4">
                  <div className="flex items-baseline justify-between">
                    <label className="label mb-0">{side === "short" ? "Collateral (virtual USD)" : "Amount (virtual USD)"}</label>
                    <span className="text-[10px] text-muted">
                      {side === "sell" ? `${money(positionValue)} position` : `${money(cash)} cash`}
                    </span>
                  </div>
                  <div className="relative mt-1.5">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
                    <Input
                      type="number"
                      min="0"
                      max={maxAmount > 0 ? maxAmount : undefined}
                      step="0.01"
                      inputMode="decimal"
                      autoComplete="off"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") submitOrder();
                      }}
                      placeholder="0.00"
                      aria-label="Order amount in virtual USD"
                      className="pl-7 text-base font-semibold"
                    />
                  </div>
                  {amountNum > 0 && (side === "buy" || side === "short") && amountNum > cash + 0.005 ? (
                    <p className="mt-1.5 text-[10px] font-semibold text-coral">
                      Only {money(cash)} virtual cash is available.
                    </p>
                  ) : null}
                  {side === "short" && selectedHolding ? (
                    <p className="mt-1.5 text-[10px] font-semibold text-coral">
                      Close your existing {selectedHolding.symbol} position before opening a short.
                    </p>
                  ) : null}
                  {side === "buy" && selectedHolding && selectedSide === "short" ? (
                    <p className="mt-1.5 text-[10px] font-semibold text-coral">
                      You are short this asset. Cover the short before buying it.
                    </p>
                  ) : null}
                  {side === "sell" && selectedHolding && selectedSide === "short" ? (
                    <p className="mt-1.5 text-[10px] font-semibold text-coral">
                      This is a short. Use Close on the position to cover it.
                    </p>
                  ) : null}
                  {amountNum > 0 && side === "sell" && selectedHolding && selectedSide === "long" && amountNum > positionValue + 0.005 ? (
                    <p className="mt-1.5 text-[10px] font-semibold text-coral">
                      You only hold {money(positionValue)} of {selectedMarket?.symbol}.
                    </p>
                  ) : null}
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {[0.25, 0.5, 0.75, 1].map((fraction) => (
                      <button
                        key={fraction}
                        onClick={() => setQuick(fraction)}
                        disabled={maxAmount <= 0}
                        className="rounded-md border border-line py-1.5 text-[10px] font-semibold text-muted transition hover:border-brand-600/40 hover:text-ink disabled:opacity-40"
                      >
                        {fraction === 1 ? "Max" : `${fraction * 100}%`}
                      </button>
                    ))}
                  </div>
                </div>

                {side === "sell" && !selectedHolding ? (
                  <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
                    You don't hold {selectedMarket?.symbol || "this asset"}. Switch to Buy to open a position.
                  </p>
                ) : null}
                {side === "short" ? (
                  <p className="mt-3 rounded-lg bg-plum/10 px-3 py-2 text-[10px] leading-relaxed text-plum">
                    Fully collateralized 1x short. Max loss is the collateral; the position closes at 2× entry.
                  </p>
                ) : null}

                <div className="mt-4 space-y-1.5 rounded-xl border border-line bg-elevated/40 p-3 text-[10px]">
                  {side === "short" ? (
                    <>
                      <div className="flex justify-between"><span className="text-muted">Fill price</span><span className="mono font-semibold">{money(selectedPrice, { digits: selectedPrice < 1 ? 6 : 2 })}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Short size</span><span className="mono font-semibold">{quantityText(estimatedQty)} {selectedMarket?.symbol}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Liquidation at 2×</span><span className="mono font-semibold">{money(shortLiquidation, { digits: shortLiquidation < 1 ? 6 : 2 })}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Max loss</span><span className="mono font-semibold text-copper">{money(effectiveAmount)}</span></div>
                      <div className="flex justify-between"><span className="text-muted">If price falls 10%</span><span className="mono font-semibold metric-up">+{money(effectiveAmount * 0.1)}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Cash after</span><span className="mono font-semibold">{money(cashAfter)}</span></div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between"><span className="text-muted">Fill price</span><span className="mono font-semibold">{money(selectedPrice, { digits: selectedPrice < 1 ? 6 : 2 })}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Estimated quantity</span><span className="mono font-semibold">{quantityText(estimatedQty)} {selectedMarket?.symbol}</span></div>
                      <div className="flex justify-between"><span className="text-muted">Cash after</span><span className="mono font-semibold">{money(cashAfter)}</span></div>
                      {side === "sell" && selectedHolding ? (
                        <div className="flex justify-between"><span className="text-muted">Unrealised P&L</span><span className={cn("mono font-semibold", selectedHolding.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(selectedHolding.return_pct)}</span></div>
                      ) : null}
                    </>
                  )}
                </div>

                <Button
                  className={cn(
                    "mt-4 w-full",
                    side === "sell" && "bg-coral hover:bg-[#c74625] dark:bg-[#ff8a6b] dark:text-[#171711]",
                    side === "short" && "bg-plum hover:bg-plum/90",
                  )}
                  size="lg"
                  onClick={submitOrder}
                  loading={trading}
                  disabled={
                    !selectedMarket ||
                    amountNum <= 0 ||
                    (side === "sell" && !selectedHolding) ||
                    (side === "sell" && selectedSide === "short") ||
                    (side === "buy" && selectedHolding?.side === "short") ||
                    (side === "short" && Boolean(selectedHolding)) ||
                    ((side === "buy" || side === "short") && amountNum > cash + 0.005) ||
                    (side === "sell" && Boolean(selectedHolding) && selectedSide === "long" && amountNum > positionValue + 0.005)
                  }
                  icon={side === "buy" ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                >
                  {side === "buy"
                    ? `Buy ${selectedMarket?.symbol || ""}`
                    : side === "short"
                      ? `Short ${selectedMarket?.symbol || ""}`
                      : `Sell ${selectedMarket?.symbol || ""}`}
                </Button>
                <p className="mt-2 text-center text-[9px] leading-relaxed text-muted">
                  Simulated market order. No real asset is bought or sold.
                </p>
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Portfolio mix</h3>
                <span className="text-[10px] text-muted">{positions.length} assets + cash</span>
              </div>
              <AllocationDonut
                assets={[
                  ...positions.map((position) => ({ symbol: position.symbol, value: position.value, allocation_pct: position.weight_pct })),
                  ...(cash > 0 ? [{ symbol: "CASH", value: cash, allocation_pct: totalValue ? (cash / totalValue) * 100 : 0 }] : []),
                ]}
                centerValue={money(totalValue, { digits: 0 })}
                height={190}
              />
              <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] text-muted">
                <span className="chip">Cash {money(cash)}</span>
                {portfolio?.realized_pnl ? <span className={cn("chip", portfolio.realized_pnl >= 0 ? "text-brand-700 dark:text-brand-300" : "text-copper")}>Realised {signedMoney(portfolio.realized_pnl)}</span> : null}
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-brand-700 dark:text-brand-300" />
                <h3 className="text-sm font-bold">How this works</h3>
              </div>
              <ul className="mt-2 space-y-1.5 text-[10px] leading-relaxed text-muted">
                <li>• Orders fill at the latest CoinGecko price.</li>
                <li>• Cash comes from your virtual budget or from selling positions.</li>
                <li>• Shorts are fully collateralized: max loss is the collateral; liquidation at 2× entry.</li>
                <li>• Max {league.rules.max_assets} assets.</li>
                <li>• {league.rules.transfer_rules.free_transfers_per_week ?? 5} free transfers per week after kick-off; extras carry a {league.rules.transfer_rules.extra_transfer_penalty_pct ?? 0.5}% penalty.</li>
                <li>• Trading locks {league.rules.transfer_rules.lock_before_end_hours ?? 24}h before settlement.</li>
              </ul>
            </Card>
          </aside>
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            {positions.length ? (
              <Card className="overflow-hidden">
                <div className="border-b border-line p-4">
                  <h2 className="font-display text-lg font-semibold">Final positions</h2>
                  <p className="text-[11px] text-muted">{locked ? "Read-only. Trading is closed." : "Your submitted portfolio."}</p>
                </div>
                <div className="divide-y divide-line/70">
                  {positions.map((position) => (
                    <div key={position.id} className="flex items-center gap-3 p-4">
                      <CoinLogo src={position.image} symbol={position.symbol} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold">{position.symbol}</p>
                          <p className="mono text-xs font-semibold">{money(position.value)}</p>
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted">{quantityText(position.quantity)} @ {money(position.start_price, { digits: 4 })} · weight {position.weight_pct.toFixed(1)}%</p>
                        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line/60">
                          <div className="h-full rounded-full bg-action-600 dark:bg-action-300" style={{ width: `${position.weight_pct}%` }} />
                        </div>
                      </div>
                      <p className={cn("mono text-xs font-semibold", position.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(position.return_pct)}</p>
                    </div>
                  ))}
                </div>
              </Card>
            ) : (
              <Card className="p-6">
                <EmptyState
                  icon={<Lock className="h-5 w-5" />}
                  title="No portfolio submitted"
                  description="This player joined without a portfolio before kick-off, so no positions were filled."
                />
              </Card>
            )}
            <OrderHistory portfolio={portfolio} />
          </div>
          <aside className="space-y-4">
            <Card className="p-4">
              <h3 className="text-sm font-bold">Performance</h3>
              <div className="mt-3 space-y-2 text-[11px]">
                <div className="flex justify-between"><span className="text-muted">Virtual cash</span><span className="mono font-semibold">{money(portfolio?.cash_balance || 0)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Positions</span><span className="mono font-semibold">{money(positionTotal)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Equity</span><span className="mono font-semibold">{money(totalValue)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Return</span><span className={cn("mono font-semibold", liteReturn >= 0 ? "metric-up" : "metric-down")}>{pct(liteReturn)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Realised P&L</span><span className={cn("mono font-semibold", (portfolio?.realized_pnl || 0) >= 0 ? "metric-up" : "metric-down")}>{signedMoney(portfolio?.realized_pnl || 0)}</span></div>
              </div>
              {portfolio?.edit_locked_reason ? (
                <p className="mt-3 rounded-lg bg-elevated px-2.5 py-2 text-[10px] leading-relaxed text-muted">{portfolio.edit_locked_reason}</p>
              ) : null}
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2"><Lock className="h-4 w-4 text-muted" /><h3 className="text-sm font-bold">Why trading is closed</h3></div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted">
                Portfolios lock {league.rules.transfer_rules.lock_before_end_hours ?? 24} hours before settlement.
                {league.status === "completed" ? " This league has already settled." : " The final standings use the locked positions."}
              </p>
            </Card>
          </aside>
        </div>
      )}

      {/* Asset chart */}
      <Modal
        open={Boolean(assetModal)}
        onClose={() => setAssetModal(null)}
        title={assetModal ? `${assetModal.name} (${assetModal.symbol})` : "Asset"}
        description={assetModal ? `Market cap ${money(assetModal.market_cap, { compact: true })} · 24h volume ${money(assetModal.volume_24h, { compact: true })}` : ""}
        size="lg"
      >
        {assetModal ? (() => {
          const isLiveSelected = assetModal.id === selectedAssetId;
          const modalPrice = isLiveSelected ? selectedPrice : assetModal.price;
          const modalChange = isLiveSelected ? selectedChange : assetModal.change_24h;
          const modalPosition = positionMap.get(assetModal.id);
          return (
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <CoinLogo src={assetModal.image} symbol={assetModal.symbol} size={44} />
                <div>
                  <div className="flex items-center gap-2">
                    <p className="mono text-xl font-semibold">{money(modalPrice, { digits: modalPrice < 1 ? 6 : 2 })}</p>
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-600/10 px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">
                      <span className="relative flex h-1.5 w-1.5"><span className="absolute h-full w-full animate-ping rounded-full bg-brand-600 opacity-40" /><span className="relative h-1.5 w-1.5 rounded-full bg-brand-600" /></span>
                      Live
                    </span>
                  </div>
                  <p className={cn("text-xs font-semibold", (modalChange || 0) >= 0 ? "metric-up" : "metric-down")}>{pct(modalChange || 0)} · 24h</p>
                </div>
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => { selectAsset(assetModal.id, "buy"); setAssetModal(null); }} icon={<ArrowUpRight className="h-3.5 w-3.5" />}>Buy</Button>
                  <Button size="sm" variant="outline" onClick={() => { selectAsset(assetModal.id, "short"); setAssetModal(null); }} icon={<ArrowDownRight className="h-3.5 w-3.5" />}>Short</Button>
                  {modalPosition ? (
                    modalPosition.side === "short" ? (
                      <Button size="sm" variant="outline" onClick={() => { setCloseTarget(modalPosition); setAssetModal(null); }}>Cover</Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => { selectAsset(assetModal.id, "sell"); setAssetModal(null); }} icon={<ArrowDownRight className="h-3.5 w-3.5" />}>Sell</Button>
                    )
                  ) : null}
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <div className="flex gap-1">
                  {(["1", "7"] as const).map((days) => (
                    <button
                      key={days}
                      onClick={() => setChartDays(days)}
                      className={cn(
                        "rounded border px-2 py-1 text-[9px] font-bold uppercase tracking-wide transition",
                        chartDays === days
                          ? "border-action-500/50 bg-action-500/10 text-action-700 dark:text-[#bcc4ff]"
                          : "border-line text-muted hover:text-ink",
                      )}
                    >
                      {days === "1" ? "24H" : "7D"}
                    </button>
                  ))}
                </div>
                <span className="flex items-center gap-1.5 text-[9px] text-muted">
                  {chartQuery.isFetching ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-action-500" /> : null}
                  Auto-refresh 30s · CoinGecko
                </span>
              </div>
              <div className="mt-2">
                {chartQuery.isLoading ? <div className="skeleton h-52" /> : <AssetChart points={chartQuery.data?.chart?.points || []} height={220} color="#2c3aa8" />}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {assetModal.network ? <span className="chip">{assetModal.network}</span> : null}
                {assetModal.categories?.slice(0, 4).map((value) => <span key={value} className="chip">{value.replace(/-/g, " ")}</span>)}
              </div>
              <p className="mt-3 text-[10px] text-muted">Data by CoinGecko API. This is a simulated order ticket; no real asset changes hands.</p>
            </div>
          );
        })() : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => {
          if (!closeTarget) return;
          placeOrder({
            side: closeTarget.side === "short" ? "cover" : "sell",
            asset_id: closeTarget.id,
            close: true,
          });
        }}
        title={closeTarget?.side === "short" ? `Cover ${closeTarget?.symbol || ""} short?` : `Close ${closeTarget?.symbol || ""} position?`}
        description={
          <div className="space-y-2">
            {closeTarget?.side === "short" ? (
              <>
                <p>This buys back your short of <span className="font-bold text-ink">{quantityText(closeTarget?.quantity || 0)} {closeTarget?.symbol}</span> at the latest market price.</p>
                <p className="text-[10px]">Collateral committed: <span className="mono font-semibold text-ink">{money(closeTarget?.collateral_usd || 0)}</span>. Estimated value returned: <span className="mono font-semibold text-ink">{money(closeTarget?.value || 0)}</span>.</p>
                <p className="text-[10px] text-copper">If the price has reached 2× entry, the collateral is already lost.</p>
              </>
            ) : (
              <>
                <p>This sells your entire position of <span className="font-bold text-ink">{quantityText(closeTarget?.quantity || 0)} {closeTarget?.symbol}</span> at the latest market price.</p>
                <p className="text-[10px]">Estimated proceeds: <span className="mono font-semibold text-ink">{money(closeTarget?.value || 0)}</span> virtual USD.</p>
              </>
            )}
            <p className="text-[10px]">
              {league.status === "live" ? "This counts as a transfer and may carry a penalty." : "It remains part of your draft portfolio until kick-off."}
            </p>
          </div>
        }
        confirmLabel={closeTarget?.side === "short" ? "Cover short" : "Close position"}
        tone="danger"
        loading={trading}
      />
    </div>
  );
}

function OrderHistory({ portfolio }: { portfolio?: Portfolio | null }) {
  const transactions = portfolio?.transactions || [];
  if (!transactions.length) {
    return (
      <Card className="p-4">
        <h2 className="font-display text-lg font-semibold">Order history</h2>
        <p className="mt-2 text-[11px] text-muted">No orders yet. Your fills will appear here.</p>
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Order history</h2>
          <p className="text-[11px] text-muted">Every buy, sell, short, cover, transfer and settlement.</p>
        </div>
        <Badge tone="neutral">{transactions.length}</Badge>
      </div>
      <div className="divide-y divide-line/70">
        {transactions.slice(0, 25).map((tx) => {
          const isBuy = tx.kind === "buy" || tx.kind === "initial_buy";
          const isSell = tx.kind === "sell";
          const isShort = tx.kind === "short";
          const isCover = tx.kind === "cover";
          const isLiquidation = tx.kind === "liquidation";
          const label = isBuy ? "Buy" : isSell ? "Sell" : isShort ? "Short" : isCover ? "Cover" : isLiquidation ? "Liquidated" : tx.kind.replace(/_/g, " ");
          return (
            <div key={tx.id} className="flex items-start gap-2.5 px-4 py-2.5">
              <span className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded",
                isBuy ? "bg-brand-600/10 text-brand-700 dark:text-brand-300" : isShort ? "bg-plum/10 text-plum" : isSell || isCover || isLiquidation ? "bg-copper/10 text-copper" : "bg-elevated text-muted",
              )}>
                {isBuy ? <ArrowUpRight className="h-3 w-3" /> : isSell || isShort || isCover || isLiquidation ? <ArrowDownRight className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[11px] font-semibold capitalize">
                    {label} {tx.symbol || ""}
                  </p>
                  {tx.penalty_pct ? <span className="rounded bg-amber-500/10 px-1 text-[8px] font-bold text-amber-700 dark:text-amber-300">−{tx.penalty_pct}% penalty</span> : null}
                </div>
                <p className="mt-0.5 text-[9px] leading-relaxed text-muted">
                  {tx.quantity_delta ? `${quantityText(Math.abs(tx.quantity_delta))} ${tx.symbol || ""} @ ${money(tx.price_usd, { digits: 4 })} · ` : ""}
                  {tx.note}
                </p>
                <p className="mt-0.5 text-[8px] text-muted">{relativeTime(tx.created_at)}</p>
              </div>
              <div className="text-right">
                <p className="mono text-[10px] font-semibold">{tx.value_usd ? money(tx.value_usd) : "—"}</p>
                {tx.realized_pnl ? <p className={cn("mono text-[9px]", tx.realized_pnl >= 0 ? "metric-up" : "metric-down")}>{signedMoney(tx.realized_pnl)}</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ArrowRightIcon() {
  return <ArrowUpRight className="h-3.5 w-3.5 rotate-45" />;
}
