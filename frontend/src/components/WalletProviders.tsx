import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SOLANA_RPC } from "../lib/solana";

// The wallet-adapter packages ship React 19 JSX typings while this app targets
// React 18. Runtime behaviour is identical; cast the providers to JSX-safe types.
const Connection = ConnectionProvider as any;
const Wallet = WalletProvider as any;

export function WalletProviders({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);
  return (
    <Connection endpoint={SOLANA_RPC}>
      <Wallet wallets={wallets} autoConnect localStorageKey="coinleague-wallet">
        {children}
      </Wallet>
    </Connection>
  );
}
