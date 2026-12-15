# coinleague_escrow

Anchor 0.31.1 escrow program for CoinLeague Devnet USDC leagues on Solana Devnet.

- Program ID: `G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF`
- Canonical Devnet USDC mint: `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
- Generated IDL and TypeScript types: [`idl/coinleague_escrow.json`](idl/coinleague_escrow.json), [`idl/coinleague_escrow.ts`](idl/coinleague_escrow.ts)

See [`../docs/ESCROW.md`](../docs/ESCROW.md) for the full account model, instruction list, integer payout rules, trust model and environment variables.

## Instructions

`initialize_league`, `close_entries`, `pay_entry`, `settle_league`, `claim_prize`, `cancel_league`, `refund_entry`.

## Local tests

```bash
npm install
anchor build --no-idl -- --features testing
anchor test --skip-build --provider.cluster localnet
```

The `testing` feature swaps the canonical mint for `tests/fixtures/test-usdc-mint.json`, a test-only mint keypair with no value on any network. Production builds must **not** enable `testing`.

Latest result on this build: **5 passing** on a local validator.

## Devnet deployment

Build with the canonical mint (no `testing` feature). On newer Solana platform-tools, build the deployable ELF with `--arch v1` for compatibility with Devnet validators/CLIs:

```bash
anchor build --no-idl -- --arch v1
cp <program-keypair-matching-program-id>.json target/deploy/coinleague_escrow-keypair.json
solana program deploy target/deploy/coinleague_escrow.so \
  --program-id target/deploy/coinleague_escrow-keypair.json \
  --keypair <funded-authority-keypair>.json \
  --url https://api.devnet.solana.com \
  --use-rpc --with-compute-unit-price 10000
```

The program keypair is a deployment secret; keep it outside version control. `anchor/target/` is git-ignored.
