import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Coins,
  Filter,
  Globe2,
  Lock,
  Plus,
  Search,
  Sparkles,
  Target,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { api, qs } from "../lib/api";
import { useDebounce } from "../lib/hooks";
import { useSession } from "../lib/session";
import type { MarketAsset } from "../lib/types";
import { cn, money } from "../lib/utils";
import { useToast } from "../lib/toast";
import { CoinRow } from "../components/MarketBits";
import {
  Badge,
  Button,
  Card,
  CategoryBadge,
  CoinLogo,
  Input,
  Select,
  Textarea,
} from "../components/ui";

const PRESETS = [
  { id: "all", label: "All Crypto", description: "The whole liquid market", icon: Globe2, color: "blue" },
  { id: "ai", label: "AI", description: "Agents, compute, intelligence", icon: Sparkles, color: "violet" },
  { id: "meme", label: "Meme", description: "Community chaos", icon: Sparkles, color: "amber" },
  { id: "defi", label: "DeFi", description: "On-chain finance", icon: Coins, color: "teal" },
  { id: "gaming", label: "Gaming", description: "GameFi and play-to-own", icon: Target, color: "rose" },
  { id: "solana", label: "Solana", description: "The Solana ecosystem", icon: Globe2, color: "green" },
  { id: "rwa", label: "RWA", description: "Real-world assets", icon: Globe2, color: "indigo" },
  { id: "microcap", label: "Microcap", description: "Under $50M market cap", icon: Target, color: "orange" },
  { id: "smallcap", label: "Small-cap", description: "$50M–$500M", icon: Target, color: "sky" },
];

const PRESET_DEFAULTS: Record<string, any> = {
  all: { categories: [], min_market_cap: null, max_market_cap: null, min_volume_24h: 100000, exclude_stablecoins: true },
  ai: { categories: ["artificial-intelligence"], min_market_cap: null, max_market_cap: null, min_volume_24h: 100000, exclude_stablecoins: true },
  meme: { categories: ["meme-token"], min_market_cap: null, max_market_cap: null, min_volume_24h: 100000, exclude_stablecoins: true },
  defi: { categories: ["decentralized-finance-defi"], min_market_cap: null, max_market_cap: null, min_volume_24h: 100000, exclude_stablecoins: true },
  gaming: { categories: ["gaming"], min_market_cap: null, max_market_cap: null, min_volume_24h: 50000, exclude_stablecoins: true },
  solana: { categories: ["solana-ecosystem"], min_market_cap: null, max_market_cap: null, min_volume_24h: 100000, exclude_stablecoins: true },
  rwa: { categories: ["real-world-assets-rwa"], min_market_cap: null, max_market_cap: null, min_volume_24h: 25000, exclude_stablecoins: true },
  microcap: { categories: [], min_market_cap: 1000000, max_market_cap: 50000000, min_volume_24h: 100000, exclude_stablecoins: true },
  smallcap: { categories: [], min_market_cap: 50000000, max_market_cap: 500000000, min_volume_24h: 100000, exclude_stablecoins: true },
};

const CATEGORY_OPTIONS = [
  { id: "artificial-intelligence", label: "AI" },
  { id: "decentralized-finance-defi", label: "DeFi" },
  { id: "gaming", label: "Gaming" },
  { id: "meme-token", label: "Meme" },
  { id: "layer-1", label: "Layer 1" },
  { id: "layer-2", label: "Layer 2" },
  { id: "real-world-assets-rwa", label: "RWA" },
  { id: "solana-ecosystem", label: "Solana" },
];

const NETWORKS = ["Solana", "Ethereum", "BNB Chain", "Bitcoin", "Base", "Arbitrum", "Optimism", "Polygon", "Avalanche", "Sui", "Aptos", "TON", "Tron", "Cardano", "Cosmos", "Other"];

const STEPS = [
  { id: 1, label: "League basics" },
  { id: 2, label: "Market filter" },
  { id: 3, label: "Review" },
];

export function CreateLeague() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { isAuthenticated, openAuth, isDemo } = useSession();
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [excludeSearch, setExcludeSearch] = useState("");
  const [excludedMeta, setExcludedMeta] = useState<Record<string, MarketAsset>>({});
  const debouncedExclude = useDebounce(excludeSearch, 300);

  const [form, setForm] = useState({
    name: "",
    description: "",
    visibility: "public" as "public" | "private",
    category: "all",
    entry_fee_usd: 10,
    starting_capital: 10000,
    max_participants: 20,
    min_participants: 2,
    max_assets: 5,
    duration_hours: 168,
    start_in_hours: 1,
    prize_structure: "top_three",
    show_portfolios: true,
    eligibility: {
      preset: "all",
      categories: [] as string[],
      networks: [] as string[],
      min_market_cap: null as number | null,
      max_market_cap: null as number | null,
      min_volume_24h: 100000 as number | null,
      exclude_stablecoins: true,
      excluded_asset_ids: [] as string[],
    },
  });

  function patch(patchValue: Partial<typeof form>) {
    setForm((current) => ({ ...current, ...patchValue }));
  }

  function patchEligibility(patchValue: Partial<typeof form.eligibility>) {
    setForm((current) => ({ ...current, eligibility: { ...current.eligibility, ...patchValue } }));
  }

  function choosePreset(preset: string) {
    const defaults = PRESET_DEFAULTS[preset];
    setForm((current) => ({
      ...current,
      category: preset,
      eligibility: {
        ...current.eligibility,
        preset,
        ...defaults,
        excluded_asset_ids: current.eligibility.excluded_asset_ids,
        networks: preset === "solana" ? ["Solana"] : current.eligibility.networks,
      },
    }));
  }

  const eligibilityPayload = useMemo(
    () => ({
      eligibility: {
        ...form.eligibility,
        preset: form.category,
        label: PRESETS.find((p) => p.id === form.category)?.label,
      },
    }),
    [form.eligibility, form.category],
  );

  const configQuery = useQuery<{ mode: "devnet" | "simulated"; platform_fee_bps: number }>({
    queryKey: ["solana-config"],
    queryFn: () => api("/api/solana/config"),
    staleTime: 60000,
  });
  const devnetMode = configQuery.data?.mode === "devnet";
  const preview = useQuery<{ count: number; sample: MarketAsset[]; market: any; eligibility: any }>({
    queryKey: ["eligibility-preview", JSON.stringify(eligibilityPayload)],
    queryFn: () => api("/api/market/eligibility/preview", { method: "POST", body: eligibilityPayload }),
    enabled: step >= 2,
    staleTime: 60_000,
  });

  const excludeResults = useQuery<{ assets: MarketAsset[] }>({
    queryKey: ["exclude-search", debouncedExclude],
    queryFn: () => api(`/api/market/assets${qs({ search: debouncedExclude, limit: 6 })}`),
    enabled: debouncedExclude.length > 1,
    staleTime: 60_000,
  });

  const excludedAssets = useMemo(() => {
    return form.eligibility.excluded_asset_ids
      .map((assetId) => excludedMeta[assetId] || preview.data?.sample?.find((asset) => asset.id === assetId))
      .filter(Boolean) as MarketAsset[];
  }, [excludedMeta, preview.data, form.eligibility.excluded_asset_ids]);

  const summaryPrizePool = Number(form.entry_fee_usd) * Number(form.max_participants);
  const startLabel =
    form.start_in_hours < 1
      ? `${Math.round(form.start_in_hours * 60)} minutes`
      : form.start_in_hours < 24
        ? `${form.start_in_hours} hour${form.start_in_hours === 1 ? "" : "s"}`
        : `${Math.round(form.start_in_hours / 24)} days`;

  function validateStepOne() {
    if (form.name.trim().length < 3) return "Give your league a name of at least 3 characters.";
    if (form.name.trim().length > 80) return "League names are limited to 80 characters.";
    if (Number(form.max_participants) < 2) return "A league needs at least 2 seats.";
    if (Number(form.min_participants) > Number(form.max_participants)) return "Minimum players cannot exceed maximum players.";
    if (Number(form.starting_capital) < 100) return "Starting capital must be at least $100.";
    return null;
  }

  function next() {
    setError(null);
    if (step === 1) {
      const message = validateStepOne();
      if (message) {
        setError(message);
        return;
      }
    }
    if (step === 2 && preview.data && preview.data.count === 0) {
      setError("No assets match those filters. Broaden the market filter before continuing.");
      return;
    }
    setStep((current) => Math.min(3, current + 1));
  }

  async function submit() {
    setError(null);
    if (!isAuthenticated) {
      openAuth();
      return;
    }
    setSubmitting(true);
    try {
      const response = await api<{ league: { id: string; invite_code?: string }; invite_url: string }>("/api/leagues", {
        method: "POST",
        body: {
          ...form,
          eligibility: { ...form.eligibility, preset: form.category },
        },
      });
      queryClient.invalidateQueries({ queryKey: ["leagues"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(`Invitation code ${response.league.invite_code || ""}. Share it to fill the table.`, "League created");
      navigate(`/leagues/${response.league.id}?tab=rules`);
    } catch (e: any) {
      setError(e?.message || "Could not create the league.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="shell py-7 sm:py-10">
      <Link to="/leagues" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> All leagues
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Commissioner mode</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Create a league</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            Set the market, the rules and the prize table. We'll generate an invitation link.
            {devnetMode
              ? " Paid leagues collect Devnet USDC entry fees into an on-chain escrow."
              : " Entry fees and prizes are simulated."}
          </p>
        </div>
        <Badge tone={devnetMode ? "success" : "gold"}>
          {devnetMode ? "Devnet USDC escrow" : "Simulated USDC only"}
        </Badge>
      </div>

      <div className="mt-6 flex items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-2">
        {STEPS.map((item, index) => (
          <div key={item.id} className="flex flex-1 items-center gap-2">
            <button
              onClick={() => (item.id < step ? setStep(item.id) : next())}
              className={cn(
                "flex min-w-max flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left transition",
                step === item.id ? "bg-brand-500/10" : "hover:bg-elevated",
              )}
            >
              <span className={cn("flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold", step > item.id ? "bg-emerald-500 text-white" : step === item.id ? "bg-brand-600 text-white" : "bg-elevated text-muted ring-1 ring-line")}>
                {step > item.id ? <Check className="h-3 w-3" /> : item.id}
              </span>
              <span className={cn("text-xs font-bold", step === item.id ? "text-ink" : "text-muted")}>{item.label}</span>
            </button>
            {index < STEPS.length - 1 ? <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted sm:block" /> : null}
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_330px]">
        <div className="min-w-0 space-y-4">
          {step === 1 ? (
            <>
              <Card className="p-4 sm:p-5">
                <h2 className="text-base font-bold">The basics</h2>
                <p className="mt-0.5 text-[11px] text-muted">This is what players see first.</p>
                <div className="mt-4 space-y-4">
                  <div>
                    <label className="label">League name</label>
                    <Input value={form.name} onChange={(event) => patch({ name: event.target.value })} maxLength={80} placeholder="e.g. Friday Night Microcaps" />
                    <p className="mt-1 text-right text-[10px] text-muted">{form.name.length}/80</p>
                  </div>
                  <div>
                    <label className="label">Description</label>
                    <Textarea value={form.description} onChange={(event) => patch({ description: event.target.value })} maxLength={600} placeholder="What's the vibe? Any house rules? Tell players what makes this league different." />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">Visibility</label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { value: "public", label: "Public", icon: Globe2 },
                          { value: "private", label: "Private", icon: Lock },
                        ].map((option) => (
                          <button
                            key={option.value}
                            onClick={() => patch({ visibility: option.value as "public" | "private" })}
                            className={cn(
                              "flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-semibold transition",
                              form.visibility === option.value ? "border-brand-500/40 bg-brand-500/5 text-ink" : "border-line text-muted hover:text-ink",
                            )}
                          >
                            <option.icon className="h-3.5 w-3.5" /> {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="label">Entry fee ({devnetMode ? "Devnet USDC" : "simulated"})</label>
                      <Select value={String(form.entry_fee_usd)} onChange={(event) => patch({ entry_fee_usd: Number(event.target.value) })}>
                        <option value="0">Free entry</option>
                        {[5, 10, 25, 50].map((fee) => (
                          <option key={fee} value={fee}>
                            ${fee} {devnetMode ? "Devnet USDC" : "demo credit"}
                          </option>
                        ))}
                      </Select>
                      {devnetMode && form.entry_fee_usd > 0 && !isDemo ? (
                        <p className="mt-1 text-[10px] leading-relaxed text-muted">
                          Entry fees are paid in Devnet USDC into the on-chain escrow. Platform fee:{" "}
                          {((configQuery.data?.platform_fee_bps || 500) / 100).toFixed(1)}% deducted at settlement.
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <h2 className="text-base font-bold">Competition format</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Duration</label>
                    <Select value={String(form.duration_hours)} onChange={(event) => patch({ duration_hours: Number(event.target.value) })}>
                      <option value="24">24 hours</option>
                      <option value="72">3 days</option>
                      <option value="168">7 days</option>
                      <option value="336">14 days</option>
                      <option value="720">30 days</option>
                    </Select>
                  </div>
                  <div>
                    <label className="label">Kick-off</label>
                    <Select value={String(form.start_in_hours)} onChange={(event) => patch({ start_in_hours: Number(event.target.value) })}>
                      <option value="0.5">In 30 minutes</option>
                      <option value="1">In 1 hour</option>
                      <option value="6">In 6 hours</option>
                      <option value="24">Tomorrow</option>
                      <option value="72">In 3 days</option>
                    </Select>
                  </div>
                  <div>
                    <label className="label">Starting capital</label>
                    <Select value={String(form.starting_capital)} onChange={(event) => patch({ starting_capital: Number(event.target.value) })}>
                      <option value="1000">$1,000 virtual</option>
                      <option value="5000">$5,000 virtual</option>
                      <option value="10000">$10,000 virtual</option>
                      <option value="25000">$25,000 virtual</option>
                      <option value="100000">$100,000 virtual</option>
                    </Select>
                  </div>
                  <div>
                    <label className="label">Max assets per portfolio</label>
                    <Select value={String(form.max_assets)} onChange={(event) => patch({ max_assets: Number(event.target.value) })}>
                      {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} assets</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="label">Maximum players</label>
                    <Input type="number" min={2} max={100} value={form.max_participants} onChange={(event) => patch({ max_participants: Number(event.target.value) })} />
                  </div>
                  <div>
                    <label className="label">Minimum players to start</label>
                    <Input type="number" min={1} max={100} value={form.min_participants} onChange={(event) => patch({ min_participants: Number(event.target.value) })} />
                  </div>
                </div>
                <div className="mt-4">
                  <label className="label">Prize distribution</label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { value: "winner_takes_all", title: "Winner takes all", split: "100%" },
                      { value: "top_two", title: "Top two", split: "70 / 30" },
                      { value: "top_three", title: "Top three", split: "60 / 25 / 15" },
                    ].map((option) => (
                      <button
                        key={option.value}
                        onClick={() => patch({ prize_structure: option.value })}
                        className={cn(
                          "rounded-xl border p-3 text-left transition",
                          form.prize_structure === option.value ? "border-brand-500/40 bg-brand-500/5" : "border-line hover:border-brand-400/30",
                        )}
                      >
                        <p className="text-xs font-bold">{option.title}</p>
                        <p className="mt-0.5 text-[10px] text-muted">{option.split}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <h2 className="text-base font-bold">Market preset</h2>
                <p className="mt-0.5 text-[11px] text-muted">The starting point for eligible assets. You can refine it in the next step.</p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => choosePreset(preset.id)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-xl border p-3 text-left transition",
                        form.category === preset.id ? "border-brand-500/40 bg-brand-500/5 shadow-sm" : "border-line hover:border-brand-400/30",
                      )}
                    >
                      <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", form.category === preset.id ? "bg-brand-500/15 text-brand-600 dark:text-brand-300" : "bg-elevated text-muted")}>
                        <preset.icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold">{preset.label}</span>
                        <span className="mt-0.5 block text-[10px] leading-snug text-muted">{preset.description}</span>
                      </span>
                      {form.category === preset.id ? <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-brand-500" /> : null}
                    </button>
                  ))}
                </div>
              </Card>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold">Market filter</h2>
                    <p className="mt-0.5 text-[11px] text-muted">The backend freezes this universe at kick-off and enforces it on every submission.</p>
                  </div>
                  <Badge tone={preview.data?.count ? "success" : "warning"}>
                    {preview.isLoading ? "Checking…" : `${preview.data?.count ?? 0} eligible`}
                  </Badge>
                </div>
                <div className="mt-4 space-y-4">
                  <div>
                    <label className="label">Categories</label>
                    <div className="flex flex-wrap gap-1.5">
                      {CATEGORY_OPTIONS.map((category) => {
                        const selected = form.eligibility.categories.includes(category.id);
                        return (
                          <button
                            key={category.id}
                            onClick={() =>
                              patchEligibility({
                                categories: selected
                                  ? form.eligibility.categories.filter((id) => id !== category.id)
                                  : [...form.eligibility.categories, category.id],
                              })
                            }
                            className={cn(
                              "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition",
                              selected ? "border-brand-500/40 bg-brand-500/10 text-brand-600 dark:text-brand-300" : "border-line bg-surface text-muted hover:text-ink",
                            )}
                          >
                            {category.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1 text-[10px] text-muted">No categories selected means all categories are allowed.</p>
                  </div>
                  <div>
                    <label className="label">Networks / ecosystems</label>
                    <div className="flex flex-wrap gap-1.5">
                      {NETWORKS.map((network) => {
                        const selected = form.eligibility.networks.includes(network);
                        return (
                          <button
                            key={network}
                            onClick={() =>
                              patchEligibility({
                                networks: selected
                                  ? form.eligibility.networks.filter((n) => n !== network)
                                  : [...form.eligibility.networks, network],
                              })
                            }
                            className={cn(
                              "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition",
                              selected ? "border-violet/40 bg-violet/10 text-violet" : "border-line bg-surface text-muted hover:text-ink",
                            )}
                          >
                            {network}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label">Min market cap ($)</label>
                      <Input
                        type="number"
                        min={0}
                        value={form.eligibility.min_market_cap ?? ""}
                        placeholder="Any"
                        onChange={(event) => patchEligibility({ min_market_cap: event.target.value ? Number(event.target.value) : null })}
                      />
                    </div>
                    <div>
                      <label className="label">Max market cap ($)</label>
                      <Input
                        type="number"
                        min={0}
                        value={form.eligibility.max_market_cap ?? ""}
                        placeholder="Any"
                        onChange={(event) => patchEligibility({ max_market_cap: event.target.value ? Number(event.target.value) : null })}
                      />
                    </div>
                    <div>
                      <label className="label">Min 24h volume ($)</label>
                      <Input
                        type="number"
                        min={0}
                        value={form.eligibility.min_volume_24h ?? ""}
                        placeholder="Any"
                        onChange={(event) => patchEligibility({ min_volume_24h: event.target.value ? Number(event.target.value) : null })}
                      />
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-elevated/40 p-3">
                    <span>
                      <span className="block text-xs font-bold">Exclude stablecoins</span>
                      <span className="mt-0.5 block text-[10px] text-muted">Keep the competition about market movement, not pegged assets.</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={form.eligibility.exclude_stablecoins}
                      onChange={(event) => patchEligibility({ exclude_stablecoins: event.target.checked })}
                      className="h-4 w-4 accent-brand-600"
                    />
                  </label>
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold">Excluded assets</h2>
                    <p className="mt-0.5 text-[11px] text-muted">Ban specific coins from the eligible universe.</p>
                  </div>
                  <Badge tone="neutral">{form.eligibility.excluded_asset_ids.length} excluded</Badge>
                </div>
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <Input value={excludeSearch} onChange={(event) => setExcludeSearch(event.target.value)} placeholder="Search an asset to exclude" className="pl-9" />
                </div>
                {excludeResults.data?.assets?.length ? (
                  <div className="mt-2 rounded-xl border border-line bg-surface p-1">
                    {excludeResults.data.assets.map((asset) => (
                      <button
                        key={asset.id}
                        onClick={() => {
                          if (!form.eligibility.excluded_asset_ids.includes(asset.id)) {
                            patchEligibility({ excluded_asset_ids: [...form.eligibility.excluded_asset_ids, asset.id] });
                            setExcludedMeta((current) => ({ ...current, [asset.id]: asset }));
                          }
                          setExcludeSearch("");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-elevated"
                      >
                        <CoinLogo src={asset.image} symbol={asset.symbol} size={20} />
                        <span className="text-xs font-bold">{asset.symbol}</span>
                        <span className="truncate text-[10px] text-muted">{asset.name}</span>
                        <Plus className="ml-auto h-3.5 w-3.5 text-muted" />
                      </button>
                    ))}
                  </div>
                ) : null}
                {excludedAssets.length ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {excludedAssets.map((asset) => (
                      <span key={asset.id} className="inline-flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                        {asset.symbol}
                        <button onClick={() => patchEligibility({ excluded_asset_ids: form.eligibility.excluded_asset_ids.filter((id) => id !== asset.id) })}>
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold">Eligible universe preview</h2>
                    <p className="mt-0.5 text-[11px] text-muted">A sample of what players can draft.</p>
                  </div>
                  <Badge tone="info">{preview.data?.count ?? 0} assets</Badge>
                </div>
                <div className="mt-2 divide-y divide-line/60">
                  {(preview.data?.sample || []).map((asset) => <CoinRow key={asset.id} asset={asset} />)}
                </div>
                {preview.isError ? <p className="mt-2 text-xs text-rose-600">{(preview.error as any)?.message}</p> : null}
              </Card>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <Card className="p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></span>
                  <div>
                    <h2 className="text-base font-bold">Ready for kick-off</h2>
                    <p className="text-[11px] text-muted">Review the rules before publishing.</p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {[
                    ["Name", form.name],
                    ["Visibility", form.visibility],
                    ["Category", PRESETS.find((p) => p.id === form.category)?.label],
                    [
                      "Entry fee",
                      form.entry_fee_usd > 0
                        ? `${money(form.entry_fee_usd)} ${devnetMode && !isDemo ? "Devnet USDC" : "simulated"}`
                        : "Free",
                    ],
                    ["Starting capital", money(form.starting_capital, { digits: 0 })],
                    ["Duration", `${Math.round(form.duration_hours / 24) || 1} days`],
                    ["Starts", startLabel],
                    ["Players", `${form.min_participants} min / ${form.max_participants} max`],
                    ["Max assets", `${form.max_assets}`],
                    ["Prize split", form.prize_structure.replace(/_/g, " ")],
                    ["Eligible assets", `${preview.data?.count ?? "—"}`],
                    ["Stablecoins", form.eligibility.exclude_stablecoins ? "Excluded" : "Allowed"],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-line bg-elevated/40 p-2.5">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{label}</p>
                      <p className="mt-0.5 text-xs font-bold capitalize">{String(value)}</p>
                    </div>
                  ))}
                </div>
                {form.description ? <p className="mt-3 rounded-xl bg-elevated p-3 text-xs leading-relaxed text-muted">{form.description}</p> : null}
                <div className="mt-3 rounded-xl border border-brand-500/20 bg-brand-500/5 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-300">Eligibility rules</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {form.eligibility.categories.length ? form.eligibility.categories.map((c) => <Badge key={c} tone="info">{c.replace(/-/g, " ")}</Badge>) : <Badge tone="neutral">All categories</Badge>}
                    {form.eligibility.networks.map((n) => <Badge key={n} tone="violet">{n}</Badge>)}
                    {form.eligibility.max_market_cap ? <Badge tone="warning">≤ {money(form.eligibility.max_market_cap, { compact: true })}</Badge> : null}
                    {form.eligibility.min_market_cap ? <Badge tone="warning">≥ {money(form.eligibility.min_market_cap, { compact: true })}</Badge> : null}
                    {form.eligibility.min_volume_24h ? <Badge tone="neutral">Vol ≥ {money(form.eligibility.min_volume_24h, { compact: true })}</Badge> : null}
                    {form.eligibility.exclude_stablecoins ? <Badge tone="danger">No stablecoins</Badge> : null}
                    {form.eligibility.excluded_asset_ids.length ? <Badge tone="danger">{form.eligibility.excluded_asset_ids.length} excluded</Badge> : null}
                  </div>
                </div>
                <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
                  {devnetMode && form.entry_fee_usd > 0 && !isDemo
                    ? "Paid leagues use Devnet USDC on Solana Devnet held in a program-owned escrow vault. Devnet tokens have no real monetary value. You are the commissioner and are not auto-enrolled: join and pay the entry fee like every other player. Invitation links are generated automatically."
                    : "Entry fees and prize pools are simulated demo credits. No real funds are collected. Invitation links are generated automatically."}
                </div>
                {isDemo ? (
                  <p className="mt-2 text-[10px] text-muted">You're creating this as a demo account. Everything works; demo competitions are clearly labelled.</p>
                ) : null}
              </Card>
            </>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-600 dark:text-rose-400">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => (step === 1 ? navigate("/leagues") : setStep(step - 1))} icon={<ArrowLeft className="h-4 w-4" />}>
              {step === 1 ? "Cancel" : "Back"}
            </Button>
            {step < 3 ? (
              <Button onClick={next} icon={<ArrowRight className="h-4 w-4" />}>Continue</Button>
            ) : (
              <Button onClick={submit} loading={submitting} icon={<Sparkles className="h-4 w-4" />}>
                Publish league
              </Button>
            )}
          </div>
        </div>

        {/* Sticky summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line bg-elevated/50 p-4">
              <div className="flex items-center justify-between">
                <CategoryBadge category={form.category} theme={PRESETS.find((p) => p.id === form.category)?.color} short={PRESETS.find((p) => p.id === form.category)?.label} />
                <Badge tone="info">Draft</Badge>
              </div>
              <h3 className="mt-3 text-lg font-bold leading-snug">{form.name || "Your league name"}</h3>
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted">
                {form.description || "A short description will help players decide whether to join."}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-surface/70 p-2 ring-1 ring-line">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-muted">Max prize pool</p>
                  <p className="mono mt-0.5 text-[11px] font-bold">{money(summaryPrizePool)}</p>
                </div>
                <div className="rounded-lg bg-surface/70 p-2 ring-1 ring-line">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-muted">Entry</p>
                  <p className="mono mt-0.5 text-[11px] font-bold">{form.entry_fee_usd > 0 ? money(form.entry_fee_usd) : "Free"}</p>
                </div>
                <div className="rounded-lg bg-surface/70 p-2 ring-1 ring-line">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-muted">Budget</p>
                  <p className="mono mt-0.5 text-[11px] font-bold">{money(form.starting_capital, { digits: 0 })}</p>
                </div>
                <div className="rounded-lg bg-surface/70 p-2 ring-1 ring-line">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-muted">Assets</p>
                  <p className="mono mt-0.5 text-[11px] font-bold">{form.max_assets}</p>
                </div>
              </div>
            </div>
            <div className="space-y-2 p-4 text-[11px]">
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Kick-off</span><span className="font-semibold">{startLabel}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Duration</span><span className="font-semibold">{Math.round(form.duration_hours / 24) || 1} days</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Players</span><span className="font-semibold">{form.min_participants}–{form.max_participants}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Eligible assets</span><span className="font-semibold">{preview.data?.count ?? "—"}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Prize split</span><span className="font-semibold capitalize">{form.prize_structure.replace(/_/g, " ")}</span></div>
              <div className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-2 text-[9px] leading-relaxed text-amber-800 dark:text-amber-200">
                {devnetMode
                  ? "Devnet USDC entry fees held in escrow. Devnet tokens have no real value. Demo accounts can only create free or simulated leagues."
                  : "Simulated entry fees and prizes. No real money. Demo accounts welcome."}
              </div>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
