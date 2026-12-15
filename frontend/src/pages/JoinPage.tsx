import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Coins, Lock, Sparkles, Trophy, Users } from "lucide-react";
import { api } from "../lib/api";
import { usePhantom } from "../lib/phantom";
import { useSession } from "../lib/session";
import type { LeagueDetail } from "../lib/types";
import { money, pct, relativeTime } from "../lib/utils";
import { useToast } from "../lib/toast";
import {
  AvatarPile,
  Badge,
  Button,
  Card,
  CategoryBadge,
  Countdown,
  EmptyState,
  LoadingPage,
  StatusBadge,
} from "../components/ui";

type InvitationPayload = {
  league: LeagueDetail;
  invitation: { code: string; uses: number; expires_at?: string | null };
  can_join: boolean;
};

export function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { isAuthenticated, openAuth, session } = useSession();
  const phantom = usePhantom();
  const [joining, setJoining] = useState(false);
  const [paymentStage, setPaymentStage] = useState<null | "signing" | "confirming">(null);
  const [refunding, setRefunding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = useQuery<InvitationPayload>({
    queryKey: ["invitation", code],
    queryFn: () => api(`/api/invitations/${code}`),
    enabled: Boolean(code),
    retry: false,
  });

  async function join() {
    if (!isAuthenticated) {
      openAuth();
      return;
    }
    if (!query.data) return;
    const league = query.data.league;
    const devnetLeague = league.entry_fee_mode === "devnet" && league.entry_fee_usd > 0;
    setJoining(true);
    setError(null);
    try {
      if (devnetLeague) {
        if (!session?.user || session.user.is_demo) {
          throw new Error("Sign in with your Phantom wallet to join a Devnet USDC league.");
        }
        if (!phantom.available) {
          throw new Error("Phantom was not detected. On mobile, open this page in the Phantom in-app browser.");
        }
        const wallet = phantom.address || (await phantom.connect());
        if (session.user.wallet_address && session.user.wallet_address !== wallet) {
          throw new Error("Connect the wallet linked to your CoinLeague account.");
        }
        setPaymentStage("signing");
        const { payEntry } = await import("../lib/escrow");
        const signature = await payEntry({ league, wallet, signAndSend: phantom.signAndSend });
        setPaymentStage("confirming");
        await api(`/api/leagues/${league.id}/join`, {
          method: "POST",
          body: { invite_code: code, tx_signature: signature, wallet_address: wallet },
        });
        toast.success("Entry fee confirmed in escrow. You are registered.", `Joined ${league.name}`);
      } else {
        await api(`/api/leagues/${league.id}/join`, {
          method: "POST",
          body: { invite_code: code },
        });
        toast.success("You're in. Build your portfolio before kick-off.", `Joined ${league.name}`);
      }
      queryClient.invalidateQueries({ queryKey: ["league", league.id] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      navigate(`/leagues/${league.id}/portfolio`);
    } catch (e: any) {
      setError(e?.message || "Could not join this league.");
    } finally {
      setPaymentStage(null);
      setJoining(false);
    }
  }

  async function refund() {
    if (!query.data) return;
    const league = query.data.league;
    setRefunding(true);
    setError(null);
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
      await api(`/api/leagues/${league.id}/refund`, {
        method: "POST",
        body: { tx_signature: signature, wallet_address: wallet },
      });
      queryClient.invalidateQueries({ queryKey: ["invitation", code] });
      queryClient.invalidateQueries({ queryKey: ["league", league.id] });
      toast.success("Entry fee refunded from escrow to your wallet.", "Refund complete");
    } catch (e: any) {
      setError(e?.message || "Could not refund the entry fee.");
    } finally {
      setRefunding(false);
    }
  }

  if (query.isLoading) return <LoadingPage label="Checking invitation" />;
  if (query.isError || !query.data) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Invitation not available"
          description={(query.error as any)?.message || "This invitation link is invalid, expired or the league was removed."}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/leagues"><Button>Browse public leagues</Button></Link>
              <Link to="/demo"><Button variant="outline">Try the demo</Button></Link>
            </div>
          }
        />
      </div>
    );
  }

  const { league, invitation, can_join } = query.data;
  const alreadyMember = league.is_member;
  const closed = league.status !== "open";
  const devnetLeague = league.entry_fee_mode === "devnet" && league.entry_fee_usd > 0;
  const myParticipation = league.my_participation;
  const paymentStatus = myParticipation?.payment_status || "not_required";
  const refundable = devnetLeague && league.status === "cancelled" && paymentStatus === "confirmed";
  const refunded = devnetLeague && paymentStatus === "refunded";
  const phantomBrowseUrl = `https://phantom.app/ul/browse/${encodeURIComponent(typeof window !== "undefined" ? window.location.href : "")}?ref=${encodeURIComponent(typeof window !== "undefined" ? window.location.origin : "")}`;

  return (
    <div className="shell max-w-4xl py-8 sm:py-12">
      <div className="text-center">
        <Badge tone="violet">Private invitation</Badge>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">You've been called up</h1>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-muted">
          {league.creator?.display_name || "A friend"} invited you to join their CoinLeague competition.
          {devnetLeague
            ? " Entry is paid in Devnet USDC into an on-chain escrow; Devnet tokens have no real monetary value."
            : " Entry is simulated, so all you need is a demo account."}
        </p>
      </div>

      <Card className="mt-7 overflow-hidden">
        <div className="hero-mesh relative border-b border-line p-5 sm:p-7">
          <div className="hero-grid pointer-events-none absolute inset-0 opacity-40" />
          <div className="relative flex flex-wrap items-start justify-between gap-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CategoryBadge category={league.category} theme={league.theme} short={league.category_short} />
                <StatusBadge phase={league.phase} status={league.status} />
                {league.is_demo ? <Badge tone="gold">Demo</Badge> : null}
                <Badge tone="violet">Code {invitation.code}</Badge>
              </div>
              <p className="mt-4 font-mono text-[8px] uppercase tracking-[0.16em] text-muted">Private invitation · {league.category_label}</p>
              <h2 className="mt-1 font-display text-3xl font-semibold leading-tight sm:text-4xl">{league.name}</h2>
              <p className="mt-3 max-w-lg text-[13px] leading-relaxed text-muted">{league.description}</p>
              <div className="mt-4 flex items-center gap-2">
                <AvatarPile participants={league.avatar_pile} max={5} />
                <span className="text-[10px] text-muted">
                  {league.participant_count}/{league.max_participants} players · {league.spots_left} spots left
                </span>
              </div>
            </div>
            <div className="w-full border border-line bg-surface p-4 sm:w-56">
              <p className="rule-label">
                {league.status === "open" ? "Kick-off" : league.status === "live" ? "Ends" : "Settled"}
              </p>
              <div className="mt-1">
                {closed ? <span className="font-display text-lg font-semibold">Closed</span> : <Countdown target={league.start_at} className="text-lg font-semibold" />}
              </div>
              <div className="mt-3 grid grid-cols-2 divide-x divide-line border-y border-line">
                <div className="py-2 pr-2">
                  <p className="rule-label text-[8px]">Budget</p>
                  <p className="mono mt-0.5 text-[10px] font-semibold">{money(league.starting_capital, { digits: 0 })}</p>
                </div>
                <div className="py-2 pl-2">
                  <p className="rule-label text-[8px]">Prize</p>
                  <p className="mono mt-0.5 text-[10px] font-semibold">{money(league.prize_pool_usd)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
          {[
            { icon: Users, label: "Players", value: `${league.participant_count}/${league.max_participants}` },
            { icon: Coins, label: "Entry fee", value: league.entry_fee_usd > 0 ? `${money(league.entry_fee_usd)} ${devnetLeague ? "Devnet USDC" : "simulated"}` : "Free" },
            { icon: Trophy, label: "Prize split", value: league.prize_label },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-2.5 rounded-xl border border-line bg-elevated/40 p-3">
              <item.icon className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">{item.label}</p>
                <p className="text-xs font-bold">{item.value}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-line p-5 sm:p-6">
          {error ? (
            <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400">
              {error}
            </div>
          ) : null}
          {refunded ? (
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" /> Refund completed — entry fee returned to your wallet.
            </div>
          ) : refundable ? (
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
              <div>
                <p className="text-sm font-bold">This league was cancelled</p>
                <p className="mt-0.5 text-[11px] text-muted">Your entry fee is available to refund from the escrow vault.</p>
              </div>
              <Button onClick={refund} loading={refunding} icon={<Coins className="h-4 w-4" />}>
                Refund {money(myParticipation?.payment_amount_base_units ? myParticipation.payment_amount_base_units / 1_000_000 : league.entry_fee_usd)} Devnet USDC
              </Button>
            </div>
          ) : alreadyMember ? (
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" /> You're already in this league.
              </div>
              <Link to={`/leagues/${league.id}/portfolio`}>
                <Button icon={<ArrowRight className="h-4 w-4" />}>Build your portfolio</Button>
              </Link>
            </div>
          ) : closed ? (
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
              <p className="text-sm text-muted">This league is no longer accepting players.</p>
              <Link to="/leagues"><Button variant="outline">Find another league</Button></Link>
            </div>
          ) : !can_join ? (
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
              <p className="text-sm text-muted">This league is full.</p>
              <Link to="/leagues"><Button variant="outline">Browse open leagues</Button></Link>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
              <div>
                <p className="text-sm font-bold">{devnetLeague ? `Pay ${money(league.entry_fee_usd)} Devnet USDC & join` : "Ready to draft?"}</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {paymentStage === "signing"
                    ? "Approve the entry-fee transaction in Phantom…"
                    : paymentStage === "confirming"
                      ? "Confirming the payment on Solana Devnet…"
                      : devnetLeague
                        ? "The entry fee goes into the league escrow vault. You register only after the transaction is confirmed."
                        : isAuthenticated
                          ? `You'll join as ${session?.user?.display_name}${session?.user?.is_demo ? " (demo)" : ""}.`
                          : "Sign in with demo mode or Phantom, then build your portfolio."}
                </p>
              </div>
              {devnetLeague && !phantom.available ? (
                <a href={phantomBrowseUrl} className="btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold">
                  Open in Phantom <ArrowRight className="h-4 w-4" />
                </a>
              ) : (
                <Button size="lg" onClick={join} loading={joining} icon={<Sparkles className="h-4 w-4" />}>
                  {!isAuthenticated ? "Sign in & join" : devnetLeague ? "Pay & join with Phantom" : "Join this league"}
                </Button>
              )}
            </div>
          )}
          <p className="mt-4 text-center text-[10px] leading-relaxed text-muted">
            {devnetLeague
              ? "Entry fee is held in the league escrow vault on Solana Devnet. Devnet USDC has no real monetary value. Winners are paid from escrow after settlement."
              : "Entry fees and prizes are simulated demo credits. No real money changes hands."}
            {" "}Invitation expires {invitation.expires_at ? relativeTime(invitation.expires_at) : "when the league starts"}.
          </p>
        </div>
      </Card>

      <div className="mt-4 text-center">
        <Link to={`/leagues/${league.id}`} className="text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">
          Preview the league first
        </Link>
      </div>
    </div>
  );
}
