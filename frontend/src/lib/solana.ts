import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";

export const SOLANA_NETWORK = "devnet";
export const SOLANA_RPC = import.meta.env.VITE_SOLANA_RPC || "https://api.devnet.solana.com";
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const connection = new Connection(SOLANA_RPC, "confirmed");

export function explorerTx(signature: string) {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

/**
 * Phantom (and other Solana wallets) only render a readable signature request
 * when a UTF-8 message is explicitly marked as UTF-8. The wallet-adapter's
 * signMessage helper omits that display hint in some versions, which makes
 * Phantom reject the request as "invalid formatting". Use the injected
 * provider directly when present, then fall back to the adapter.
 */
export async function signLoginMessage(
  wallet: { signMessage?: (message: Uint8Array) => Promise<Uint8Array> },
  message: string,
): Promise<Uint8Array> {
  const injected = (window as any).phantom?.solana
    || ((window as any).solana?.isPhantom ? (window as any).solana : null);
  if (injected?.signMessage) {
    const result = await injected.signMessage(new TextEncoder().encode(message), "utf8");
    return result?.signature ?? result;
  }
  if (!wallet.signMessage) {
    throw new Error("This wallet does not support message signing.");
  }
  return wallet.signMessage(new TextEncoder().encode(message));
}

export function explorerAddress(address: string) {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

export function buildMemoTransaction(publicKey: PublicKey, memo: string) {
  return new Transaction().add(
    new TransactionInstruction({
      keys: [{ pubkey: publicKey, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(memo, "utf8"),
    }),
  );
}

export async function sendMemoTransaction(
  publicKey: PublicKey,
  memo: string,
  sendTransaction: (tx: Transaction, connection: Connection, opts?: any) => Promise<string>,
) {
  const tx = buildMemoTransaction(publicKey, memo);
  tx.feePayer = publicKey;
  const latest = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = latest.blockhash;
  const signature = await sendTransaction(tx, connection, { skipPreflight: false });
  const confirmation = await connection.confirmTransaction(
    { signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
    "confirmed",
  );
  if (confirmation.value.err) {
    throw new Error("The Devnet transaction failed on-chain. Nothing was recorded.");
  }
  return signature;
}

export const MEMO = {
  create: (leagueId: string) => `coinleague:create:${leagueId}`,
  join: (leagueId: string, userId: string) => `coinleague:join:${leagueId}:${userId}`,
  prize: (leagueId: string, rank: number) => `coinleague:prize:${leagueId}:${rank}`,
};
