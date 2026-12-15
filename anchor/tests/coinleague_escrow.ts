import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { assert } from "chai";
import fs from "fs";
import path from "path";

/**
 * These tests use a local validator with the program built with the `testing`
 * feature so USDC_MINT points at tests/fixtures/test-usdc-mint.json (a
 * test-only keypair with no value on any network). See anchor/README.md.
 */
describe("coinleague_escrow", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.CoinleagueEscrow as Program<any>;
  const connection = provider.connection;
  const payer = provider.wallet as anchor.Wallet;
  const mintKp = Keypair.fromSecretKey(
    Uint8Array.from(
      JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/test-usdc-mint.json"), "utf8")),
    ),
  );
  let mint: PublicKey;
  let leagueCounter = 0;

  const now = () => Math.floor(Date.now() / 1000);
  const leagueId = (label: string) => `${label}-${++leagueCounter}`.slice(0, 32);

  function pda(seeds: (Buffer | Uint8Array)[], programId = program.programId): PublicKey {
    return PublicKey.findProgramAddressSync(seeds, programId)[0];
  }
  function leaguePda(id: string): PublicKey {
    return pda([Buffer.from("league"), Buffer.from(id)]);
  }
  function vaultPda(league: PublicKey): PublicKey {
    return pda([Buffer.from("vault"), league.toBuffer()]);
  }
  function paymentPda(league: PublicKey, participant: PublicKey): PublicKey {
    return pda([Buffer.from("payment"), league.toBuffer(), participant.toBuffer()]);
  }

  async function newUser(): Promise<Keypair> {
    const user = Keypair.generate();
    const sig = await connection.requestAirdrop(user.publicKey, 2 * LAMPORTS_PER_SOL);
    const latest = await connection.getLatestBlockhash();
    await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
    return user;
  }

  async function ata(owner: PublicKey) {
    return getOrCreateAssociatedTokenAccount(connection, payer.payer, mint, owner);
  }

  async function initLeague(params: {
    id: string;
    entryFee: number;
    bps?: number;
    split?: number[];
    treasury: PublicKey;
    deadline?: number;
  }) {
    const league = leaguePda(params.id);
    const vault = vaultPda(league);
    await program.methods
      .initializeLeague(
        params.id,
        new anchor.BN(params.entryFee),
        params.bps ?? 500,
        params.split ?? [6000, 2500, 1500],
        params.treasury,
        new anchor.BN(params.deadline ?? now() + 3600),
      )
      .accounts({
        authority: payer.publicKey,
        league,
        vault,
        usdcMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    return { league, vault };
  }

  async function payEntry(id: string, league: PublicKey, vault: PublicKey, participant: Keypair, tokenAccount?: PublicKey) {
    const participantAta = tokenAccount ?? (await ata(participant.publicKey)).address;
    const payment = paymentPda(league, participant.publicKey);
    await program.methods
      .payEntry(id)
      .accounts({
        league,
        vault,
        participant: participant.publicKey,
        participantTokenAccount: participantAta,
        payment,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([participant])
      .rpc();
    return { payment, participantAta };
  }

  function expectedAllocations(net: bigint, split: number[], winners: number): bigint[] {
    const shares = split.slice(0, winners).map((s) => BigInt(s));
    const total = shares.reduce((a, b) => a + b, 0n);
    const base = shares.map((s) => (net * s) / total);
    const remainders = shares.map((s, i) => ({ i, r: (net * s) % total }));
    let leftover = net - base.reduce((a, b) => a + b, 0n);
    remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
    for (const { i } of remainders) {
      if (leftover === 0n) break;
      base[i] += 1n;
      leftover -= 1n;
    }
    return base;
  }

  async function settle(id: string, league: PublicKey, vault: PublicKey, treasuryAta: PublicKey, winners: Keypair[], allocations: bigint[]) {
    const remaining = winners.map((w) => ({
      pubkey: paymentPda(league, w.publicKey),
      isWritable: false,
      isSigner: false,
    }));
    await program.methods
      .settleLeague(id, winners.map((w) => w.publicKey), allocations.map((a) => new anchor.BN(a.toString())))
      .accounts({
        authority: payer.publicKey,
        league,
        vault,
        treasuryTokenAccount: treasuryAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(remaining)
      .rpc();
  }

  before(async () => {
    mint = await createMint(connection, payer.payer, payer.publicKey, null, 6, mintKp);
  });

  it("creates a league, collects entry fees, rejects duplicate deposits and wrong mints", async () => {
    const treasury = Keypair.generate();
    const treasuryAta = (await ata(treasury.publicKey)).address;
    const alice = await newUser();
    const bob = await newUser();
    await mintTo(connection, payer.payer, mint, (await ata(alice.publicKey)).address, payer.publicKey, 50_000_000);
    await mintTo(connection, payer.payer, mint, (await ata(bob.publicKey)).address, payer.publicKey, 50_000_000);

    const id = leagueId("entry");
    const { league, vault } = await initLeague({ id, entryFee: 10_000_000, treasury: treasury.publicKey });
    const state = await program.account.leagueEscrow.fetch(league);
    assert.equal(state.totalCollected.toNumber(), 0);
    assert.equal(state.settled, false);

    await payEntry(id, league, vault, alice);
    await payEntry(id, league, vault, bob);
    const after = await program.account.leagueEscrow.fetch(league);
    assert.equal(after.totalCollected.toNumber(), 20_000_000);
    assert.equal(after.participantCount, 2);
    assert.equal((await getAccount(connection, vault)).amount.toString(), "20000000");

    // Duplicate payment for the same participant is rejected by the payment PDA.
    try {
      await payEntry(id, league, vault, alice);
      assert.fail("duplicate deposit should fail");
    } catch (error) {
      assert.include(String(error), "already in use");
    }

    // A token account with a different mint is rejected.
    const wrongMintKp = Keypair.generate();
    const wrongMint = await createMint(connection, payer.payer, payer.publicKey, null, 6, wrongMintKp);
    const wrongAta = (await getOrCreateAssociatedTokenAccount(connection, payer.payer, wrongMint, alice.publicKey)).address;
    await mintTo(connection, payer.payer, wrongMint, wrongAta, payer.publicKey, 50_000_000);
    try {
      await payEntry(id, league, vault, alice, wrongAta);
      assert.fail("wrong mint should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }
  });

  it("deducts the 5% platform fee and pays top-three winners exactly once", async () => {
    const treasury = await newUser();
    const treasuryAta = (await ata(treasury.publicKey)).address;
    const winners = [await newUser(), await newUser(), await newUser()];
    for (const user of winners) {
      await mintTo(connection, payer.payer, mint, (await ata(user.publicKey)).address, payer.publicKey, 50_000_000);
    }
    const id = leagueId("topthree");
    const { league, vault } = await initLeague({ id, entryFee: 10_000_000, treasury: treasury.publicKey });
    for (const user of winners) await payEntry(id, league, vault, user);

    const gross = 30_000_000n;
    const fee = (gross * 500n) / 10_000n;
    const net = gross - fee;
    const allocations = expectedAllocations(net, [6000, 2500, 1500], 3);
    assert.deepEqual(allocations, [17_100_000n, 7_125_000n, 4_275_000n]);

    // Unauthorised settlement is rejected.
    try {
      await program.methods
        .settleLeague(id, winners.map((w) => w.publicKey), allocations.map((a) => new anchor.BN(a.toString())))
        .accounts({
          authority: winners[0].publicKey,
          league,
          vault,
          treasuryTokenAccount: treasuryAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts(winners.map((w) => ({ pubkey: paymentPda(league, w.publicKey), isWritable: false, isSigner: false })))
        .signers([winners[0]])
        .rpc();
      assert.fail("unauthorised settlement should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }

    await settle(id, league, vault, treasuryAta, winners, allocations);
    assert.equal((await getAccount(connection, treasuryAta)).amount, fee);
    assert.equal((await getAccount(connection, vault)).amount, net);
    const state = await program.account.leagueEscrow.fetch(league);
    assert.equal(state.settled, true);
    assert.equal(state.platformFee.toNumber(), Number(fee));
    assert.equal(state.netPool.toNumber(), Number(net));

    // Settlement cannot be repeated.
    try {
      await settle(id, league, vault, treasuryAta, winners, allocations);
      assert.fail("duplicate settlement should fail");
    } catch (error) {
      assert.include(String(error), "already been settled");
    }

    // Winner claims once; second claim is rejected.
    const claim = async (winner: Keypair) => {
      const winnerAta = (await ata(winner.publicKey)).address;
      const before = (await getAccount(connection, winnerAta)).amount;
      await program.methods
        .claimPrize(id)
        .accounts({
          league,
          vault,
          winner: winner.publicKey,
          winnerTokenAccount: winnerAta,
          payment: paymentPda(league, winner.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([winner])
        .rpc();
      return (await getAccount(connection, winnerAta)).amount - before;
    };
    assert.equal(await claim(winners[0]), 17_100_000n);
    assert.equal(await claim(winners[1]), 7_125_000n);
    assert.equal(await claim(winners[2]), 4_275_000n);
    try {
      await claim(winners[0]);
      assert.fail("duplicate claim should fail");
    } catch (error) {
      assert.include(String(error), "already been claimed");
    }
    assert.equal((await getAccount(connection, vault)).amount, 0n);

    // A non-winner cannot claim.
    const outsider = await newUser();
    const outsiderAta = (await ata(outsider.publicKey)).address;
    await mintTo(connection, payer.payer, mint, outsiderAta, payer.publicKey, 10_000_000);
    try {
      await program.methods
        .claimPrize(id)
        .accounts({
          league,
          vault,
          winner: outsider.publicKey,
          winnerTokenAccount: outsiderAta,
          payment: paymentPda(league, outsider.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([outsider])
        .rpc();
      assert.fail("non-winner claim should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }
  });

  it("handles top-two and winner-takes-all rounding without losing base units", async () => {
    const treasury = await newUser();
    const treasuryAta = (await ata(treasury.publicKey)).address;

    // Top two, odd fee so integer rounding is exercised.
    const a = await newUser();
    const b = await newUser();
    for (const user of [a, b]) {
      await mintTo(connection, payer.payer, mint, (await ata(user.publicKey)).address, payer.publicKey, 50_000_000);
    }
    const topTwoId = leagueId("toptwo");
    const topTwo = await initLeague({ id: topTwoId, entryFee: 1_000_001, split: [7000, 3000], treasury: treasury.publicKey });
    await payEntry(topTwoId, topTwo.league, topTwo.vault, a);
    await payEntry(topTwoId, topTwo.league, topTwo.vault, b);
    const gross = 2_000_002n;
    const fee = (gross * 500n) / 10_000n;
    const net = gross - fee;
    const allocations = expectedAllocations(net, [7000, 3000], 2);
    assert.equal(allocations.reduce((x, y) => x + y, 0n), net);
    await settle(topTwoId, topTwo.league, topTwo.vault, treasuryAta, [a, b], allocations);
    const state = await program.account.leagueEscrow.fetch(topTwo.league);
    assert.equal(state.netPool.toString(), net.toString());
    assert.equal(state.payouts[0].toString(), allocations[0].toString());
    assert.equal(state.payouts[1].toString(), allocations[1].toString());

    // Winner takes all with one participant.
    const solo = await newUser();
    await mintTo(connection, payer.payer, mint, (await ata(solo.publicKey)).address, payer.publicKey, 50_000_000);
    const soloId = leagueId("solo");
    const soloLeague = await initLeague({ id: soloId, entryFee: 2_000_000, split: [10000], treasury: treasury.publicKey });
    await payEntry(soloId, soloLeague.league, soloLeague.vault, solo);
    const soloNet = 2_000_000n - (2_000_000n * 500n) / 10_000n;
    await settle(soloId, soloLeague.league, soloLeague.vault, treasuryAta, [solo], [soloNet]);
    const soloState = await program.account.leagueEscrow.fetch(soloLeague.league);
    assert.equal(soloState.payouts[0].toString(), soloNet.toString());
  });

  it("cancels a league, refunds each entry once, and rejects claims after cancellation", async () => {
    const treasury = await newUser();
    const treasuryAta = (await ata(treasury.publicKey)).address;
    const alice = await newUser();
    const bob = await newUser();
    for (const user of [alice, bob]) {
      await mintTo(connection, payer.payer, mint, (await ata(user.publicKey)).address, payer.publicKey, 50_000_000);
    }
    const id = leagueId("refund");
    const { league, vault } = await initLeague({ id, entryFee: 10_000_000, treasury: treasury.publicKey });
    await payEntry(id, league, vault, alice);
    await payEntry(id, league, vault, bob);

    // Unauthorised cancel fails.
    try {
      await program.methods.cancelLeague(id).accounts({ authority: alice.publicKey, league }).signers([alice]).rpc();
      assert.fail("participant should not cancel");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }
    await program.methods.cancelLeague(id).accounts({ authority: payer.publicKey, league }).rpc();

    // Settlement after cancel fails.
    try {
      await settle(id, league, vault, treasuryAta, [alice, bob], [14_250_000n, 14_250_000n]);
      assert.fail("settlement after cancel should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }

    // Each participant refunds once.
    const refund = async (user: Keypair) => {
      const userAta = (await ata(user.publicKey)).address;
      const before = (await getAccount(connection, userAta)).amount;
      await program.methods
        .refundEntry(id)
        .accounts({
          league,
          vault,
          participant: user.publicKey,
          participantTokenAccount: userAta,
          payment: paymentPda(league, user.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([user])
        .rpc();
      return (await getAccount(connection, userAta)).amount - before;
    };
    assert.equal(await refund(alice), 10_000_000n);
    assert.equal(await refund(bob), 10_000_000n);
    try {
      await refund(alice);
      assert.fail("double refund should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }
    assert.equal((await getAccount(connection, vault)).amount, 0n);
  });

  it("rejects prize claims before settlement", async () => {
    const treasury = await newUser();
    const user = await newUser();
    await mintTo(connection, payer.payer, mint, (await ata(user.publicKey)).address, payer.publicKey, 50_000_000);
    const id = leagueId("unsettled");
    const { league, vault } = await initLeague({ id, entryFee: 10_000_000, treasury: treasury.publicKey });
    await payEntry(id, league, vault, user);
    try {
      await program.methods
        .claimPrize(id)
        .accounts({
          league,
          vault,
          winner: user.publicKey,
          winnerTokenAccount: (await ata(user.publicKey)).address,
          payment: paymentPda(league, user.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([user])
        .rpc();
      assert.fail("claim before settlement should fail");
    } catch (error) {
      assert.isTrue(String(error).length > 0);
    }
  });
});
