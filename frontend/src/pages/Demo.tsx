import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Info,
  Link2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import type { DemoStatus } from "../lib/types";
import { copyToClipboard, money, relativeTime } from "../lib/utils";
import { useToast } from "../lib/toast";
import { LeagueCard } from "../components/LeagueCard";
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, LoadingPage } from "../components/ui";

export function Demo() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { isAuthenticated, openAuth, isAdmin } = useSession();
  const [resetOpen, setResetOpen] = useState(false);

  const demo = useQuery<DemoStatus>({
    queryKey: ["demo-status"],
    queryFn: () => api("/api/demo/status"),
    staleTime: 30_000,
  });
  const reset = useMutation({
    mutationFn: () => api("/api/demo/reset", { method: "POST", body: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setResetOpen(false);
      toast.success("Demo competitions rebuilt from the captured market snapshot.");
    },
    onError: (error: any) => toast.error(error?.message || "Could not reset the demo."),
  });

  if (demo.isLoading) return <LoadingPage label="Loading demo competitions" />;
  if (demo.isError || !demo.data) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="Demo unavailable"
          description={(demo.error as any)?.message || "The demo data is being prepared."}
          action={<Button onClick={() => demo.refetch()}>Retry</Button>}
        />
      </div>
    );
  }

  const data = demo.data;
  const privateLeague = data.private_league || data.leagues.find((league) => league.visibility === "private");

  return (
    <div className="shell py-7 sm:py-10">
      <div className="hero-mesh relative overflow-hidden border border-line p-6 sm:p-9">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-40" />
        <div className="relative grid items-center gap-7 lg:grid-cols-[1fr_320px]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="gold">Judge mode</Badge>
              <Badge tone="neutral">No wallet required</Badge>
            </div>
            <p className="mt-5 font-mono text-[8px] uppercase tracking-[0.16em] text-muted">Demonstration dossier · Season 01</p>
            <h1 className="mt-1 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-5xl">
              Kick the tyres.<br /><span className="serif-italic text-brand-700 dark:text-brand-300">Or kick off.</span>
            </h1>
            <p className="mt-4 max-w-xl text-[13px] leading-relaxed text-muted">
              Five pre-populated competitions, eight fictional players, real CoinGecko market data and
              a finished cup with historical settlement. Everything a first-time visitor needs to
              understand CoinLeague in one place.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {!isAuthenticated ? (
                <Button onClick={openAuth} icon={<Sparkles className="h-4 w-4" />}>Enter demo mode</Button>
              ) : (
                <Link to="/dashboard"><Button icon={<Trophy className="h-4 w-4" />}>Open my dashboard</Button></Link>
              )}
              <Link to="/leagues?status=active">
                <Button variant="outline" icon={<ArrowRight className="h-4 w-4" />}>
                  Browse competitions
                </Button>
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-[10px] font-medium text-muted">
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-brand-700 dark:text-brand-300" /> Real CoinGecko prices</span>
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-brand-700 dark:text-brand-300" /> Historical settlement data</span>
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-brand-700 dark:text-brand-300" /> Clearly simulated prizes</span>
            </div>
          </div>
          <div className="grid grid-cols-2 divide-x divide-y divide-line border border-line bg-surface/80">
            {[
              { label: "Demo leagues", value: data.league_count },
              { label: "Demo players", value: data.player_count },
              { label: "Simulated prizes", value: money(data.leagues.reduce((sum, l) => sum + l.prize_pool_usd, 0)) },
              { label: "Private invite", value: data.private_invite },
            ].map((stat) => (
              <div key={stat.label} className="p-3.5">
                <p className="rule-label text-[8px]">{stat.label}</p>
                <p className="mono mt-1 text-[13px] font-semibold">{stat.value}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">Demo competitions</h2>
          <p className="text-xs text-muted">Populated with fictional players and real market prices. Every card is labelled.</p>
        </div>
        <Badge tone="gold">All demo data</Badge>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.leagues.map((league) => <LeagueCard key={league.id} league={league} />)}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px]">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-mint" />
            <h2 className="text-base font-bold">What's real, what's simulated</h2>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Real data</p>
              <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-muted">
                {[
                  "All market prices and 24h changes come from CoinGecko.",
                  "Demo start and end prices come from the official 7-day hourly sparkline, timestamped at capture.",
                  "The completed cup is settled with those historical prices.",
                  "Solana Devnet receipts are verified on-chain before they are stored.",
                ].map((item) => (
                  <li key={item} className="flex gap-1.5"><CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Simulated</p>
              <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-muted">
                {[
                  "Demo players and their portfolios are fictional.",
                  "Entry fees and prize pools are virtual USDC credits.",
                  "No deposit, transfer or real-money payout ever occurs.",
                  "Demo competitions can be reset from the admin console.",
                ].map((item) => (
                  <li key={item} className="flex gap-1.5"><Info className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />{item}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-elevated p-3 text-[10px] text-muted">
            <Database className="h-3.5 w-3.5" />
            Demo snapshot captured {relativeTime(data.server_time)}. Cached prices are labelled when CoinGecko is unreachable.
          </div>
          {isAdmin ? (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line p-3">
              <div>
                <p className="text-xs font-bold">Reset demo competitions</p>
                <p className="text-[10px] text-muted">Rebuild all demo leagues from the captured snapshot. Participant data in demo leagues is replaced.</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setResetOpen(true)} icon={<RefreshCw className="h-3.5 w-3.5" />} loading={reset.isPending}>
                Reset
              </Button>
            </div>
          ) : null}
          <p className="mt-3 text-[10px] leading-relaxed text-muted">{data.notice}</p>
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Private invitation</h3>
                <p className="text-[10px] text-muted">Test the share-link flow.</p>
              </div>
              <Link2 className="h-4 w-4 text-violet" />
            </div>
            <div className="mt-3 rounded-xl border border-violet/25 bg-violet/5 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-violet">Invitation code</p>
              <p className="mono mt-0.5 text-xl font-bold">{data.private_invite}</p>
              <p className="mt-1 text-[10px] text-muted">{privateLeague?.name || "Founders' Private Table"}</p>
            </div>
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="flex-1"
                onClick={async () => {
                  await copyToClipboard(`${window.location.origin}/join/${data.private_invite}`);
                  toast.success("Private invitation link copied.");
                }}
              >
                Copy link
              </Button>
              <Link to={`/join/${data.private_invite}`} className="flex-1">
                <Button size="sm" className="w-full">Open invite</Button>
              </Link>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Demo players</h3>
              <Badge tone="gold">{data.players.length}</Badge>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {data.players.map((player) => (
                <div key={player.id} className="flex items-center gap-2 rounded-lg border border-line/60 p-2">
                  <Avatar name={player.display_name} color={player.avatar_color} size="xs" isDemo />
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-bold">{player.display_name}</p>
                    <p className="truncate text-[9px] text-muted">@{player.handle}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-mint" />
              <h3 className="text-sm font-bold">No wallet, full journey</h3>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Create a league, join one, build a portfolio, start the competition and view settlement —
              all without connecting a wallet. Phantom is optional for Devnet receipts.
            </p>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => reset.mutate()}
        title="Reset the demo competitions?"
        description="This deletes and rebuilds every demo league, portfolio, activity and simulated prize. Real user-created leagues are untouched."
        confirmLabel="Reset demo"
        tone="danger"
        loading={reset.isPending}
      />
    </div>
  );
}
