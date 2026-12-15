import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Filter, LayoutGrid, Plus, Search, SlidersHorizontal, Sparkles, Trophy, X } from "lucide-react";
import { api, qs } from "../lib/api";
import { useDebounce } from "../lib/hooks";
import type { LeagueSummary, Pagination } from "../lib/types";
import { cn } from "../lib/utils";
import { LeagueCard } from "../components/LeagueCard";
import { MarketFreshness } from "../components/MarketBits";
import { Badge, Button, EmptyState, Input, Select, Skeleton, Tabs } from "../components/ui";

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "ai", label: "AI" },
  { id: "defi", label: "DeFi" },
  { id: "meme", label: "Meme" },
  { id: "solana", label: "Solana" },
  { id: "gaming", label: "Gaming" },
  { id: "rwa", label: "RWA" },
  { id: "microcap", label: "Microcap" },
  { id: "smallcap", label: "Small-cap" },
];

const STATUS_TABS = [
  { value: "active", label: "Open & live" },
  { value: "open", label: "Open" },
  { value: "live", label: "Live" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

export function Leagues() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const debouncedSearch = useDebounce(search, 350);
  const [showFilters, setShowFilters] = useState(false);

  const status = searchParams.get("status") || "active";
  const category = searchParams.get("category") || "all";
  const sort = searchParams.get("sort") || "starting_soon";
  const entryFee = searchParams.get("entry_fee") || "all";
  const duration = searchParams.get("duration") || "";
  const page = Number(searchParams.get("page") || 1);

  function update(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all" || value === "") next.delete(key);
    else next.set(key, value);
    if (key !== "page") next.delete("page");
    setSearchParams(next);
  }

  const statusQuery = status === "active" ? "open,live" : status === "all" ? "open,live,completed" : status;

  const query = useQuery<{ leagues: LeagueSummary[]; pagination: Pagination; market: any }>({
    queryKey: ["leagues", statusQuery, category, sort, entryFee, duration, page, debouncedSearch],
    queryFn: () =>
      api(
        `/api/leagues${qs({
          status: statusQuery,
          category: category === "all" ? "" : category,
          sort,
          entry_fee: entryFee === "all" ? "" : entryFee,
          duration,
          search: debouncedSearch,
          page,
          per_page: 12,
        })}`,
      ),
    staleTime: 20_000,
  });

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (category !== "all") count++;
    if (entryFee !== "all") count++;
    if (duration) count++;
    return count;
  }, [category, entryFee, duration]);

  const leagues = query.data?.leagues || [];
  const pagination = query.data?.pagination;

  return (
    <div className="shell py-7 sm:py-10">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="eyebrow">Competition discovery</p>
            <Badge tone="info">Live fixtures</Badge>
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Find your league</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            Public competitions across every corner of the market. Join with a demo account in seconds.
            Demo leagues use simulated fees and prizes; Devnet USDC leagues use test tokens with no real value.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/dashboard?tab=leagues" className="hidden sm:block">
            <Button variant="outline" icon={<LayoutGrid className="h-4 w-4" />}>My leagues</Button>
          </Link>
          <Link to="/create">
            <Button icon={<Plus className="h-4 w-4" />}>Create league</Button>
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <Tabs tabs={STATUS_TABS} value={status} onChange={(value) => update("status", value === "active" ? null : value)} />
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  update("page", null);
                }}
                placeholder="Search leagues"
                className="h-10 pl-9"
              />
              {search ? (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <Select value={sort} onChange={(event) => update("sort", event.target.value)} className="w-36 shrink-0">
              <option value="starting_soon">Starting soon</option>
              <option value="popular">Most popular</option>
              <option value="prize">Biggest pool</option>
              <option value="new">Newest</option>
              <option value="ending_soon">Ending soon</option>
            </Select>
            <Button
              variant={showFilters || activeFilterCount ? "secondary" : "outline"}
              size="md"
              className="shrink-0"
              onClick={() => setShowFilters((v) => !v)}
              icon={<SlidersHorizontal className="h-4 w-4" />}
            >
              Filters{activeFilterCount ? ` (${activeFilterCount})` : ""}
            </Button>
          </div>
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              onClick={() => update("category", item.id === "all" ? null : item.id)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                category === item.id
                  ? "border-brand-500/30 bg-brand-500/10 text-brand-600 dark:text-brand-300"
                  : "border-line bg-surface text-muted hover:border-brand-400/30 hover:text-ink",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {showFilters ? (
          <div className="animate-rise rounded-2xl border border-line bg-surface p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label">Entry fee</label>
                <Select value={entryFee} onChange={(event) => update("entry_fee", event.target.value)}>
                  <option value="all">Any entry</option>
                  <option value="free">Free entry</option>
                  <option value="paid">Simulated fee</option>
                </Select>
              </div>
              <div>
                <label className="label">Duration</label>
                <Select value={duration} onChange={(event) => update("duration", event.target.value)}>
                  <option value="">Any duration</option>
                  <option value="24">24 hours</option>
                  <option value="72">3 days</option>
                  <option value="168">7 days</option>
                  <option value="336">14 days</option>
                  <option value="720">30 days</option>
                </Select>
              </div>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => {
                    const next = new URLSearchParams();
                    setSearchParams(next);
                    setSearch("");
                  }}
                  icon={<X className="h-4 w-4" />}
                >
                  Clear filters
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted">
          {pagination ? `${pagination.total} competition${pagination.total === 1 ? "" : "s"}` : "Loading competitions…"}
          {debouncedSearch ? ` matching “${debouncedSearch}”` : ""}
        </p>
        <MarketFreshness market={query.data?.market} />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {query.isLoading ? (
          Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-[300px] rounded-2xl" />)
        ) : query.isError ? (
          <div className="md:col-span-2 xl:col-span-3">
            <EmptyState
              icon={<Filter className="h-5 w-5" />}
              title="Could not load competitions"
              description={(query.error as any)?.message || "The API is unavailable. Try again in a moment."}
              action={<Button onClick={() => query.refetch()}>Retry</Button>}
            />
          </div>
        ) : leagues.length ? (
          leagues.map((league) => <LeagueCard key={league.id} league={league} />)
        ) : (
          <div className="md:col-span-2 xl:col-span-3">
            <EmptyState
              icon={<Trophy className="h-5 w-5" />}
              title="No leagues match those filters"
              description="Try a different category or status. Or create the competition you want to see."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={() => { setSearchParams(new URLSearchParams()); setSearch(""); }}>
                    Clear filters
                  </Button>
                  <Link to="/create"><Button icon={<Sparkles className="h-4 w-4" />}>Create a league</Button></Link>
                </div>
              }
            />
          </div>
        )}
      </div>

      {pagination && pagination.pages > 1 ? (
        <div className="mt-8 flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => update("page", String(page - 1))}>
            Previous
          </Button>
          <span className="px-3 text-xs font-semibold text-muted">Page {page} of {pagination.pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pagination.pages} onClick={() => update("page", String(page + 1))}>
            Next
          </Button>
        </div>
      ) : null}

      <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-bold">Want your own rules?</p>
          <p className="mt-0.5 text-xs text-muted">Restrict the market by category, size, chain or volume. Invite friends with a link.</p>
        </div>
        <Link to="/create"><Button variant="dark" icon={<Plus className="h-4 w-4" />}>Create a league</Button></Link>
      </div>
    </div>
  );
}
