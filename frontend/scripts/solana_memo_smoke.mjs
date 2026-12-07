/**
 * Devnet smoke test for the receipt format CoinLeague verifies.
 * Run: node scripts/solana_memo_smoke.mjs
 */
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const payer = Keypair.generate();
const memo = `coinleague:smoke:${Date.now()}`;

console.log("wallet:", payer.publicKey.toBase58());
console.log("requesting devnet airdrop…");
const airdrop = await connection.requestAirdrop(payer.publicKey, 0.05 * LAMPORTS_PER_SOL);
const latest = await connection.getLatestBlockhash("confirmed");
await connection.confirmTransaction({ signature: airdrop, ...latest }, "confirmed");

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
console.log("memo:", memo);
console.log("signature:", signature);
console.log(`explorer: https://explorer.solana.com/tx/${signature}?cluster=devnet`);
