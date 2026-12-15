"""add devnet escrow payment and claim fields

Revision ID: 9b7e4c2a1f30
Revises: 3f1c2b7a9d10
Create Date: 2026-12-15 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = '9b7e4c2a1f30'
down_revision = '3f1c2b7a9d10'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('leagues', schema=None) as batch_op:
        batch_op.add_column(sa.Column('escrow_address', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('vault_address', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('treasury_wallet', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('platform_fee_bps', sa.Integer(), server_default='500', nullable=False))
        batch_op.add_column(sa.Column('entry_fee_base_units', sa.BigInteger(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('gross_pool_base_units', sa.BigInteger(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('net_pool_base_units', sa.BigInteger(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('platform_fee_base_units', sa.BigInteger(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('escrow_init_signature', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('escrow_close_signature', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('escrow_settle_signature', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('escrow_cancel_signature', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('escrow_created_at', sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column('escrow_settled_at', sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column('escrow_cancelled_at', sa.DateTime(), nullable=True))
    with op.batch_alter_table('league_participants', schema=None) as batch_op:
        batch_op.add_column(sa.Column('payment_status', sa.String(length=16), server_default='not_required', nullable=False))
        batch_op.add_column(sa.Column('payment_amount_base_units', sa.BigInteger(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('refund_signature', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('refunded_at', sa.DateTime(), nullable=True))
    with op.batch_alter_table('prize_distributions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('amount_base_units', sa.BigInteger(), server_default='0', nullable=False))


def downgrade():
    with op.batch_alter_table('prize_distributions', schema=None) as batch_op:
        batch_op.drop_column('amount_base_units')
    with op.batch_alter_table('league_participants', schema=None) as batch_op:
        batch_op.drop_column('refunded_at')
        batch_op.drop_column('refund_signature')
        batch_op.drop_column('payment_amount_base_units')
        batch_op.drop_column('payment_status')
    with op.batch_alter_table('leagues', schema=None) as batch_op:
        batch_op.drop_column('escrow_cancelled_at')
        batch_op.drop_column('escrow_settled_at')
        batch_op.drop_column('escrow_created_at')
        batch_op.drop_column('escrow_cancel_signature')
        batch_op.drop_column('escrow_settle_signature')
        batch_op.drop_column('escrow_close_signature')
        batch_op.drop_column('escrow_init_signature')
        batch_op.drop_column('platform_fee_base_units')
        batch_op.drop_column('net_pool_base_units')
        batch_op.drop_column('gross_pool_base_units')
        batch_op.drop_column('entry_fee_base_units')
        batch_op.drop_column('platform_fee_bps')
        batch_op.drop_column('treasury_wallet')
        batch_op.drop_column('vault_address')
        batch_op.drop_column('escrow_address')
