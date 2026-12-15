import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { connection } from "./solana";
import type { LeagueDetail } from "./types";

export type SignAndSend = (transaction: any) => Promise<string>;

const DISCRIMINATORS: Record<string, number[]> = {
  pay_entry: [187, 10, 90, 67, 83, 172, 196, 207],
  claim_prize: [157, 233, 139, 121, 246, 62, 234, 235],
  refund_entry: [214, 5, 136, 23, 253, 7, 230, 81],
};

function u32(value: number) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return buffer;
}

function anchorString(value: string) {
  const raw = Buffer.from(value, "utf8");
  return Buffer.concat([u32(raw.length), raw]);
}

function instructionData(name: string, leagueId: string) {
  return Buffer.concat([Buffer.from(DISCRIMINATORS[name]), anchorString(leagueId)]);
}

function paymentAddress(escrow: PublicKey, wallet: PublicKey, programId: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("payment"), escrow.toBuffer(), wallet.toBuffer()],
    programId,
  )[0];
}

function escrowContext(league: LeagueDetail) {
  const escrow = league.escrow;
  if (!escrow) throw new Error("This league has no on-chain escrow configured.");
  return {
    programId: new PublicKey(escrow.program_id),
    escrow: new PublicKey(escrow.escrow_address),
    vault: new PublicKey(escrow.vault_address),
    mint: new PublicKey(escrow.usdc_mint),
    entryFee: BigInt(escrow.entry_fee_base_units),
  };
}

async function sendAndConfirm(transaction: Transaction, signAndSend: SignAndSend) {
  const latest = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = latest.blockhash;
  const signature = await signAndSend(transaction);
  const confirmation = await connection.confirmTransaction(
    { signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
    "confirmed",
  );
  if (confirmation.value.err) {
    throw new Error("The Devnet transaction failed on-chain. Nothing was recorded.");
  }
  return signature;
}

export async function payEntry(params: {
  league: LeagueDetail;
  wallet: string | PublicKey;
  signAndSend: SignAndSend;
}) {
  const { league, signAndSend } = params;
  const wallet = typeof params.wallet === "string" ? new PublicKey(params.wallet) : params.wallet;
  const { programId, escrow, vault, mint, entryFee } = escrowContext(league);
  const participantAta = getAssociatedTokenAddressSync(mint, wallet, false, TOKEN_PROGRAM_ID);
  const account = await connection.getAccountInfo(participantAta);
  if (!account) {
    throw new Error(
      "No Devnet USDC token account was found for this wallet. Add Devnet USDC to your wallet before joining.",
    );
  }
  const balance = await connection.getTokenAccountBalance(participantAta);
  if (BigInt(balance.value.amount) < entryFee) {
    const needed = (Number(entryFee) / 1_000_000).toFixed(2);
    throw new Error(`You need at least ${needed} Devnet USDC to pay the entry fee.`);
  }
  const payment = paymentAddress(escrow, wallet, programId);
  const instruction = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: escrow, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: true, isWritable: true },
      { pubkey: participantAta, isSigner: false, isWritable: true },
      { pubkey: payment, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: instructionData("pay_entry", league.id),
  });
  const transaction = new Transaction().add(instruction);
  transaction.feePayer = wallet;
  return sendAndConfirm(transaction, signAndSend);
}

export async function claimPrize(params: {
  league: LeagueDetail;
  wallet: string | PublicKey;
  signAndSend: SignAndSend;
}) {
  const { league, signAndSend } = params;
  const wallet = typeof params.wallet === "string" ? new PublicKey(params.wallet) : params.wallet;
  const { programId, escrow, vault, mint } = escrowContext(league);
  const winnerAta = getAssociatedTokenAddressSync(mint, wallet, false, TOKEN_PROGRAM_ID);
  const payment = paymentAddress(escrow, wallet, programId);
  const transaction = new Transaction();
  const account = await connection.getAccountInfo(winnerAta);
  if (!account) {
    transaction.add(createAssociatedTokenAccountIdempotentInstruction(wallet, winnerAta, wallet, mint));
  }
  transaction.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: escrow, isSigner: false, isWritable: true },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: wallet, isSigner: true, isWritable: true },
        { pubkey: winnerAta, isSigner: false, isWritable: true },
        { pubkey: payment, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: instructionData("claim_prize", league.id),
    }),
  );
  transaction.feePayer = wallet;
  return sendAndConfirm(transaction, signAndSend);
}

export async function refundEntry(params: {
  league: LeagueDetail;
  wallet: string | PublicKey;
  signAndSend: SignAndSend;
}) {
  const { league, signAndSend } = params;
  const wallet = typeof params.wallet === "string" ? new PublicKey(params.wallet) : params.wallet;
  const { programId, escrow, vault, mint } = escrowContext(league);
  const participantAta = getAssociatedTokenAddressSync(mint, wallet, false, TOKEN_PROGRAM_ID);
  const payment = paymentAddress(escrow, wallet, programId);
  const transaction = new Transaction();
  const account = await connection.getAccountInfo(participantAta);
  if (!account) {
    transaction.add(createAssociatedTokenAccountIdempotentInstruction(wallet, participantAta, wallet, mint));
  }
  transaction.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: escrow, isSigner: false, isWritable: true },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: wallet, isSigner: true, isWritable: true },
        { pubkey: participantAta, isSigner: false, isWritable: true },
        { pubkey: payment, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: instructionData("refund_entry", league.id),
    }),
  );
  transaction.feePayer = wallet;
  return sendAndConfirm(transaction, signAndSend);
}
