import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Coins,
  Crown,
  ExternalLink,
  Flag,
  Info,
  Link2,
  Lock,
  Play,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { api, qs } from "../lib/api";
import { useDebounce } from "../lib/hooks";
import { usePhantom } from "../lib/phantom";
import { useSession } from "../lib/session";
import { MEMO, explorerTx } from "../lib/solana";
import type { Leaderboard, LeagueDetail as LeagueDetailType, MarketAsset, Portfolio, PrizeRow } from "../lib/types";
import { cn, countdownLabel, formatDate, money, pct, relativeTime, signedMoney } from "../lib/utils";
import { useToast } from "../lib/toast";
import { AllocationDonut, PortfolioAssetsList, ReturnDistribution } from "../components/Charts";
import { InviteShare } from "../components/InviteShare";
import { LeaderboardTable, Podium, RankBadge } from "../components/LeaderboardTable";
import { DataSourceNote, MarketFreshness } from "../components/MarketBits";
import {
  Avatar,
  AvatarPile,
  Badge,
  Button,
  Card,
  CategoryBadge,
  CoinLogo,
  ConfirmDialog,
  Countdown,
  EmptyState,
  LoadingPage,
  Metric,
  Modal,
  ProgressBar,
  StatusBadge,
  Tabs,
} from "../components/ui";

export function LeagueDetail() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { session, isAuthenticated, openAuth } = useSession();
  const phantom = usePhantom();

  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState(searchParams.get("invite") || "");
  const [withReceipt, setWithReceipt] = useState(false);
  const [joining, setJoining] = useState(false);
  const [paymentStage, setPaymentStage] = useState<null | "signing" | "confirming">(null);
  const [refunding, setRefunding] = useState(false);
  const [starting, setStarting] = useState(false);
  const [addingRivals, setAddingRivals] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [portfolioParticipant, setPortfolioParticipant] = useState<string | null>(null);
  const [assetSearch, setAssetSearch] = useState("");
  const [assetLimit, setAssetLimit] = useState(60);

  const tab = searchParams.get("tab") || "leaderboard";
  const setTab = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "leaderboard") next.delete("tab");
    else next.set("tab", value);
    setSearchParams(next, { replace: true });
  };

  const leagueQuery = useQuery<{ league: LeagueDetailType }>({
    queryKey: ["league", id],
    queryFn: () => api(`/api/leagues/${id}`),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.league?.status;
      return status === "live" ? 60_000 : false;
    },
  });

  const league = leagueQuery.data?.league;
  const isLive = league?.status === "live";
  const boardQuery = useQuery<{ leaderboard: Leaderboard; prizes: PrizeRow[]; prize: any }>({
    queryKey: ["leaderboard", id],
    queryFn: () => api(`/api/leagues/${id}/leaderboard`),
    enabled: Boolean(id) && Boolean(league),
    refetchInterval: isLive ? 60_000 : false,
  });
  const eligibleQuery = useQuery<{ assets: MarketAsset[]; total: number; frozen: boolean; market: any }>({
    queryKey: ["eligible", id, assetSearch, assetLimit],
    queryFn: () => api(`/api/leagues/${id}/eligible${qs({ search: assetSearch, limit: assetLimit })}`),
    enabled: Boolean(id) && Boolean(league) && (tab === "rules" || joinOpen),
    staleTime: 30_000,
  });

  const participantPortfolio = useQuery<{ portfolio: Portfolio; participant: any }>({
    queryKey: ["participant-portfolio", id, portfolioParticipant],
    queryFn: () => api(`/api/leagues/${id}/participants/${portfolioParticipant}/portfolio`),
    enabled: Boolean(portfolioParticipant),
    retry: false,
  });

  const rows = boardQuery.data?.leaderboard.rows || [];
  const myRow = rows.find((row) => row.user.id === session?.user?.id);
  const myPrize = boardQuery.data?.prizes?.find((prize) => prize.user?.id === session?.user?.id);
  const prizePreview = boardQuery.data?.prize || league?.prize;
  const canJoin = league?.status === "open" && !league?.is_member && (league?.spots_left || 0) > 0;
  const isCreator = Boolean(league?.is_creator);
  const eligibleAssets = eligibleQuery.data?.assets || league?.eligible_preview || [];
  const devnetLeague = league?.entry_fee_mode === "devnet" && (league?.entry_fee_usd || 0) > 0;
  const myParticipation = league?.my_participation;
  const paymentStatus = myParticipation?.payment_status || "not_required";
  const refundable = Boolean(devnetLeague && league?.status === "cancelled" && paymentStatus === "confirmed");
  const refunded = Boolean(devnetLeague && paymentStatus === "refunded");
  const phantomBrowseUrl = `https://phantom.app/ul/browse/${encodeURIComponent(typeof window !== "undefined" ? window.location.href : "")}?ref=${encodeURIComponent(typeof window !== "undefined" ? window.location.origin : "")}`;

  useEffect(() => {
    if (searchParams.get("invite")) setInviteCode(searchParams.get("invite") || "");
  }, [searchParams]);

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ["league", id] });
    queryClient.invalidateQueries({ queryKey: ["leaderboard", id] });
    queryClient.invalidateQueries({ queryKey: ["leagues"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["session"] });
  }

  async function handleJoin() {
    if (!isAuthenticated) {
      openAuth();
      return;
    }
    if (!league) return;
    setJoining(true);
    try {
      if (devnetLeague) {
        if (session?.user?.is_demo) {
          throw new Error("Sign in with your Phantom wallet to join a Devnet USDC league.");
        }
        if (!phantom.available) {
          throw new Error("Phantom was not detected. On mobile, open this page in the Phantom in-app browser.");
        }
        const wallet = phantom.address || (await phantom.connect());
        if (session?.user?.wallet_address && session.user.wallet_address !== wallet) {
          throw new Error("Connect the wallet linked to your CoinLeague account.");
        }
        setPaymentStage("signing");
        const { payEntry } = await import("../lib/escrow");
        const signature = await payEntry({ league, wallet, signAndSend: phantom.signAndSend });
        setPaymentStage("confirming");
        await api(`/api/leagues/${id}/join`, {
          method: "POST",
          body: {
            invite_code: inviteCode || undefined,
            tx_signature: signature,
            wallet_address: wallet,
          },
        });
        toast.success("Entry fee confirmed in escrow. You are registered.", `Joined ${league.name}`);
      } else {
        let signature: string | undefined;
        if (withReceipt) {
          if (!phantom.connected) {
            throw new Error("Connect Phantom before adding a Devnet receipt.");
          }
          signature = await phantom.sendMemo(MEMO.join(league.id, session!.user!.id));
        }
        await api(`/api/leagues/${id}/join`, {
          method: "POST",
          body: {
            invite_code: inviteCode || undefined,
            tx_signature: signature,
            wallet_address: phantom.address || undefined,
          },
        });
        toast.success(
          signature ? "Joined with a confirmed Solana Devnet receipt." : "You're in. Now build your portfolio.",
          `Joined ${league.name}`,
        );
      }
      invalidateAll();
      setJoinOpen(false);
      navigate(`/leagues/${id}/portfolio`);
    } catch (error: any) {
      toast.error(error?.message || "Could not join this league.");
    } finally {
      setPaymentStage(null);
      setJoining(false);
    }
  }

  async function handleRefund() {
    if (!league) return;
    setRefunding(true);
    try {
      if (!phantom.available) {
        throw new Error("Phantom was not detected. On mobile, open this page in the Phantom in-app browser.");
      }
      const wallet = phantom.address || (await phantom.connect());
      if (session?.user?.wallet_address && session.user.wallet_address !== wallet) {
        throw new Error("Connect the wallet that paid the entry fee.");
      }
      const { refundEntry } = await import("../lib/escrow");
      const signature = await refundEntry({ league, wallet, signAndSend: phantom.signAndSend });
      await api(`/api/leagues/${id}/refund`, {
        method: "POST",
        body: { tx_signature: signature, wallet_address: wallet },
      });
      invalidateAll();
      toast.success("Entry fee refunded from escrow to your wallet.", "Refund complete");
    } catch (error: any) {
      toast.error(error?.message || "Could not refund the entry fee.");
    } finally {
      setRefunding(false);
    }
  }

  async function handleStart() {
    setStarting(true);
    try {
      await api(`/api/leagues/${id}/start`, { method: "POST", body: {} });
      invalidateAll();
      setStartOpen(false);
      toast.success("Kick-off! Portfolios are now locked and prices are fixed.", "League is live");
    } catch (error: any) {
      toast.error(error?.message || "Could not start the league.");
    } finally {
      setStarting(false);
    }
  }

  async function handleAddRivals() {
    setAddingRivals(true);
    try {
      const response = await api<{ added: number; notice: string }>(`/api/leagues/${id}/demo-rivals`, {
        method: "POST",
        body: { count: 3 },
      });
      invalidateAll();
      toast.success(response.notice, `${response.added} demo rivals added`);
    } catch (error: any) {
      toast.error(error?.message || "Could not add demo rivals.");
    } finally {
      setAddingRivals(false);
    }
  }

  async function handleRegisterOnchain() {
    setRegistering(true);
    try {
      if (!phantom.connected) await phantom.connect();
      const signature = await phantom.sendMemo(MEMO.create(league!.id));
      await api(`/api/leagues/${id}/onchain`, {
        method: "POST",
        body: { tx_signature: signature, wallet_address: phantom.address },
      });
      invalidateAll();
      toast.success("League registration confirmed on Solana Devnet.", "On-chain");
    } catch (error: any) {
      toast.error(error?.message || "The on-chain registration could not be verified.");
    } finally {
      setRegistering(false);
    }
  }

  async function handleClaimPrize() {
    if (!myPrize || !myRow || !league) return;
    if (!devnetLeague) {
      toast.info("Demo prizes are simulated credits and are not claimable on-chain.");
      return;
    }
    setClaiming(true);
    try {
      if (!phantom.available) {
        throw new Error("Phantom was not detected. On mobile, open this page in the Phantom in-app browser.");
      }
      const wallet = phantom.address || (await phantom.connect());
      if (session?.user?.wallet_address && session.user.wallet_address !== wallet) {
        throw new Error("Connect the winning wallet to claim this prize.");
      }
      const { claimPrize } = await import("../lib/escrow");
      const signature = await claimPrize({ league, wallet, signAndSend: phantom.signAndSend });
      await api(`/api/leagues/${id}/prize-claim`, {
        method: "POST",
        body: { tx_signature: signature, wallet_address: wallet },
      });
      invalidateAll();
      toast.success("Prize transferred from the escrow vault to your wallet.", "Prize claimed");
    } catch (error: any) {
      toast.error(error?.message || "Could not claim the prize.");
    } finally {
      setClaiming(false);
    }
  }

  if (leagueQuery.isLoading) return <LoadingPage label="Loading league" />;
  if (leagueQuery.isError || !league) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Trophy className="h-5 w-5" />}
          title="League not found"
          description={(leagueQuery.error as any)?.message || "This competition may have been removed."}
          action={<Link to="/leagues"><Button>Back to leagues</Button></Link>}
        />
      </div>
    );
  }

  const progress = (league.participant_count / Math.max(1, league.max_participants)) * 100;
  const timeTarget = league.status === "live" ? league.end_at : league.start_at;
  const started = league.status === "live" || league.status === "completed";
  const eligibleCount = eligibleQuery.data?.total ?? league.eligible_count ?? 0;

  return (
    <div className="pb-10">
      {/* Hero */}
      <section className="shell pt-5">
        <Link to="/leagues" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> All leagues
        </Link>
        <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="hero-mesh relative border-b border-line px-5 py-7 sm:px-8 sm:py-9">
            <div className="hero-grid pointer-events-none absolute inset-0 opacity-40" />
            <div className="relative flex flex-col gap-7 lg:flex-row lg:items-start lg:justify-between">
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <CategoryBadge category={league.category} theme={league.theme} short={league.category_short} />
                  <StatusBadge phase={league.phase} status={league.status} />
                  {league.is_demo ? <Badge tone="gold">Demo competition</Badge> : null}
                  {league.visibility === "private" ? <Badge tone="violet">Private</Badge> : null}
                  {league.onchain_registered ? <Badge tone="success">On Solana</Badge> : null}
                </div>
                <p className="mt-4 font-mono text-[8px] uppercase tracking-[0.16em] text-muted">Fixture · {league.category_label} · {league.visibility}</p>
                <h1 className="mt-1 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-5xl">{league.name}</h1>
                <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-muted">{league.description}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3 text-[10px] font-medium text-muted">
                  <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> {league.participant_count}/{league.max_participants} players</span>
                  <span className="inline-flex items-center gap-1.5"><Coins className="h-3.5 w-3.5" /> {money(league.starting_capital, { digits: 0 })} virtual budget</span>
                  <span className="inline-flex items-center gap-1.5"><Target className="h-3.5 w-3.5" /> Up to {league.max_assets} assets</span>
                  <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" /> {Math.round(league.duration_hours / 24) || 1} days</span>
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <AvatarPile participants={league.avatar_pile} max={5} />
                  <span className="text-[10px] text-muted">
                    {league.participant_count ? "Competing now" : "No players yet"}
                  </span>
                </div>
              </div>

              <div className="w-full shrink-0 border border-line bg-surface p-4 sm:max-w-[304px]">
                <div className="flex items-center justify-between">
                  <p className="rule-label">
                    {league.status === "live" ? "Settlement in" : league.status === "open" ? "Kick-off in" : "Final"}
                  </p>
                  {league.status === "live" ? <span className="h-1 w-1 animate-pulse rounded-full bg-brand-600" /> : null}
                </div>
                <div className="mt-1.5">
                  {league.status === "completed" ? <span className="font-display text-xl font-semibold text-copper">Settled</span> : <Countdown target={timeTarget} className="text-lg font-semibold" />}
                </div>
                <div className="mt-3 grid grid-cols-2 divide-x divide-line border-y border-line">
                  <div className="py-2 pr-3">
                    <p className="rule-label text-[8px]">Prize pool</p>
                    <p className="mono mt-0.5 text-[11px] font-semibold">{money(league.prize_pool_usd)}</p>
                  </div>
                  <div className="py-2 pl-3">
                    <p className="rule-label text-[8px]">Entry</p>
                    <p className="mono mt-0.5 text-[11px] font-semibold">{league.entry_fee_usd > 0 ? money(league.entry_fee_usd) : "Free"}</p>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.08em] text-muted">
                    <span>{league.spots_left} spots left</span>
                    <span>{Math.round(progress)}% full</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-brand-600 dark:bg-brand-300" style={{ width: `${Math.min(100, progress)}%` }} />
                  </div>
                </div>
                <div className="mt-4">
                  {refunded ? (
                    <Badge tone="success">Refund completed</Badge>
                  ) : refundable ? (
                    <Button className="w-full" variant="gold" onClick={handleRefund} loading={refunding} icon={<ShieldCheck className="h-4 w-4" />}>
                      Refund {money(myParticipation?.payment_amount_base_units ? myParticipation.payment_amount_base_units / 1_000_000 : league.entry_fee_usd)} Devnet USDC
                    </Button>
                  ) : canJoin ? (
                    <Button className="w-full" onClick={() => (isAuthenticated ? setJoinOpen(true) : openAuth())} icon={<Rocket className="h-4 w-4" />}>
                      {devnetLeague ? "Join & pay entry" : "Join this league"}
                    </Button>
                  ) : league.is_member ? (
                    <Link to={`/leagues/${league.id}/portfolio`}>
                      <Button className="w-full" icon={league.my_portfolio ? <ArrowUpRight className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}>
                        {league.my_portfolio ? "View my portfolio" : "Build my portfolio"}
                      </Button>
                    </Link>
                  ) : league.status === "completed" ? (
                    <Button variant="secondary" className="w-full" onClick={() => setTab("leaderboard")} icon={<Trophy className="h-4 w-4" />}>
                      Final standings
                    </Button>
                  ) : (
                    <Button variant="secondary" className="w-full" disabled>
                      {league.status === "live" ? "Entries closed" : "League full"}
                    </Button>
                  )}
                </div>
                {isCreator && league.status === "open" ? (
                  <>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setStartOpen(true)} icon={<Play className="h-3.5 w-3.5" />}>
                        Start now
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setInviteOpen(true)} icon={<Link2 className="h-3.5 w-3.5" />}>
                        Invite
                      </Button>
                    </div>
                    {!devnetLeague ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-2 w-full border border-dashed border-line text-muted hover:text-ink"
                        onClick={handleAddRivals}
                        loading={addingRivals}
                        icon={<Users className="h-3.5 w-3.5" />}
                      >
                        Add 3 demo rivals for testing
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {isCreator && !league.is_member && league.status === "open" ? (
                  <p className="mt-3 rounded-lg bg-elevated px-2.5 py-2 text-[10px] leading-relaxed text-muted">
                    You own this league. You are not registered as a player — join and pay the entry fee to compete.
                  </p>
                ) : null}
                {isCreator && league.status !== "open" && league.invite_code ? (
                  <button onClick={() => setInviteOpen(true)} className="mt-2 flex w-full items-center justify-center gap-1 border-b border-transparent text-[9px] font-semibold text-muted hover:border-line hover:text-ink">
                    <Link2 className="h-3 w-3" /> Share invitation
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {league.status === "completed" && rows[0] ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-ochre/[0.06] px-5 py-3 sm:px-8">
              <div className="flex items-center gap-2.5">
                <Crown className="h-5 w-5 text-gold" />
                <div>
                  <p className="text-xs font-bold">{rows[0].user.display_name} won {league.name}</p>
                  <p className="text-[10px] text-muted">
                    {pct(rows[0].return_pct)} return · {money(rows[0].prize_usd)} {devnetLeague ? "Devnet USDC prize" : "simulated prize"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="gold">Settled {relativeTime(league.settled_at)}</Badge>
                {myPrize && myPrize.amount_usd > 0 && devnetLeague && myPrize.status !== "claimed" ? (
                  <Button size="sm" variant="gold" onClick={handleClaimPrize} loading={claiming} icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                    Claim {money(myPrize.amount_usd)} Devnet USDC
                  </Button>
                ) : null}
                {myPrize && myPrize.status === "claimed" ? (
                  <>
                    <Badge tone="success">Prize claimed</Badge>
                    {myPrize.tx_signature ? (
                      <a href={myPrize.explorer_url || `https://explorer.solana.com/tx/${myPrize.tx_signature}?cluster=devnet`} target="_blank" rel="noreferrer" className="text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">
                        View transfer
                      </a>
                    ) : null}
                  </>
                ) : null}
                {myPrize && myPrize.amount_usd > 0 && !devnetLeague ? <Badge tone="neutral">Simulated prize</Badge> : null}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Tabs */}
      <div className="shell mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            tabs={[
              { value: "leaderboard", label: "Leaderboard", count: rows.length },
              { value: "portfolios", label: "Portfolios", count: league.participant_count },
              { value: "rules", label: "Rules & assets" },
              { value: "activity", label: "Activity" },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="flex items-center gap-2">
            <MarketFreshness
              market={boardQuery.data?.leaderboard ? { stale: boardQuery.data.leaderboard.prices_stale, as_of: boardQuery.data.leaderboard.price_as_of } : null}
              locked={league.status === "completed"}
            />
            {league.is_member ? (
              <Link to={`/leagues/${league.id}/portfolio`}>
                <Button size="sm" variant="outline" icon={<Sparkles className="h-3.5 w-3.5" />}>My portfolio</Button>
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shell mt-4 grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {tab === "leaderboard" ? (
            <div className="space-y-4">
              {rows.length >= 3 ? (
                <Card className="p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <p className="eyebrow">Podium</p>
                    <Badge tone={league.status === "live" ? "success" : "neutral"} dot>{league.status === "live" ? "Live standings" : "Final standings"}</Badge>
                  </div>
                  <Podium rows={rows} />
                </Card>
              ) : null}
              <Card className="p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">Standings</h2>
                    <p className="text-[11px] text-muted">
                      {league.status === "live" ? "Live percentage return, ranked server-side." : league.status === "completed" ? "Settled with locked historical prices." : "Entries open. Standings begin at kick-off."}
                    </p>
                  </div>
                  {boardQuery.data?.leaderboard?.biggest_gainer ? (
                    <span className="chip">Top return {pct(boardQuery.data.leaderboard.biggest_gainer.return_pct)}</span>
                  ) : null}
                </div>
                {boardQuery.isLoading ? (
                  <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12" />)}</div>
                ) : (
                  <LeaderboardTable
                    rows={rows}
                    currentUserId={session?.user?.id}
                    onRowClick={(row) => {
                      if (started) setPortfolioParticipant(row.participant_id);
                      else toast.info("Portfolios unlock at kick-off.");
                    }}
                    showPrize={league.status === "completed"}
                    status={league.status}
                  />
                )}
                <DataSourceNote
                  market={boardQuery.data?.leaderboard ? { stale: boardQuery.data.leaderboard.prices_stale, as_of: boardQuery.data.leaderboard.price_as_of } : null}
                  locked={league.status === "completed"}
                  lockedAt={league.settled_at}
                  className="mt-3"
                />
              </Card>
              {rows.length ? (
                <Card className="p-4 sm:p-5">
                  <div className="mb-2 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold">Return distribution</h3>
                      <p className="text-[11px] text-muted">How the field is performing.</p>
                    </div>
                    <Badge tone="neutral">{rows.length} players</Badge>
                  </div>
                  <ReturnDistribution rows={rows} />
                </Card>
              ) : null}
            </div>
          ) : null}

          {tab === "portfolios" ? (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">Player portfolios</h2>
                  <p className="text-[11px] text-muted">
                    {league.show_portfolios ? "Portfolios become visible once the league starts." : "Portfolios are private in this league."}
                  </p>
                </div>
                <Badge tone="neutral">{league.participant_count} players</Badge>
              </div>
              <div className="mt-4 divide-y divide-line/70">
                {league.participants.map((participant) => {
                  const row = rows.find((r) => r.user?.id === participant.user?.id || r.user?.id === participant.id);
                  const isMe = participant.user?.id === session?.user?.id || participant.id === session?.user?.id;
                  return (
                    <div key={participant.participant_id || participant.id} className="flex items-center gap-3 py-3">
                      <Avatar name={participant.user?.display_name || participant.display_name} color={participant.user?.avatar_color || participant.avatar_color} size="sm" isDemo={participant.is_demo} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-xs font-bold">{participant.user?.display_name || participant.display_name}</p>
                          {participant.is_demo ? <span className="rounded bg-gold/15 px-1 text-[8px] font-bold uppercase text-amber-700 dark:text-gold">Demo</span> : null}
                          {isMe ? <Badge tone="info">You</Badge> : null}
                          {participant.entry_mode === "solana" ? <Badge tone="violet">Devnet receipt</Badge> : null}
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted">
                          Joined {relativeTime(participant.joined_at)} · {participant.status}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-muted">{started && row ? money(row.value, { digits: 0 }) : "—"}</p>
                        {started && row ? <p className={cn("mono text-xs font-bold", row.return_pct >= 0 ? "metric-up" : "metric-down")}>{pct(row.return_pct)}</p> : null}
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!started || (!league.show_portfolios && !isMe && !isCreator)}
                        onClick={() => setPortfolioParticipant(participant.participant_id || participant.id || null)}
                      >
                        View
                      </Button>
                    </div>
                  );
                })}
              </div>
              {!league.show_portfolios ? (
                <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-elevated px-3 py-2 text-[10px] text-muted">
                  <Lock className="mt-0.5 h-3 w-3 shrink-0" /> The creator disabled public portfolio viewing.
                </p>
              ) : null}
            </Card>
          ) : null}

          {tab === "rules" ? (
            <div className="space-y-4">
              <Card className="p-4 sm:p-5">
                <h2 className="text-base font-bold">League rules</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {[
                    { label: "Virtual starting capital", value: money(league.starting_capital, { digits: 0 }), hint: "Identical for every player" },
                    { label: "Maximum assets", value: `${league.max_assets} assets`, hint: `Minimum ${league.rules.min_asset_allocation_pct}% per asset` },
                    { label: "Prize distribution", value: league.prize_label, hint: league.entry_fee_usd > 0 ? `${money(league.prize_pool_usd)} simulated pool` : "Glory only" },
                    { label: "Settlement", value: formatDate(league.end_at), hint: "Prices locked at settlement" },
                    { label: "Transfers", value: `${league.rules.transfer_rules.free_transfers_per_week ?? 5} free / week`, hint: `${league.rules.transfer_rules.extra_transfer_penalty_pct ?? 0.5}% penalty per extra transfer` },
                    { label: "Final lock", value: `${league.rules.transfer_rules.lock_before_end_hours ?? 24}h before end`, hint: "No changes in the final window" },
                  ].map((rule) => (
                    <div key={rule.label} className="rounded-xl border border-line bg-elevated/40 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{rule.label}</p>
                      <p className="mt-1 text-sm font-bold">{rule.value}</p>
                      <p className="mt-0.5 text-[10px] text-muted">{rule.hint}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-xl border border-brand-500/20 bg-brand-500/5 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-300">Eligibility filter · {league.rules.eligibility_label}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {league.rules.eligibility.categories?.length ? league.rules.eligibility.categories.map((c) => <Badge key={c} tone="info">{c.replace(/-/g, " ")}</Badge>) : <Badge tone="neutral">All categories</Badge>}
                    {league.rules.eligibility.networks?.map((network) => <Badge key={network} tone="violet">{network}</Badge>)}
                    {league.rules.eligibility.max_market_cap ? <Badge tone="warning">≤ {money(league.rules.eligibility.max_market_cap, { compact: true })} mcap</Badge> : null}
                    {league.rules.eligibility.min_market_cap ? <Badge tone="warning">≥ {money(league.rules.eligibility.min_market_cap, { compact: true })} mcap</Badge> : null}
                    {league.rules.eligibility.min_volume_24h ? <Badge tone="neutral">Vol ≥ {money(league.rules.eligibility.min_volume_24h, { compact: true })}</Badge> : null}
                    {league.rules.eligibility.exclude_stablecoins ? <Badge tone="danger">Stablecoins excluded</Badge> : null}
                  </div>
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">Eligible assets</h2>
                    <p className="text-[11px] text-muted">
                      {league.frozen_at ? `Frozen at kick-off · ${eligibleCount} assets` : `${eligibleCount} assets currently match. The list freezes at kick-off.`}
                    </p>
                  </div>
                  <div className="relative w-48">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                    <input
                      value={assetSearch}
                      onChange={(event) => setAssetSearch(event.target.value)}
                      placeholder="Search assets"
                      className="input h-9 pl-8 text-xs"
                    />
                  </div>
                </div>
                <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                  {eligibleAssets.slice(0, assetLimit).map((asset) => (
                    <div key={asset.id} className="flex items-center gap-2 rounded-xl border border-line/70 bg-elevated/30 px-2.5 py-2">
                      <CoinLogo src={asset.image} symbol={asset.symbol} size={24} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-bold">{asset.symbol}</p>
                        <p className="truncate text-[9px] text-muted">{asset.name}</p>
                      </div>
                      <div className="text-right">
                        <p className="mono text-[10px] font-semibold">{money(asset.price, { digits: asset.price < 1 ? 4 : 2 })}</p>
                        <p className={cn("mono text-[9px] font-semibold", (asset.change_24h || 0) >= 0 ? "metric-up" : "metric-down")}>{pct(asset.change_24h || 0)}</p>
                      </div>
                    </div>
                  ))}
                </div>
                {!eligibleAssets.length ? <p className="py-6 text-center text-xs text-muted">No assets match this league's filters.</p> : null}
                {eligibleCount > eligibleAssets.length ? (
                  <Button variant="ghost" size="sm" className="mt-3 w-full" onClick={() => setAssetLimit((limit) => Math.min(300, limit + 60))}>
                    Show more assets
                  </Button>
                ) : null}
                <DataSourceNote market={eligibleQuery.data?.market} className="mt-3" />
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet/10 text-violet">
                      <Zap className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">Solana Devnet registry</h3>
                      <p className="mt-0.5 max-w-lg text-[11px] leading-relaxed text-muted">
                        Optionally stamp this league on Solana Devnet with a signed memo transaction.
                        The backend verifies the confirmed signature before showing it. This is a proof, not a payment.
                      </p>
                    </div>
                  </div>
                  {league.onchain_registered ? (
                    <a href={explorerTx(league.onchain_signature!)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" /> Confirmed <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : isCreator ? (
                    <Button size="sm" variant="outline" onClick={handleRegisterOnchain} loading={registering} icon={<Wallet className="h-3.5 w-3.5" />}>
                      Register on Devnet
                    </Button>
                  ) : (
                    <Badge tone="neutral">Not registered</Badge>
                  )}
                </div>
                {isCreator && !league.onchain_registered && !phantom.connected ? (
                  <p className="mt-3 rounded-lg bg-elevated px-3 py-2 text-[10px] text-muted">
                    Connect Phantom to create the Devnet registration receipt. It costs nothing.
                  </p>
                ) : null}
                {league.settlement.note ? (
                  <p className="mt-3 rounded-lg bg-elevated px-3 py-2 text-[10px] leading-relaxed text-muted">
                    <span className="font-bold">Settlement:</span> {league.settlement.note}
                  </p>
                ) : null}
              </Card>
            </div>
          ) : null}

          {tab === "activity" ? (
            <Card className="p-4 sm:p-5">
              <h2 className="text-base font-bold">League activity</h2>
              <div className="mt-4 space-y-4">
                {league.activities.length ? league.activities.map((activity, index) => (
                  <div key={activity.id} className="relative flex gap-3">
                    {index < league.activities.length - 1 ? <span className="absolute left-[13px] top-7 h-full w-px bg-line" /> : null}
                    <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-elevated ring-1 ring-line">
                      <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                    </span>
                    <div className="min-w-0 pb-1">
                      <p className="text-xs font-semibold leading-relaxed">{activity.message}</p>
                      <p className="mt-0.5 text-[10px] text-muted">{relativeTime(activity.created_at)}</p>
                    </div>
                  </div>
                )) : <p className="text-sm text-muted">No activity yet.</p>}
              </div>
            </Card>
          ) : null}
        </div>

        {/* Sidebar */}
        <aside className="space-y-4">
          {prizePreview ? (
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Prize table</h3>
                <Badge tone={prizePreview.mode === "devnet" ? "success" : "gold"}>
                  {prizePreview.mode === "devnet" ? "Devnet USDC" : "Simulated"}
                </Badge>
              </div>
              <p className="mt-1 text-[10px] text-muted">
                {prizePreview.participants} players · {money(prizePreview.pool_usd)} {prizePreview.mode === "devnet" ? "net pool" : "pool"}
              </p>
              {prizePreview.mode === "devnet" ? (
                <p className="mt-1 text-[9px] leading-relaxed text-muted">
                  Gross {money(prizePreview.gross_pool_usd || 0)} · platform fee {money(prizePreview.platform_fee_usd || 0)} ({((prizePreview.platform_fee_bps || 0) / 100).toFixed(1)}%) · net {money(prizePreview.net_pool_usd || prizePreview.pool_usd)}
                </p>
              ) : null}
              <div className="mt-3 space-y-2">
                {prizePreview.prizes.map((prize: any) => (
                  <div key={prize.rank} className="flex items-center gap-2">
                    <span className={cn("flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold", prize.rank === 1 ? "bg-gold/20 text-amber-700 dark:text-gold" : "bg-elevated text-muted")}>
                      {prize.rank}
                    </span>
                    <div className="flex-1">
                      <div className="h-1.5 overflow-hidden rounded-full bg-line/60">
                        <div className={cn("h-full rounded-full", prize.rank === 1 ? "bg-gold" : "bg-brand-500/70")} style={{ width: `${prize.pct}%` }} />
                      </div>
                    </div>
                    <span className="mono w-14 text-right text-[11px] font-bold">{money(prize.amount_usd)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 border-t border-line pt-2 text-[9px] leading-relaxed text-muted">
                {prizePreview.mode === "devnet"
                  ? "Entry fees are held in the on-chain escrow vault. The platform fee is transferred to the treasury at settlement; winners claim from the vault. Devnet USDC has no real monetary value."
                  : "Demo credits only. No real funds are deposited, transferred or paid out."}
              </p>
            </Card>
          ) : null}

          <Card className="p-4">
            <h3 className="text-sm font-bold">At a glance</h3>
            <div className="mt-3 space-y-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Starts</span><span className="font-semibold">{formatDate(league.start_at)}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Ends</span><span className="font-semibold">{formatDate(league.end_at)}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Creator</span><span className="font-semibold">@{league.creator_handle}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Visibility</span><span className="font-semibold capitalize">{league.visibility}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Eligible universe</span><span className="font-semibold">{eligibleCount} assets</span></div>
            </div>
            {isCreator && league.invite_code ? (
              <div className="mt-3 border-t border-line pt-3">
                <InviteShare code={league.invite_code} path={league.invite_url || undefined} leagueName={league.name} compact />
              </div>
            ) : null}
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-mint" />
              <h3 className="text-sm font-bold">Fair play</h3>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Rankings are computed on the backend from stored quantities and CoinGecko prices.
              Participants cannot change their scores. Ties break by earlier submission, then handle.
            </p>
            <Link to="/rules" className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">
              Read the scoring rules <ArrowRight className="h-3 w-3" />
            </Link>
          </Card>

          {boardQuery.data?.leaderboard?.prices_stale ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
              <Info className="mb-1 h-3.5 w-3.5" />
              Market prices are cached. Standings remain visible, but portfolio changes that lock in prices are paused.
            </div>
          ) : null}
        </aside>
      </div>

      {/* Join modal */}
      <Modal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title={`Join ${league.name}`}
        description="Same budget, same rules, one leaderboard."
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[10px] text-muted">
              {paymentStage === "signing"
                ? "Approve the entry-fee transaction in Phantom…"
                : paymentStage === "confirming"
                  ? "Confirming the payment on Solana Devnet…"
                  : devnetLeague
                    ? "Entry fee goes to the on-chain escrow vault. Devnet USDC has no real value."
                    : "Entry fee and prizes are simulated."}
            </p>
            {devnetLeague && !phantom.available ? (
              <a href={phantomBrowseUrl} className="inline-flex items-center justify-center gap-2 rounded-lg bg-action-600 px-4 py-2 text-xs font-bold text-white">
                Open in Phantom
              </a>
            ) : (
              <Button onClick={handleJoin} loading={joining} icon={<Rocket className="h-4 w-4" />}>
                {devnetLeague ? `Pay ${money(league.entry_fee_usd)} Devnet USDC` : "Confirm entry"}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Virtual capital", value: money(league.starting_capital, { digits: 0 }) },
              { label: "Max assets", value: `${league.max_assets}` },
              { label: "Entry fee", value: league.entry_fee_usd > 0 ? `${money(league.entry_fee_usd)} ${devnetLeague ? "Devnet USDC" : "simulated"}` : "Free" },
              { label: "Prize pool", value: `${money(league.prize_pool_usd)} ${devnetLeague ? "net Devnet USDC" : "simulated"}` },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-line bg-elevated/40 p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{item.label}</p>
                <p className="mt-0.5 text-xs font-bold">{item.value}</p>
              </div>
            ))}
          </div>
          {league.visibility === "private" && !isCreator ? (
            <div>
              <label className="label">Invitation code</label>
              <input value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} className="input mono uppercase" placeholder="ABC123" />
            </div>
          ) : null}
          {devnetLeague ? (
            <div className="rounded-xl border border-line bg-elevated/40 p-3 text-[10px] leading-relaxed text-muted">
              <p className="font-bold text-ink">Solana Devnet escrow payment</p>
              <p className="mt-1">
                Your wallet transfers {money(league.entry_fee_usd)} Devnet USDC to the league vault. You are registered only after the transaction is confirmed and verified on-chain. Winners claim prizes from escrow after settlement. Devnet USDC has no real monetary value.
              </p>
              {session?.user?.is_demo ? (
                <p className="mt-2 font-semibold text-copper">
                  You are signed in as a demo account. Sign out and sign in with Phantom to join a Devnet USDC league.
                </p>
              ) : null}
              {!phantom.available ? (
                <p className="mt-2 font-semibold text-copper">
                  Phantom is not detected here. On mobile, open this page inside Phantom's in-app browser.
                </p>
              ) : null}
            </div>
          ) : phantom.connected ? (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-line bg-elevated/40 p-3">
              <input type="checkbox" checked={withReceipt} onChange={(event) => setWithReceipt(event.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span>
                <span className="block text-xs font-bold">Add a Solana Devnet participation receipt</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-muted">
                  Sends a free memo transaction from your connected wallet. The backend verifies it before storing the signature.
                </span>
              </span>
            </label>
          ) : null}
          <p className="text-[10px] leading-relaxed text-muted">
            By joining you accept the league rules. Portfolios use virtual USDC only. This is a competition, not an investment.
          </p>
        </div>
      </Modal>

      {/* Invite modal */}
      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite players" description="Share the link or QR code. Private leagues need this code.">
        {league.invite_code ? (
          <InviteShare code={league.invite_code} path={league.invite_url || undefined} leagueName={league.name} />
        ) : (
          <p className="text-sm text-muted">Invitation details are only available to the league creator.</p>
        )}
        <div className="mt-4 rounded-xl bg-elevated p-3 text-[10px] leading-relaxed text-muted">
          {devnetLeague
            ? "Entry fees are Devnet USDC paid into the league escrow. You are not automatically registered — you must join and pay like every other player."
            : "Entry fees are simulated. Invitees can use demo mode without a wallet."}
        </div>
      </Modal>

      {/* Participant portfolio modal */}
      <Modal
        open={Boolean(portfolioParticipant)}
        onClose={() => setPortfolioParticipant(null)}
        title={participantPortfolio.data?.participant?.user?.display_name ? `${participantPortfolio.data.participant.user.display_name}'s portfolio` : "Player portfolio"}
        description={started ? "Submitted allocation and live performance." : "Portfolios unlock at kick-off."}
        size="lg"
      >
        {participantPortfolio.isLoading ? (
          <div className="space-y-3"><div className="skeleton h-40" /><div className="skeleton h-20" /></div>
        ) : participantPortfolio.isError ? (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400">
            {(participantPortfolio.error as any)?.message || "This portfolio is hidden."}
          </div>
        ) : participantPortfolio.data?.portfolio ? (
          <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
            <div>
              <AllocationDonut
                assets={participantPortfolio.data.portfolio.assets.map((asset) => ({ symbol: asset.symbol, value: asset.value, allocation_pct: asset.allocation_pct, image: asset.image }))}
                centerLabel="Portfolio"
                centerValue={money(participantPortfolio.data.portfolio.value, { digits: 0 })}
                height={190}
              />
              <div className="mt-2 rounded-xl bg-elevated p-3 text-center">
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Return</p>
                <p className={cn("mono text-lg font-bold", participantPortfolio.data.portfolio.return_pct >= 0 ? "metric-up" : "metric-down")}>
                  {pct(participantPortfolio.data.portfolio.return_pct)}
                </p>
                <p className="mono text-[10px] text-muted">{signedMoney(participantPortfolio.data.portfolio.profit)}</p>
              </div>
            </div>
            <div>
              <PortfolioAssetsList assets={participantPortfolio.data.portfolio.assets} />
              <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-muted">
                <span className="chip">{participantPortfolio.data.portfolio.asset_count} assets</span>
                <span className="chip">{participantPortfolio.data.portfolio.transfers} transfers</span>
                {participantPortfolio.data.portfolio.penalty_pct > 0 ? <span className="chip text-amber-600">−{participantPortfolio.data.portfolio.penalty_pct.toFixed(2)}% penalty</span> : null}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={startOpen}
        onClose={() => setStartOpen(false)}
        onConfirm={handleStart}
        title="Start this league now?"
        description={
          <div className="space-y-2">
            <p>Kick-off locks every submitted portfolio and fixes the starting prices. Players can still make limited transfers during the league.</p>
            <p className="font-semibold text-ink">This cannot be undone.</p>
          </div>
        }
        confirmLabel="Start league"
        loading={starting}
      />
    </div>
  );
}
