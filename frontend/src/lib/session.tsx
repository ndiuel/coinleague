import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import bs58 from "bs58";
import { api } from "./api";
import { signLoginMessage } from "./solana";
import type { SessionPayload } from "./types";
import { useToast } from "./toast";

type SessionContextValue = {
  session: SessionPayload | null;
  loading: boolean;
  isAuthenticated: boolean;
  isDemo: boolean;
  isAdmin: boolean;
  authOpen: boolean;
  openAuth: () => void;
  closeAuth: () => void;
  loginDemo: (name: string) => Promise<void>;
  logout: () => Promise<void>;
  walletLogin: () => Promise<void>;
  updateProfile: (payload: { display_name?: string; avatar_color?: string }) => Promise<void>;
  refresh: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const wallet = useWallet();
  const [authOpen, setAuthOpen] = useState(false);

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => api<SessionPayload>("/api/auth/session"),
    staleTime: 30_000,
    retry: 1,
  });

  const demoMutation = useMutation({
    mutationFn: (name: string) =>
      api<SessionPayload>("/api/auth/demo", { method: "POST", body: { display_name: name } }),
    onSuccess: (data) => {
      queryClient.setQueryData(["session"], data);
      queryClient.invalidateQueries();
      setAuthOpen(false);
      toast.success("You're in demo mode. No wallet or real money needed.", "Welcome to CoinLeague");
    },
  });

  const loginDemo = useCallback(
    async (name: string) => {
      await demoMutation.mutateAsync(name);
    },
    [demoMutation],
  );

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" });
    queryClient.clear();
    queryClient.setQueryData(["session"], {
      authenticated: false,
      user: null,
      wallet: null,
      mode: null,
      admin: false,
    } satisfies SessionPayload);
    try {
      await wallet.disconnect();
    } catch {
      /* wallet may not be connected */
    }
    toast.info("Signed out.");
  }, [queryClient, toast, wallet]);

  const walletLogin = useCallback(async () => {
    // Prefer the injected provider so the connect + sign steps are not lost to
    // an async wallet-adapter state update (a common source of "connect first"
    // races right after the Phantom popup closes).
    const injected = (window as any).phantom?.solana
      || ((window as any).solana?.isPhantom ? (window as any).solana : null);
    if (!wallet.connected && injected?.connect) {
      try {
        await injected.connect();
      } catch {
        /* fall back to the adapter below */
      }
    }
    const address = wallet.publicKey?.toBase58() || injected?.publicKey?.toBase58();
    if (!address) {
      throw new Error("Connect Phantom first, then sign the free verification message.");
    }
    const challenge = await api<{ nonce: string; message: string }>("/api/auth/wallet/nonce", {
      method: "POST",
      body: { address },
    });
    let signature: Uint8Array;
    try {
      signature = await signLoginMessage(wallet, challenge.message);
    } catch (error: any) {
      throw new Error(error?.message || "The signature was declined in your wallet.");
    }
    const payload = await api<SessionPayload>("/api/auth/wallet/verify", {
      method: "POST",
      body: { address, signature: bs58.encode(signature), nonce: challenge.nonce },
    });
    queryClient.setQueryData(["session"], payload);
    queryClient.invalidateQueries();
    setAuthOpen(false);
    toast.success(`Verified ${address.slice(0, 4)}…${address.slice(-4)} on Solana Devnet.`, "Wallet connected");
  }, [queryClient, toast, wallet]);

  const profileMutation = useMutation({
    mutationFn: (payload: { display_name?: string; avatar_color?: string }) =>
      api<SessionPayload>("/api/auth/profile", { method: "PATCH", body: payload }),
    onSuccess: (data) => {
      queryClient.setQueryData(["session"], data);
      toast.success("Profile updated.");
    },
  });

  const session = sessionQuery.data ?? null;

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      loading: sessionQuery.isLoading,
      isAuthenticated: Boolean(session?.authenticated && session.user),
      isDemo: Boolean(session?.user?.is_demo),
      isAdmin: Boolean(session?.admin),
      authOpen,
      openAuth: () => setAuthOpen(true),
      closeAuth: () => setAuthOpen(false),
      loginDemo,
      logout,
      walletLogin,
      updateProfile: async (payload) => {
        await profileMutation.mutateAsync(payload);
      },
      refresh: () => {
        sessionQuery.refetch();
      },
    }),
    [session, sessionQuery.isLoading, authOpen, loginDemo, logout, walletLogin, profileMutation],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
