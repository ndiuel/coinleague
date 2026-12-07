import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Gauge,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Swords,
  Terminal,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { formatDate, money, pct, relativeTime } from "../lib/utils";
import { useToast } from "../lib/toast";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingPage,
  Metric,
  Modal,
  Skeleton,
  Tabs,
} from "../components/ui";

type AdminOverview = {
  counts: Record<string, number>;
  market: { asset_count: number; as_of?: string | null; stale: boolean; source: string };
  coingecko: Record<string, any>;
  solana: Record<string, any>;
  leagues: any[];
  pending_settlement: number;
  failed_settlements: any[];
  recent_audit: any[];
  server_time: string;
};

export function Admin() {
  const { isAdmin, refresh, session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [token, setToken] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [tab, setTab] = useState("overview");
  const [confirmReset, setConfirmReset] = useState(false);
  const [busyLeague, setBusyLeague] = useState<string | null>(null);

  const overview = useQuery<AdminOverview>({
    queryKey: ["admin-overview"],
    queryFn: () => api("/api/admin/overview"),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });
  const audit = useQuery<{ audit: any[] }>({
    queryKey: ["admin-audit"],
    queryFn: () => api("/api/admin/audit"),
    enabled: isAdmin && tab === "audit",
  });
  const transactions = useQuery<{ transactions: any[] }>({
    queryKey: ["admin-transactions"],
    queryFn: () => api("/api/admin/transactions"),
    enabled: isAdmin && tab === "transactions",
  });

  const refreshMarket = useMutation({
    mutationFn: () => api("/api/admin/market/refresh", { method: "POST", body: {} }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      queryClient.invalidateQueries({ queryKey: ["market-overview"] });
      toast.success(`Universe refreshed: ${data.result?.count ?? 0} assets.`, "Market refresh");
    },
    onError: (error: any) => toast.error(error?.message || "Market refresh failed."),
  });
  const sync = useMutation({
    mutationFn: () => api("/api/admin/sync", { method: "POST", body: {} }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success(`Processed ${data.processed} due leagues, ranked ${data.live_ranked} live.`, "Job tick");
    },
    onError: (error: any) => toast.error(error?.message || "Sync failed."),
  });
  const resetDemo = useMutation({
    mutationFn: () => api("/api/demo/reset", { method: "POST", body: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setConfirmReset(false);
      toast.success("Demo competitions rebuilt.");
    },
    onError: (error: any) => toast.error(error?.message || "Demo reset failed."),
  });

  async function login() {
    setLoggingIn(true);
    try {
      await api("/api/admin/login", { method: "POST", body: { token } });
      await refresh();
      toast.success("Administrator access granted.");
    } catch (error: any) {
      toast.error(error?.message || "Invalid administrator token.");
    } finally {
      setLoggingIn(false);
    }
  }

  async function logout() {
    await api("/api/admin/logout", { method: "POST", body: {} });
    await refresh();
    toast.info("Administrator session closed.");
  }

  async function leagueAction(leagueId: string, action: "start" | "settle") {
    setBusyLeague(`${leagueId}-${action}`);
    try {
      const result = await api<{ started?: boolean; settled?: boolean }>(`/api/admin/leagues/${leagueId}/${action}`, {
        method: "POST",
        body: {},
      });
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      queryClient.invalidateQueries({ queryKey: ["leagues"] });
      toast.success(action === "start" ? "League started." : result.settled ? "League settled." : "Settlement attempted.");
    } catch (error: any) {
      toast.error(error?.message || `Could not ${action} the league.`);
    } finally {
      setBusyLeague(null);
    }
  }

  if (!isAdmin) {
    return (
      <div className="shell max-w-md py-16">
        <Card className="p-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-navy text-white">
            <Shield className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-center text-2xl font-bold">Administrator access</h1>
          <p className="mt-1 text-center text-xs leading-relaxed text-muted">
            Protected operations: settlement review, market health, audit trail and demo reset.
            Tokens are documented in the README.
          </p>
          <div className="mt-5">
            <label className="label">Admin token</label>
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") login(); }}
              className="input mono"
              placeholder="Enter administrator token"
            />
          </div>
          <Button className="mt-3 w-full" onClick={login} loading={loggingIn} icon={<Lock className="h-4 w-4" />}>
            Unlock console
          </Button>
          <p className="mt-4 text-center text-[10px] leading-relaxed text-muted">
            Demo deployments default to the token in <code className="rounded bg-elevated px-1">README.md</code>.
            Change <code className="rounded bg-elevated px-1">ADMIN_TOKEN</code> before a public deployment.
          </p>
        </Card>
      </div>
    );
  }

  if (overview.isLoading) return <LoadingPage label="Loading admin console" />;
  if (overview.isError || !overview.data) {
    return (
      <div className="shell py-16">
        <EmptyState icon={<Terminal className="h-5 w-5" />} title="Admin console unavailable" description={(overview.error as any)?.message} action={<Button onClick={() => overview.refetch()}>Retry</Button>} />
      </div>
    );
  }

  const data = overview.data;
  const counts = data.counts;
  const healthOk = data.solana?.ok && !data.market.stale;

  return (
    <div className="shell py-7 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="eyebrow">Operations</p>
            <Badge tone="violet">Administrator</Badge>
            <Badge tone={healthOk ? "success" : "warning"} dot>{healthOk ? "Healthy" : "Degraded"}</Badge>
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Admin console</h1>
          <p className="mt-1 text-xs text-muted">Signed in as {session?.user?.display_name || "administrator"} · {relativeTime(data.server_time)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => sync.mutate()} loading={sync.isPending} icon={<RefreshCw className="h-3.5 w-3.5" />}>Run job tick</Button>
          <Button size="sm" variant="outline" onClick={() => refreshMarket.mutate()} loading={refreshMarket.isPending} icon={<Database className="h-3.5 w-3.5" />}>Refresh market</Button>
          <Button size="sm" variant="secondary" onClick={logout} icon={<Lock className="h-3.5 w-3.5" />}>Sign out</Button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {[
          { label: "Users", value: counts.users, sub: `${counts.demo_users} demo` },
          { label: "Leagues", value: counts.leagues, sub: `${counts.live_leagues} live` },
          { label: "Participants", value: counts.participants, sub: `${counts.portfolios} portfolios` },
          { label: "Due leagues", value: counts.due_leagues, sub: `${data.pending_settlement} to settle` },
          { label: "Transactions", value: counts.transactions, sub: "Devnet receipts" },
          { label: "Price snapshots", value: counts.price_snapshots, sub: "Stored prices" },
        ].map((stat) => (
          <Card key={stat.label} className="p-3.5">
            <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{stat.label}</p>
            <p className="mono mt-1 text-xl font-bold">{stat.value}</p>
            <p className="text-[9px] text-muted">{stat.sub}</p>
          </Card>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <Tabs
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "leagues", label: "Leagues", count: counts.leagues },
            { value: "audit", label: "Audit trail" },
            { value: "transactions", label: "Transactions", count: counts.transactions },
          ]}
          value={tab}
          onChange={setTab}
        />
        <Button size="sm" variant="danger" onClick={() => setConfirmReset(true)} icon={<Swords className="h-3.5 w-3.5" />}>
          Reset demo
        </Button>
      </div>

      {tab === "overview" ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Market & data</h2>
              <Badge tone={data.market.stale ? "warning" : "success"}>{data.market.stale ? "Cached" : "Live"}</Badge>
            </div>
            <div className="mt-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between"><span className="text-muted">Assets in universe</span><span className="mono font-semibold">{data.market.asset_count.toLocaleString()}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Last refresh</span><span className="font-semibold">{relativeTime(data.market.as_of)}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">CoinGecko plan</span><span className="font-semibold capitalize">{data.coingecko.plan}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">API key</span><span className="font-semibold">{data.coingecko.has_api_key ? "Configured" : "Public rate limit"}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Calls / cache hits</span><span className="mono font-semibold">{data.coingecko.calls} / {data.coingecko.cache_hits}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Failures / 429s</span><span className="mono font-semibold">{data.coingecko.failures} / {data.coingecko.rate_limit_hits}</span></div>
            </div>
            {data.coingecko.last_error ? (
              <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
                Last CoinGecko error: {data.coingecko.last_error}
              </p>
            ) : null}
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Solana Devnet</h2>
              <Badge tone={data.solana?.ok ? "success" : "danger"} dot>{data.solana?.ok ? "Operational" : "Unavailable"}</Badge>
            </div>
            <div className="mt-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between"><span className="text-muted">Network</span><span className="font-semibold capitalize">{data.solana?.network}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">RPC</span><span className="max-w-[220px] truncate font-mono text-[10px]">{data.solana?.rpc}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Version</span><span className="font-semibold">{data.solana?.version?.["solana-core"] || "—"}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Latency</span><span className="font-semibold">{data.solana?.latency_ms != null ? `${data.solana.latency_ms} ms` : "—"}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Stored receipts</span><span className="mono font-semibold">{counts.transactions}</span></div>
            </div>
            {data.solana?.error ? <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[10px] text-rose-600 dark:text-rose-400">{data.solana.error}</p> : null}
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Settlement queue</h2>
              <Badge tone={data.pending_settlement ? "warning" : "success"}>{data.pending_settlement} pending</Badge>
            </div>
            {data.leagues.filter((league) => league.status === "live" || league.status === "open").slice(0, 6).map((league) => (
              <div key={league.id} className="mt-2 flex items-center gap-2 rounded-lg border border-line/60 p-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-elevated"><Trophy className="h-3.5 w-3.5 text-muted" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-bold">{league.name}</p>
                  <p className="text-[9px] text-muted">{league.status} · ends {relativeTime(league.end_at)}</p>
                </div>
                <Link to={`/leagues/${league.id}`} className="text-[10px] font-bold text-brand-600 dark:text-brand-300">Open</Link>
              </div>
            ))}
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-bold">Failed settlements</h2>
            {data.failed_settlements.length ? (
              <div className="mt-2 space-y-2">
                {data.failed_settlements.map((failure) => (
                  <div key={failure.id} className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-2.5 text-[10px]">
                    <p className="font-bold text-rose-600 dark:text-rose-400">League {failure.target}</p>
                    <p className="mt-0.5 text-muted">{failure.meta?.error || "Settlement failed."} · {relativeTime(failure.created_at)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-[10px] text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> No failed settlement jobs recorded.
              </div>
            )}
            <h2 className="mt-4 text-sm font-bold">Recent audit</h2>
            <div className="mt-2 space-y-1.5">
              {data.recent_audit.slice(0, 6).map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 text-[10px]">
                  <span className="h-1 w-1 rounded-full bg-brand-500" />
                  <span className="font-semibold">{entry.action}</span>
                  <span className="truncate text-muted">{entry.target?.slice(0, 12)}</span>
                  <span className="ml-auto shrink-0 text-muted">{relativeTime(entry.created_at)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "leagues" ? (
        <Card className="mt-4 overflow-hidden">
          <div className="hidden md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-muted">
                  <th className="py-2.5 pl-4">League</th>
                  <th className="py-2.5">Status</th>
                  <th className="py-2.5 text-right">Players</th>
                  <th className="py-2.5 text-right">Pool</th>
                  <th className="py-2.5">Window</th>
                  <th className="py-2.5 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.leagues.map((league) => (
                  <tr key={league.id} className="table-row">
                    <td className="py-3 pl-4">
                      <Link to={`/leagues/${league.id}`} className="text-xs font-bold hover:underline">{league.name}</Link>
                      <p className="text-[9px] text-muted">{league.category_label} · {league.visibility}{league.is_demo ? " · demo" : ""}</p>
                    </td>
                    <td className="py-3"><Badge tone={league.status === "live" ? "success" : league.status === "open" ? "info" : "neutral"}>{league.status}</Badge></td>
                    <td className="mono py-3 text-right text-xs">{league.participant_count}/{league.max_participants}</td>
                    <td className="mono py-3 text-right text-xs">{money(league.prize_pool_usd)}</td>
                    <td className="py-3 text-[10px] text-muted">{formatDate(league.start_at)}<br />{formatDate(league.end_at)}</td>
                    <td className="py-3 pr-4">
                      <div className="flex justify-end gap-1.5">
                        {league.status === "open" ? (
                          <Button size="sm" variant="outline" loading={busyLeague === `${league.id}-start`} onClick={() => leagueAction(league.id, "start")}>Start</Button>
                        ) : null}
                        {league.status === "live" ? (
                          <Button size="sm" variant="outline" loading={busyLeague === `${league.id}-settle`} onClick={() => leagueAction(league.id, "settle")}>Settle</Button>
                        ) : null}
                        <Link to={`/leagues/${league.id}`}><Button size="sm" variant="ghost">Inspect</Button></Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 p-3 md:hidden">
            {data.leagues.map((league) => (
              <div key={league.id} className="rounded-xl border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/leagues/${league.id}`} className="truncate text-xs font-bold">{league.name}</Link>
                  <Badge tone={league.status === "live" ? "success" : "neutral"}>{league.status}</Badge>
                </div>
                <p className="mt-0.5 text-[9px] text-muted">{league.participant_count} players · {money(league.prize_pool_usd)} pool</p>
                <div className="mt-2 flex gap-1.5">
                  {league.status === "open" ? <Button size="sm" variant="outline" onClick={() => leagueAction(league.id, "start")}>Start</Button> : null}
                  {league.status === "live" ? <Button size="sm" variant="outline" onClick={() => leagueAction(league.id, "settle")}>Settle</Button> : null}
                  <Link to={`/leagues/${league.id}`}><Button size="sm" variant="ghost">Inspect</Button></Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {tab === "audit" ? (
        <Card className="mt-4 overflow-hidden">
          {audit.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div> : (
            <div className="divide-y divide-line/70">
              {(audit.data?.audit || []).map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center gap-3 p-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet/10 text-violet"><Activity className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold">{entry.action}</p>
                    <p className="truncate text-[9px] text-muted">{JSON.stringify(entry.meta)} · target {entry.target || "—"}</p>
                  </div>
                  <span className="text-[9px] text-muted">{formatDate(entry.created_at)}</span>
                </div>
              ))}
              {!audit.data?.audit?.length && !audit.isLoading ? <p className="p-6 text-center text-xs text-muted">No audit entries.</p> : null}
            </div>
          )}
        </Card>
      ) : null}

      {tab === "transactions" ? (
        <Card className="mt-4 overflow-hidden">
          {transactions.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div> : (
            <div className="divide-y divide-line/70">
              {(transactions.data?.transactions || []).map((tx) => (
                <div key={tx.id} className="flex flex-wrap items-center gap-3 p-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"><ShieldCheck className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold capitalize">{tx.kind.replace(/_/g, " ")} · {tx.league || "no league"}</p>
                    <p className="mono truncate text-[9px] text-muted">{tx.signature}</p>
                  </div>
                  <span className="text-[9px] text-muted">{tx.user?.display_name || "—"}</span>
                  <Badge tone="success">{tx.status}</Badge>
                  <a href={tx.explorer_url} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />}>Explorer</Button></a>
                </div>
              ))}
              {!transactions.data?.transactions?.length && !transactions.isLoading ? <p className="p-6 text-center text-xs text-muted">No on-chain transactions yet.</p> : null}
            </div>
          )}
        </Card>
      ) : null}

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset demo competitions?"
        description="Deletes and rebuilds all demo leagues from the captured CoinGecko snapshot. Real user leagues are untouched."
        footer={
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={() => resetDemo.mutate()} loading={resetDemo.isPending}>Reset demo</Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-muted">This also removes demo participation by real users in those demo leagues.</p>
      </Modal>
    </div>
  );
}
