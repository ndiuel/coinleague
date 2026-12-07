import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";

export const SOLANA_NETWORK = "devnet";
export const SOLANA_RPC = import.meta.env.VITE_SOLANA_RPC || "https://api.devnet.solana.com";
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const connection = new Connection(SOLANA_RPC, "confirmed");

export function explorerTx(signature: string) {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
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

export const MEMO = {
  create: (leagueId: string) => `coinleague:create:${leagueId}`,
  join: (leagueId: string, userId: string) => `coinleague:join:${leagueId}:${userId}`,
  prize: (leagueId: string, rank: number) => `coinleague:prize:${leagueId}:${rank}`,
};
