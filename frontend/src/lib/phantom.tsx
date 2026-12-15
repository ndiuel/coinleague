import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

type PhantomProvider = any;

type PhantomContextValue = {
  provider: PhantomProvider | null;
  address: string | null;
  connected: boolean;
  connecting: boolean;
  available: boolean;
  error: string | null;
  connect: () => Promise<string>;
  disconnect: () => Promise<void>;
  signMessage: (message: string) => Promise<Uint8Array>;
  sendMemo: (memo: string) => Promise<string>;
  signAndSend: (transaction: any) => Promise<string>;
};

const PhantomContext = createContext<PhantomContextValue | null>(null);

function detectProvider(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const modern = (window as any).phantom?.solana;
  if (modern) return modern;
  const legacy = (window as any).solana;
  if (legacy?.isPhantom) return legacy;
  return null;
}

function toBase58(publicKey: any): string | null {
  if (!publicKey) return null;
  if (typeof publicKey === "string") return publicKey;
  if (typeof publicKey.toBase58 === "function") return publicKey.toBase58();
  return null;
}

export function PhantomProvider({ children }: { children: React.ReactNode }) {
  const [provider, setProvider] = useState<PhantomProvider | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listenersAttached = useRef(false);

  // Phantom injects after page load in some browsers. Poll briefly instead of
  // declaring it missing on the first render.
  useEffect(() => {
    let cancelled = false;
    const attach = (candidate: PhantomProvider) => {
      if (cancelled || !candidate) return;
      setProvider(candidate);
      setAddress(toBase58(candidate.publicKey));
      if (!listenersAttached.current) {
        listenersAttached.current = true;
        candidate.on?.("connect", (publicKey: any) => {
          setAddress(toBase58(publicKey) || toBase58(candidate.publicKey));
          setError(null);
        });
        candidate.on?.("disconnect", () => {
          setAddress(null);
        });
        candidate.on?.("accountChanged", (publicKey: any) => {
          setAddress(toBase58(publicKey || candidate.publicKey));
        });
      }
      // Restore an already-approved connection silently.
      if (!candidate.publicKey) {
        candidate.connect?.({ onlyIfTrusted: true })?.catch(() => {});
      }
    };

    const first = detectProvider();
    if (first) attach(first);
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      const found = detectProvider();
      if (found) {
        attach(found);
        window.clearInterval(timer);
      } else if (attempts >= 12) {
        window.clearInterval(timer);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const connect = useCallback(async () => {
    setError(null);
    setConnecting(true);
    try {
      const current = provider || detectProvider();
      if (!current) {
        throw new Error(
          "Phantom was not detected in this browser. Install the Phantom extension, open this site in a normal browser tab (not an embedded preview), or use demo mode.",
        );
      }
      setProvider(current);
      await current.connect();
      const nextAddress = toBase58(current.publicKey);
      if (!nextAddress) throw new Error("Phantom connected but did not return a wallet address.");
      setAddress(nextAddress);
      return nextAddress;
    } catch (err: any) {
      const message = err?.message || "Could not connect Phantom.";
      setError(message);
      throw new Error(message);
    } finally {
      setConnecting(false);
    }
  }, [provider]);

  const disconnect = useCallback(async () => {
    try {
      const current = provider || detectProvider();
      await current?.disconnect?.();
    } catch {
      /* wallet may already be disconnected */
    }
    setAddress(null);
  }, [provider]);

  const signMessage = useCallback(
    async (message: string) => {
      const current = provider || detectProvider();
      if (!current) throw new Error("Phantom was not detected in this browser.");
      if (!current.publicKey) await connect();
      const encoded = new TextEncoder().encode(message);
      const result = await current.signMessage(encoded, "utf8");
      const signature = result?.signature ?? result;
      if (!(signature instanceof Uint8Array)) {
        throw new Error("Phantom returned an invalid signature.");
      }
      return signature;
    },
    [provider, connect],
  );

  const sendMemo = useCallback(
    async (memo: string) => {
      const current = provider || detectProvider();
      if (!current) throw new Error("Phantom was not detected in this browser.");
      const walletAddress = toBase58(current.publicKey) || (await connect());
      // Load the Solana SDK only when a memo transaction is actually requested,
      // so it does not sit in the initial page bundle.
      const [{ PublicKey }, { buildMemoTransaction, connection }] = await Promise.all([
        import("@solana/web3.js"),
        import("./solana"),
      ]);
      const tx = buildMemoTransaction(new PublicKey(walletAddress), memo);
      tx.feePayer = new PublicKey(walletAddress);
      const latest = await connection.getLatestBlockhash("confirmed");
      tx.recentBlockhash = latest.blockhash;
      const result = await current.signAndSendTransaction(tx);
      const signature = result?.signature ?? result;
      if (typeof signature !== "string") throw new Error("Phantom did not return a transaction signature.");
      const confirmation = await connection.confirmTransaction(
        { signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
        "confirmed",
      );
      if (confirmation.value.err) {
        throw new Error("The Devnet transaction failed on-chain. Nothing was recorded.");
      }
      return signature;
    },
    [provider, connect],
  );

  const signAndSend = useCallback(
    async (transaction: any) => {
      const current = provider || detectProvider();
      if (!current) throw new Error("Phantom was not detected in this browser.");
      if (!current.publicKey) await connect();
      const result = await current.signAndSendTransaction(transaction);
      const signature = result?.signature ?? result;
      if (typeof signature !== "string") {
        throw new Error("Phantom did not return a transaction signature.");
      }
      return signature;
    },
    [provider, connect],
  );

  const value = useMemo<PhantomContextValue>(
    () => ({
      provider,
      address,
      connected: Boolean(address),
      connecting,
      available: Boolean(provider),
      error,
      connect,
      disconnect,
      signMessage,
      sendMemo,
      signAndSend,
    }),
    [provider, address, connecting, error, connect, disconnect, signMessage, sendMemo, signAndSend],
  );

  return <PhantomContext.Provider value={value}>{children}</PhantomContext.Provider>;
}

export function usePhantom() {
  const ctx = useContext(PhantomContext);
  if (!ctx) throw new Error("usePhantom must be used inside PhantomProvider");
  return ctx;
}
