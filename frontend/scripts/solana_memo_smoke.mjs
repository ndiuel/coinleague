/**
 * Devnet smoke test for the memo receipt format CoinLeague verifies.
 *
 * The public Devnet RPC faucet is closed, so this script expects a funded
 * Devnet wallet in SOLANA_SECRET_KEY (base58 secret key).
 *
 *   SOLANA_SECRET_KEY=... node scripts/solana_memo_smoke.mjs
 *
 * It sends a memo transaction and prints the signature to verify with the API.
 */
import bs58 from "bs58";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const secret = process.env.SOLANA_SECRET_KEY;
if (!secret) {
  console.error("Set SOLANA_SECRET_KEY to a funded Devnet wallet's base58 secret key.");
  console.error("Get test SOL from https://faucet.solana.com/ first.");
  process.exit(1);
}

const payer = Keypair.fromSecretKey(bs58.decode(secret));
const connection = new Connection(process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com", "confirmed");
const memo = `coinleague:smoke:${Date.now()}`;

console.log("wallet:", payer.publicKey.toBase58());
console.log("memo:", memo);

const tx = new Transaction().add(
  new TransactionInstruction({
    keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }],
    programId: MEMO_PROGRAM,
    data: Buffer.from(memo, "utf8"),
  }),
);
tx.feePayer = payer.publicKey;
tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
const signature = await sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
console.log("signature:", signature);
console.log(`explorer: https://explorer.solana.com/tx/${signature}?cluster=devnet`);
