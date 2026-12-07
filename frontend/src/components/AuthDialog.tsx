import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowRight, ExternalLink, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { useSession } from "../lib/session";
import { shortAddress } from "../lib/utils";
import { Badge, Button, Input, Modal } from "./ui";

export function AuthDialog() {
  const { authOpen, closeAuth, loginDemo, walletLogin, isAuthenticated } = useSession();
  const wallet = useWallet();
  const [tab, setTab] = useState<"demo" | "wallet">("demo");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phantomAvailable, setPhantomAvailable] = useState(true);

  useEffect(() => {
    if (!authOpen) return;
    setError(null);
    setLoading(false);
    const detected = Boolean((window as any).phantom?.solana) || wallet.connected || Boolean((wallet as any).wallet);
    setPhantomAvailable(detected);
  }, [authOpen, wallet.connected, wallet.wallet]);

  useEffect(() => {
    if (isAuthenticated && authOpen) closeAuth();
  }, [isAuthenticated, authOpen, closeAuth]);

  async function handleDemo() {
    setError(null);
    setLoading(true);
    try {
      await loginDemo(name.trim() || "Demo Player");
    } catch (e: any) {
      setError(e?.message || "Could not start demo mode.");
    } finally {
      setLoading(false);
    }
  }

  async function handleWallet() {
    setError(null);
    setLoading(true);
    try {
      if (!wallet.connected) {
        if (!wallet.wallet) {
          const phantom = (wallet.wallets || []).find((w: any) => /phantom/i.test(w.adapter?.name || ""));
          if (phantom) await wallet.select(phantom.adapter.name);
        }
        await wallet.connect();
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      await walletLogin();
    } catch (e: any) {
      setError(e?.message || "Wallet verification failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={authOpen}
      onClose={closeAuth}
      title="Enter the league"
      description="Use demo mode to explore instantly, or verify a Solana wallet for on-chain receipts."
      size="md"
    >
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-elevated p-1 ring-1 ring-line">
        <button
          onClick={() => setTab("demo")}
          className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === "demo" ? "bg-surface shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}
        >
          <Sparkles className="h-4 w-4" /> Demo mode
        </button>
        <button
          onClick={() => setTab("wallet")}
          className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === "wallet" ? "bg-surface shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}
        >
          <Wallet className="h-4 w-4" /> Phantom
        </button>
      </div>

      {tab === "demo" ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl border border-brand-500/20 bg-brand-500/5 p-3.5">
            <div className="flex items-center gap-2">
              <Badge tone="info">Demo</Badge>
              <p className="text-xs font-semibold text-ink">No wallet. No real money. Full experience.</p>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              You'll get a clearly-labelled demo account. Portfolios use virtual USDC, entry fees are simulated,
              and you can join every demo league immediately.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="demo-name">Display name</label>
            <Input
              id="demo-name"
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex Morgan"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleDemo();
              }}
            />
            <p className="mt-1.5 text-[11px] text-muted">You can change this later. It appears on leaderboards.</p>
          </div>
          {error ? <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p> : null}
          <Button className="w-full" size="lg" onClick={handleDemo} loading={loading} icon={<Sparkles className="h-4 w-4" />}>
            Explore in demo mode
          </Button>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl border border-line bg-elevated/50 p-3.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-mint" />
              <p className="text-xs font-semibold">Solana Devnet · free signature only</p>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Signing in proves you own the wallet. It is not a transaction, moves no funds, and costs nothing.
              Participation receipts are optional and always use Devnet.
            </p>
          </div>

          {wallet.connected && wallet.publicKey ? (
            <div className="rounded-xl border border-line bg-surface p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Connected wallet</p>
              <p className="mono mt-1 text-sm font-semibold">{shortAddress(wallet.publicKey.toBase58(), 8)}</p>
            </div>
          ) : null}

          {!phantomAvailable && !wallet.connected ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
              Phantom was not detected. Install the browser extension or use demo mode.
              <a href="https://phantom.app/download" target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-1 font-bold underline">
                Get Phantom <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : null}

          {error ? <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p> : null}

          <Button className="w-full" size="lg" onClick={handleWallet} loading={loading} icon={<Wallet className="h-4 w-4" />}>
            {wallet.connected ? "Sign in with this wallet" : "Connect Phantom on Devnet"}
            <ArrowRight className="h-4 w-4" />
          </Button>
          {wallet.connected ? (
            <button
              onClick={() => wallet.disconnect()}
              className="w-full text-center text-xs font-semibold text-muted transition hover:text-ink"
            >
              Disconnect wallet
            </button>
          ) : null}
        </div>
      )}

      <p className="mt-5 border-t border-line pt-4 text-[11px] leading-relaxed text-muted">
        Virtual portfolio balances and prize pools are simulated and separate from any wallet balance.
        No real money is ever at stake.
      </p>
    </Modal>
  );
}
