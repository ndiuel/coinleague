import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Link2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import type { BlockchainTransaction } from "../lib/types";
import { copyToClipboard, formatDate, relativeTime, shortAddress } from "../lib/utils";
import { useToast } from "../lib/toast";
import { explorerAddress, explorerTx } from "../lib/solana";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingPage,
  Skeleton,
} from "../components/ui";

type SolanaStatus = {
  ok: boolean;
  network: string;
  rpc: string;
  version?: { "solana-core"?: string; "feature-set"?: number };
  latency_ms?: number;
  explorer?: string;
  error?: string;
};

export function WalletPage() {
  const { session, isAuthenticated, isDemo, openAuth, walletLogin } = useSession();
  const wallet = useWallet();
  const toast = useToast();
  const [connecting, setConnecting] = useState(false);
  const address = wallet.publicKey?.toBase58() || session?.user?.wallet_address || null;

  const status = useQuery<SolanaStatus>({
    queryKey: ["solana-status"],
    queryFn: () => api("/api/solana/status"),
    refetchInterval: 60_000,
  });
  const balance = useQuery<{ sol: number | null; lamports: number | null; network: string; error?: string }>({
    queryKey: ["solana-balance", address],
    queryFn: () => api(`/api/solana/balance/${address}`),
    enabled: Boolean(address),
    refetchInterval: 60_000,
  });
  const transactions = useQuery<{ transactions: BlockchainTransaction[] }>({
    queryKey: ["solana-transactions"],
    queryFn: () => api("/api/solana/transactions"),
    enabled: isAuthenticated,
  });

  if (!isAuthenticated) {
    return (
      <div className="shell py-16">
        <EmptyState
          icon={<Wallet className="h-5 w-5" />}
          title="Connect or demo, your call"
          description="Your virtual portfolio never touches your wallet. Sign in with demo mode to explore instantly, or verify Phantom for Devnet receipts."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={openAuth} icon={<Sparkles className="h-4 w-4" />}>Enter demo mode</Button>
              <Link to="/rules"><Button variant="outline">How it works</Button></Link>
            </div>
          }
        />
      </div>
    );
  }

  async function connectWallet() {
    setConnecting(true);
    try {
      if (!wallet.connected) await wallet.connect();
      toast.success("Wallet connected. Sign in to link it to your profile.");
    } catch (error: any) {
      toast.error(error?.message || "Could not connect Phantom.");
    } finally {
      setConnecting(false);
    }
  }

  async function verifyWallet() {
    setConnecting(true);
    try {
      if (!wallet.connected) await wallet.connect();
      await new Promise((resolve) => setTimeout(resolve, 250));
      await walletLogin();
    } catch (error: any) {
      toast.error(error?.message || "Could not verify the wallet.");
    } finally {
      setConnecting(false);
    }
  }

  const txs = transactions.data?.transactions || [];
  const profileWallet = session?.wallet;

  return (
    <div className="shell py-7 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">Account & receipts</p>
            {isDemo ? <Badge tone="gold">Demo account</Badge> : <Badge tone="success">Wallet verified</Badge>}
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Wallet & receipts</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            Your virtual budget lives inside CoinLeague. Solana Devnet is used only for verifiable,
            free participation receipts. No funds move.
          </p>
        </div>
        <Link to="/leagues"><Button variant="outline">Back to leagues</Button></Link>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar name={session?.user?.display_name} color={session?.user?.avatar_color} size="lg" isDemo={isDemo} />
                <div>
                  <div className="flex items-center gap-1.5">
                    <p className="text-base font-bold">{session?.user?.display_name}</p>
                    {isDemo ? <Badge tone="gold">Demo</Badge> : <Badge tone="success">Verified</Badge>}
                  </div>
                  <p className="text-[11px] text-muted">@{session?.user?.handle} · joined {relativeTime(session?.user?.created_at)}</p>
                  {profileWallet ? (
                    <button
                      onClick={async () => {
                        await copyToClipboard(profileWallet.address);
                        toast.success("Wallet address copied.");
                      }}
                      className="mono mt-1 inline-flex items-center gap-1 text-[10px] text-muted hover:text-ink"
                    >
                      {profileWallet.address} <Copy className="h-3 w-3" />
                    </button>
                  ) : (
                    <p className="text-[10px] text-muted">No wallet linked</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {profileWallet ? (
                  <a href={explorerAddress(profileWallet.address)} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline" icon={<ExternalLink className="h-3.5 w-3.5" />}>Explorer</Button>
                  </a>
                ) : null}
                {wallet.connected ? (
                  <Button size="sm" variant="secondary" onClick={() => wallet.disconnect()} icon={<Wallet className="h-3.5 w-3.5" />}>
                    Disconnect
                  </Button>
                ) : (
                  <Button size="sm" onClick={connectWallet} loading={connecting} icon={<Wallet className="h-3.5 w-3.5" />}>
                    Connect Phantom
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-elevated/40 p-3">
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Phantom wallet</p>
                <p className="mono mt-1 text-xs font-bold">{wallet.connected && wallet.publicKey ? shortAddress(wallet.publicKey.toBase58(), 8) : session?.user?.wallet_address ? shortAddress(session.user.wallet_address, 8) : "Not connected"}</p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {wallet.connected ? "Connected to Phantom" : "Install Phantom and connect to add receipts."}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-elevated/40 p-3">
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Devnet SOL balance</p>
                <p className="mono mt-1 text-xs font-bold">
                  {balance.isLoading ? "…" : balance.data?.sol != null ? `${balance.data.sol.toFixed(4)} SOL` : "—"}
                </p>
                <p className="mt-0.5 text-[10px] text-muted">Wallet balance only · separate from virtual USDC</p>
              </div>
            </div>

            {isDemo && !profileWallet ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-brand-500/20 bg-brand-500/5 p-3 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 text-brand-600 dark:text-brand-300" />
                  <div>
                    <p className="text-xs font-bold">Link a wallet (optional)</p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted">
                      Keep your demo progress and add confirmed Devnet receipts. Signing in with a wallet switches accounts.
                    </p>
                  </div>
                </div>
                <Button size="sm" onClick={verifyWallet} loading={connecting} icon={<Zap className="h-3.5 w-3.5" />}>
                  {wallet.connected ? "Verify wallet" : "Connect & verify"}
                </Button>
              </div>
            ) : null}

            {isDemo ? (
              <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
                Demo mode: portfolio funds, entry fees and prizes are virtual. Connecting a wallet does not convert anything into real money.
              </p>
            ) : null}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
              <div>
                <h2 className="text-base font-bold">On-chain receipts</h2>
                <p className="text-[11px] text-muted">Confirmed Solana Devnet memo transactions linked to your account.</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => transactions.refetch()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                Refresh
              </Button>
            </div>
            {transactions.isLoading ? (
              <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
            ) : txs.length ? (
              <div className="divide-y divide-line/70">
                {txs.map((tx) => (
                  <div key={tx.id} className="flex flex-wrap items-center gap-3 p-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet/10 text-violet">
                      <Link2 className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold capitalize">{tx.kind.replace(/_/g, " ")}</p>
                      <p className="mono truncate text-[10px] text-muted">{tx.memo || tx.signature}</p>
                      <p className="mt-0.5 text-[9px] text-muted">Slot {tx.slot?.toLocaleString() || "—"} · {formatDate(tx.block_time || tx.verified_at)}</p>
                    </div>
                    <Badge tone="success">Confirmed</Badge>
                    <a href={tx.explorer_url || explorerTx(tx.signature)} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="outline" icon={<ExternalLink className="h-3.5 w-3.5" />}>View</Button>
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<ShieldCheck className="h-5 w-5" />}
                  title="No receipts yet"
                  description="Join a league with the Devnet option, register a league on-chain, or claim a prize receipt. Each one is verified before it appears here."
                  action={<Link to="/leagues"><Button size="sm" variant="outline">Find a league</Button></Link>}
                />
              </div>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Solana Devnet</h3>
              <Badge tone={status.data?.ok ? "success" : "warning"} dot>{status.data?.ok ? "Operational" : "Checking"}</Badge>
            </div>
            <div className="mt-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Network</span><span className="font-semibold capitalize">{status.data?.network || "devnet"}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">RPC</span><span className="max-w-[160px] truncate font-mono text-[10px]">{status.data?.rpc || "—"}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Version</span><span className="font-semibold">{status.data?.version?.["solana-core"] || "—"}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">Latency</span><span className="font-semibold">{status.data?.latency_ms != null ? `${status.data.latency_ms} ms` : "—"}</span></div>
            </div>
            {status.data?.error ? <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-2 text-[10px] text-amber-800 dark:text-amber-200">{status.data.error}</p> : null}
            <a href="https://faucet.solana.com/" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">
              Get free Devnet SOL <ExternalLink className="h-3 w-3" />
            </a>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-brand-500" />
              <h3 className="text-sm font-bold">Virtual vs wallet</h3>
            </div>
            <div className="mt-3 space-y-2.5">
              <div className="rounded-lg border border-line p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-300">Virtual portfolio</p>
                <p className="mt-1 text-[10px] leading-relaxed text-muted">A simulated USDC budget inside the app. It drives rankings and can never be withdrawn.</p>
              </div>
              <div className="rounded-lg border border-line p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-violet">Solana Devnet</p>
                <p className="mt-1 text-[10px] leading-relaxed text-muted">Test network. Receipts prove participation; test SOL has no monetary value.</p>
              </div>
              <div className="rounded-lg border border-line p-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-muted">Real wallet</p>
                <p className="mt-1 text-[10px] leading-relaxed text-muted">CoinLeague never requests deposits or approvals to move funds. Sign-in signatures are free.</p>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-mint" />
              <h3 className="text-sm font-bold">How receipts are made</h3>
            </div>
            <ol className="mt-3 space-y-2 text-[10px] leading-relaxed text-muted">
              <li><span className="font-bold text-ink">1.</span> Connect Phantom on Devnet.</li>
              <li><span className="font-bold text-ink">2.</span> Join with a receipt, register your league, or claim a prize receipt.</li>
              <li><span className="font-bold text-ink">3.</span> Your wallet signs a memo transaction. It costs a tiny Devnet fee.</li>
              <li><span className="font-bold text-ink">4.</span> The backend confirms the signature with Solana RPC, then stores it.</li>
            </ol>
            <Link to="/rules" className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:underline dark:text-brand-300">
              Read the technical rules <ArrowUpRight className="h-3 w-3" />
            </Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}
