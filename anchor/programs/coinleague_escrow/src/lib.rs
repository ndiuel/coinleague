use anchor_lang::prelude::*;
use anchor_lang::AccountDeserialize;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("G3RkbRH4dmZ2cDRij2vgWSLHTYNmdmLvkSqCUjBuHHF");

/// Canonical Solana Devnet USDC (Circle). The program refuses any other mint.
#[cfg(not(feature = "testing"))]
pub const USDC_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

/// Test-only mint used only when the program is built with `--features testing`
/// for a local validator. Never use this feature for deployment.
#[cfg(feature = "testing")]
pub const USDC_MINT: Pubkey = pubkey!("664W9pJVjpv5GHUNfhwtRauvNCxx4tvkyLo9WXMR9Ruu");

pub const LEAGUE_SEED: &[u8] = b"league";
pub const VAULT_SEED: &[u8] = b"vault";
pub const PAYMENT_SEED: &[u8] = b"payment";
pub const BPS_DENOMINATOR: u128 = 10_000;
pub const MAX_WINNERS: usize = 3;

#[program]
pub mod coinleague_escrow {
    use super::*;

    /// Create a league escrow and its PDA-owned USDC vault.
    /// The backend settlement authority signs so no arbitrary treasury/fee can
    /// be configured by an untrusted caller.
    pub fn initialize_league(
        ctx: Context<InitializeLeague>,
        league_id: String,
        entry_fee: u64,
        platform_fee_bps: u16,
        split_bps: Vec<u16>,
        treasury: Pubkey,
        entry_deadline: i64,
    ) -> Result<()> {
        require!(!league_id.is_empty() && league_id.as_bytes().len() <= 32, EscrowError::InvalidLeagueId);
        require!(entry_fee > 0, EscrowError::InvalidEntryFee);
        require!(platform_fee_bps <= 1_000, EscrowError::InvalidFee);
        require!(validate_split(&split_bps), EscrowError::InvalidSplit);
        require!(treasury != Pubkey::default(), EscrowError::InvalidTreasury);
        require!(entry_deadline > 0, EscrowError::InvalidDeadline);

        let now = Clock::get()?.unix_timestamp;
        let league = &mut ctx.accounts.league;
        league.league_id = league_id.clone();
        league.authority = ctx.accounts.authority.key();
        league.treasury = treasury;
        league.usdc_mint = USDC_MINT;
        league.bump = ctx.bumps.league;
        league.vault_bump = ctx.bumps.vault;
        league.entry_fee = entry_fee;
        league.platform_fee_bps = platform_fee_bps;
        league.split_bps = split_bps.clone();
        league.entry_deadline = entry_deadline;
        league.entries_closed = false;
        league.cancelled = false;
        league.settled = false;
        league.total_collected = 0;
        league.total_refunded = 0;
        league.platform_fee = 0;
        league.net_pool = 0;
        league.participant_count = 0;
        league.winners = Vec::new();
        league.payouts = Vec::new();
        league.claimed = Vec::new();
        league.created_at = now;
        league.settled_at = 0;
        league.cancelled_at = 0;

        emit!(LeagueInitialized {
            league: league.key(),
            authority: league.authority,
            treasury,
            entry_fee,
            platform_fee_bps,
            split_bps,
            entry_deadline,
        });
        Ok(())
    }

    /// Authority closes entries. Also enforced automatically by entry_deadline.
    pub fn close_entries(ctx: Context<LeagueAuthority>, league_id: String) -> Result<()> {
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(!league.settled && !league.cancelled, EscrowError::LeagueClosed);
        league.entries_closed = true;
        emit!(EntriesClosed { league: league.key() });
        Ok(())
    }

    /// A participant deposits the exact entry fee into the league vault.
    /// The ParticipantPayment PDA makes a second payment impossible.
    pub fn pay_entry(ctx: Context<PayEntry>, league_id: String) -> Result<()> {
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(!league.settled && !league.cancelled && !league.entries_closed, EscrowError::EntryClosed);
        let now = Clock::get()?.unix_timestamp;
        require!(now < league.entry_deadline, EscrowError::EntryClosed);

        let fee = league.entry_fee;
        if fee > 0 {
            let cpi_accounts = Transfer {
                from: ctx.accounts.participant_token_account.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.participant.to_account_info(),
            };
            token::transfer(
                CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts),
                fee,
            )?;
        }

        league.total_collected = league
            .total_collected
            .checked_add(fee)
            .ok_or(EscrowError::MathOverflow)?;
        league.participant_count = league
            .participant_count
            .checked_add(1)
            .ok_or(EscrowError::MathOverflow)?;

        let payment = &mut ctx.accounts.payment;
        payment.league = league.key();
        payment.participant = ctx.accounts.participant.key();
        payment.amount = fee;
        payment.refunded = false;
        payment.paid_at = now;
        payment.bump = ctx.bumps.payment;

        emit!(EntryPaid {
            league: league.key(),
            participant: ctx.accounts.participant.key(),
            amount: fee,
        });
        Ok(())
    }

    /// Authority settles the league with the ordered winners and allocations.
    /// The program recomputes the exact integer allocations from the net pool
    /// and the snapshotted split, rejects mismatches, pays the platform fee,
    /// and locks the remaining net pool for winner claims.
    pub fn settle_league(
        ctx: Context<SettleLeague>,
        league_id: String,
        winners: Vec<Pubkey>,
        allocations: Vec<u64>,
    ) -> Result<()> {
        let league_info = ctx.accounts.league.to_account_info();
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(!league.settled, EscrowError::AlreadySettled);
        require!(!league.cancelled, EscrowError::LeagueCancelled);
        require!(!winners.is_empty(), EscrowError::NoWinners);
        require!(winners.len() == allocations.len(), EscrowError::InvalidAllocation);
        require!(winners.len() <= MAX_WINNERS && winners.len() <= league.split_bps.len(), EscrowError::InvalidAllocation);
        require!(ctx.remaining_accounts.len() == winners.len(), EscrowError::InvalidPaymentAccount);

        // No duplicate winner wallets.
        for i in 0..winners.len() {
            for j in (i + 1)..winners.len() {
                require!(winners[i] != winners[j], EscrowError::DuplicateWinner);
            }
        }

        // Every winner must be a confirmed, non-refunded paid participant.
        for (index, winner) in winners.iter().enumerate() {
            let payment_info = &ctx.remaining_accounts[index];
            require!(payment_info.owner == &crate::ID, EscrowError::InvalidPaymentAccount);
            let (expected, _) = Pubkey::find_program_address(
                &[PAYMENT_SEED, league.key().as_ref(), winner.as_ref()],
                &crate::ID,
            );
            require!(payment_info.key() == expected, EscrowError::InvalidPaymentAccount);
            let data = payment_info.try_borrow_data()?;
            let payment = ParticipantPayment::try_deserialize(&mut &data[..])?;
            require!(
                payment.league == league.key()
                    && payment.participant == *winner
                    && payment.amount > 0
                    && !payment.refunded,
                EscrowError::InvalidPaymentAccount
            );
        }

        let gross = league.total_collected;
        require!(ctx.accounts.vault.amount == gross, EscrowError::VaultMismatch);
        let platform_fee = ((gross as u128) * (league.platform_fee_bps as u128) / BPS_DENOMINATOR) as u64;
        let net_pool = gross.checked_sub(platform_fee).ok_or(EscrowError::MathOverflow)?;
        let expected = expected_allocations(net_pool, &league.split_bps, winners.len())?;
        require!(expected == allocations, EscrowError::InvalidAllocation);

        let bump = league.bump;
        let vault_bump = league.vault_bump;
        let treasury = league.treasury;
        let league_key = league.key();
        let seeds: &[&[u8]] = &[LEAGUE_SEED, league_id.as_bytes(), &[bump]];

        if platform_fee > 0 {
            require!(
                ctx.accounts.treasury_token_account.owner == treasury,
                EscrowError::InvalidTreasury
            );
            let cpi_accounts = Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.treasury_token_account.to_account_info(),
                authority: league_info.clone(),
            };
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    cpi_accounts,
                    &[seeds],
                ),
                platform_fee,
            )?;
        }

        // Reload the vault after the fee CPI so the check uses the live token balance.
        ctx.accounts.vault.reload()?;
        let league = &mut ctx.accounts.league;
        require!(ctx.accounts.vault.amount == net_pool, EscrowError::VaultMismatch);
        league.platform_fee = platform_fee;
        league.net_pool = net_pool;
        league.winners = winners.clone();
        league.payouts = expected.clone();
        league.claimed = vec![false; winners.len()];
        league.settled = true;
        league.entries_closed = true;
        league.settled_at = Clock::get()?.unix_timestamp;
        let _ = vault_bump;

        emit!(LeagueSettled {
            league: league_key,
            gross_pool: gross,
            platform_fee,
            net_pool,
            winners,
            allocations: expected,
        });
        Ok(())
    }

    /// A winner claims their allocation from the vault. One claim per winner.
    pub fn claim_prize(ctx: Context<ClaimPrize>, league_id: String) -> Result<()> {
        let league_info = ctx.accounts.league.to_account_info();
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(league.settled, EscrowError::NotSettled);
        require!(!league.cancelled, EscrowError::LeagueCancelled);

        let winner = ctx.accounts.winner.key();
        let index = league
            .winners
            .iter()
            .position(|candidate| *candidate == winner)
            .ok_or(EscrowError::NotAWinner)?;
        require!(!league.claimed[index], EscrowError::AlreadyClaimed);
        let prize = league.payouts[index];
        require!(prize > 0, EscrowError::ZeroPrize);
        require!(ctx.accounts.vault.amount >= prize, EscrowError::InsufficientVault);

        let (expected_payment, _) = Pubkey::find_program_address(
            &[PAYMENT_SEED, league.key().as_ref(), winner.as_ref()],
            &crate::ID,
        );
        require!(ctx.accounts.payment.key() == expected_payment, EscrowError::InvalidPaymentAccount);
        let payment = &ctx.accounts.payment;
        require!(
            payment.league == league.key()
                && payment.participant == winner
                && payment.amount > 0
                && !payment.refunded,
            EscrowError::InvalidPaymentAccount
        );

        // Effects before interaction.
        league.claimed[index] = true;
        let bump = league.bump;
        let seeds: &[&[u8]] = &[LEAGUE_SEED, league_id.as_bytes(), &[bump]];
        let cpi_accounts = Transfer {
            from: ctx.accounts.vault.to_account_info(),
            to: ctx.accounts.winner_token_account.to_account_info(),
            authority: league_info,
        };
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                &[seeds],
            ),
            prize,
        )?;

        emit!(PrizeClaimed { league: league.key(), winner, amount: prize });
        Ok(())
    }

    /// Authority cancels a league that has not been settled. Refunds become pull-based.
    pub fn cancel_league(ctx: Context<LeagueAuthority>, league_id: String) -> Result<()> {
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(!league.settled, EscrowError::AlreadySettled);
        require!(!league.cancelled, EscrowError::AlreadyCancelled);
        league.cancelled = true;
        league.entries_closed = true;
        league.cancelled_at = Clock::get()?.unix_timestamp;
        emit!(LeagueCancelled { league: league.key() });
        Ok(())
    }

    /// A paid participant recovers their exact entry fee after cancellation.
    pub fn refund_entry(ctx: Context<RefundEntry>, league_id: String) -> Result<()> {
        let league_info = ctx.accounts.league.to_account_info();
        let league = &mut ctx.accounts.league;
        require!(league.league_id == league_id, EscrowError::LeagueMismatch);
        require!(league.cancelled, EscrowError::NotCancelled);
        require!(!league.settled, EscrowError::AlreadySettled);

        let participant = ctx.accounts.participant.key();
        let (expected_payment, _) = Pubkey::find_program_address(
            &[PAYMENT_SEED, league.key().as_ref(), participant.as_ref()],
            &crate::ID,
        );
        require!(ctx.accounts.payment.key() == expected_payment, EscrowError::InvalidPaymentAccount);
        let payment = &mut ctx.accounts.payment;
        require!(
            payment.league == league.key()
                && payment.participant == participant
                && payment.amount > 0
                && !payment.refunded,
            EscrowError::InvalidPaymentAccount
        );
        let amount = payment.amount;
        require!(ctx.accounts.vault.amount >= amount, EscrowError::InsufficientVault);

        // Effects before interaction.
        payment.refunded = true;
        league.total_refunded = league
            .total_refunded
            .checked_add(amount)
            .ok_or(EscrowError::MathOverflow)?;
        let bump = league.bump;
        let seeds: &[&[u8]] = &[LEAGUE_SEED, league_id.as_bytes(), &[bump]];
        let cpi_accounts = Transfer {
            from: ctx.accounts.vault.to_account_info(),
            to: ctx.accounts.participant_token_account.to_account_info(),
            authority: league_info,
        };
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                &[seeds],
            ),
            amount,
        )?;

        emit!(EntryRefunded { league: league.key(), participant, amount });
        Ok(())
    }
}

fn validate_split(split_bps: &[u16]) -> bool {
    split_bps == [10_000]
        || split_bps == [7_000, 3_000]
        || split_bps == [6_000, 2_500, 1_500]
}

/// Deterministic integer allocation using largest remainders.
/// Sum is always exactly net_pool; no token units are created or lost.
fn expected_allocations(net_pool: u64, split_bps: &[u16], winner_count: usize) -> Result<Vec<u64>> {
    require!(winner_count > 0 && winner_count <= split_bps.len() && winner_count <= MAX_WINNERS, EscrowError::InvalidAllocation);
    let shares = &split_bps[..winner_count];
    let total_shares: u128 = shares.iter().map(|share| *share as u128).sum();
    require!(total_shares > 0, EscrowError::InvalidSplit);
    let net = net_pool as u128;
    let mut base: Vec<u128> = Vec::with_capacity(winner_count);
    let mut remainders: Vec<(usize, u128)> = Vec::with_capacity(winner_count);
    let mut allocated: u128 = 0;
    for (index, share) in shares.iter().enumerate() {
        let numerator = net.checked_mul(*share as u128).ok_or(EscrowError::MathOverflow)?;
        let quotient = numerator / total_shares;
        let remainder = numerator % total_shares;
        base.push(quotient);
        remainders.push((index, remainder));
        allocated = allocated.checked_add(quotient).ok_or(EscrowError::MathOverflow)?;
    }
    let mut leftover = net.checked_sub(allocated).ok_or(EscrowError::MathOverflow)?;
    remainders.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    for (index, _) in remainders {
        if leftover == 0 {
            break;
        }
        base[index] += 1;
        leftover -= 1;
    }
    require!(leftover == 0, EscrowError::InvalidAllocation);
    let sum: u128 = base.iter().sum();
    require!(sum == net, EscrowError::InvalidAllocation);
    Ok(base.into_iter().map(|value| value as u64).collect())
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct InitializeLeague<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + LeagueEscrow::INIT_SPACE,
        seeds = [LEAGUE_SEED, league_id.as_bytes()],
        bump,
    )]
    pub league: Account<'info, LeagueEscrow>,
    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED, league.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = league,
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = USDC_MINT @ EscrowError::InvalidMint)]
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct LeagueAuthority<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [LEAGUE_SEED, league_id.as_bytes()],
        bump = league.bump,
        has_one = authority @ EscrowError::Unauthorized,
    )]
    pub league: Account<'info, LeagueEscrow>,
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct PayEntry<'info> {
    #[account(mut, seeds = [LEAGUE_SEED, league_id.as_bytes()], bump = league.bump)]
    pub league: Account<'info, LeagueEscrow>,
    #[account(
        mut,
        seeds = [VAULT_SEED, league.key().as_ref()],
        bump = league.vault_bump,
        token::mint = USDC_MINT,
        token::authority = league,
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub participant: Signer<'info>,
    #[account(mut, token::mint = USDC_MINT, token::authority = participant)]
    pub participant_token_account: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = participant,
        space = 8 + ParticipantPayment::INIT_SPACE,
        seeds = [PAYMENT_SEED, league.key().as_ref(), participant.key().as_ref()],
        bump,
    )]
    pub payment: Account<'info, ParticipantPayment>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct SettleLeague<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [LEAGUE_SEED, league_id.as_bytes()],
        bump = league.bump,
        has_one = authority @ EscrowError::Unauthorized,
    )]
    pub league: Account<'info, LeagueEscrow>,
    #[account(
        mut,
        seeds = [VAULT_SEED, league.key().as_ref()],
        bump = league.vault_bump,
        token::mint = USDC_MINT,
        token::authority = league,
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = USDC_MINT,
        constraint = treasury_token_account.owner == league.treasury @ EscrowError::InvalidTreasury,
    )]
    pub treasury_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct ClaimPrize<'info> {
    #[account(mut, seeds = [LEAGUE_SEED, league_id.as_bytes()], bump = league.bump)]
    pub league: Account<'info, LeagueEscrow>,
    #[account(
        mut,
        seeds = [VAULT_SEED, league.key().as_ref()],
        bump = league.vault_bump,
        token::mint = USDC_MINT,
        token::authority = league,
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub winner: Signer<'info>,
    #[account(mut, token::mint = USDC_MINT, token::authority = winner)]
    pub winner_token_account: Account<'info, TokenAccount>,
    pub payment: Account<'info, ParticipantPayment>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(league_id: String)]
pub struct RefundEntry<'info> {
    #[account(mut, seeds = [LEAGUE_SEED, league_id.as_bytes()], bump = league.bump)]
    pub league: Account<'info, LeagueEscrow>,
    #[account(
        mut,
        seeds = [VAULT_SEED, league.key().as_ref()],
        bump = league.vault_bump,
        token::mint = USDC_MINT,
        token::authority = league,
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub participant: Signer<'info>,
    #[account(mut, token::mint = USDC_MINT, token::authority = participant)]
    pub participant_token_account: Account<'info, TokenAccount>,
    #[account(mut)]
    pub payment: Account<'info, ParticipantPayment>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct LeagueEscrow {
    #[max_len(32)]
    pub league_id: String,
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub usdc_mint: Pubkey,
    pub bump: u8,
    pub vault_bump: u8,
    pub entry_fee: u64,
    pub platform_fee_bps: u16,
    #[max_len(3)]
    pub split_bps: Vec<u16>,
    pub entry_deadline: i64,
    pub entries_closed: bool,
    pub cancelled: bool,
    pub settled: bool,
    pub total_collected: u64,
    pub total_refunded: u64,
    pub platform_fee: u64,
    pub net_pool: u64,
    pub participant_count: u32,
    #[max_len(3)]
    pub winners: Vec<Pubkey>,
    #[max_len(3)]
    pub payouts: Vec<u64>,
    #[max_len(3)]
    pub claimed: Vec<bool>,
    pub created_at: i64,
    pub settled_at: i64,
    pub cancelled_at: i64,
}

#[account]
#[derive(InitSpace)]
pub struct ParticipantPayment {
    pub league: Pubkey,
    pub participant: Pubkey,
    pub amount: u64,
    pub refunded: bool,
    pub paid_at: i64,
    pub bump: u8,
}

#[event]
pub struct LeagueInitialized {
    pub league: Pubkey,
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub entry_fee: u64,
    pub platform_fee_bps: u16,
    pub split_bps: Vec<u16>,
    pub entry_deadline: i64,
}

#[event]
pub struct EntriesClosed {
    pub league: Pubkey,
}

#[event]
pub struct EntryPaid {
    pub league: Pubkey,
    pub participant: Pubkey,
    pub amount: u64,
}

#[event]
pub struct LeagueSettled {
    pub league: Pubkey,
    pub gross_pool: u64,
    pub platform_fee: u64,
    pub net_pool: u64,
    pub winners: Vec<Pubkey>,
    pub allocations: Vec<u64>,
}

#[event]
pub struct PrizeClaimed {
    pub league: Pubkey,
    pub winner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct LeagueCancelled {
    pub league: Pubkey,
}

#[event]
pub struct EntryRefunded {
    pub league: Pubkey,
    pub participant: Pubkey,
    pub amount: u64,
}

#[error_code]
pub enum EscrowError {
    #[msg("Invalid league id.")]
    InvalidLeagueId,
    #[msg("Entry fee must be greater than zero.")]
    InvalidEntryFee,
    #[msg("Platform fee is out of range.")]
    InvalidFee,
    #[msg("Unsupported prize split.")]
    InvalidSplit,
    #[msg("Invalid treasury wallet.")]
    InvalidTreasury,
    #[msg("Invalid entry deadline.")]
    InvalidDeadline,
    #[msg("The league does not match this escrow.")]
    LeagueMismatch,
    #[msg("This league is closed.")]
    LeagueClosed,
    #[msg("Entries are closed.")]
    EntryClosed,
    #[msg("The league has already been settled.")]
    AlreadySettled,
    #[msg("The league has been cancelled.")]
    LeagueCancelled,
    #[msg("The league has not been settled.")]
    NotSettled,
    #[msg("The league has not been cancelled.")]
    NotCancelled,
    #[msg("The league is already cancelled.")]
    AlreadyCancelled,
    #[msg("Only the settlement authority can perform this action.")]
    Unauthorized,
    #[msg("Invalid winner or allocation list.")]
    InvalidAllocation,
    #[msg("No winners supplied.")]
    NoWinners,
    #[msg("Duplicate winner.")]
    DuplicateWinner,
    #[msg("Winner is not a valid paid participant.")]
    InvalidPaymentAccount,
    #[msg("Vault balance does not match the recorded pool.")]
    VaultMismatch,
    #[msg("Caller is not a winner in this league.")]
    NotAWinner,
    #[msg("Prize has already been claimed.")]
    AlreadyClaimed,
    #[msg("Prize amount is zero.")]
    ZeroPrize,
    #[msg("Insufficient vault balance.")]
    InsufficientVault,
    #[msg("Token mint is not the canonical USDC mint.")]
    InvalidMint,
    #[msg("Integer overflow.")]
    MathOverflow,
}
