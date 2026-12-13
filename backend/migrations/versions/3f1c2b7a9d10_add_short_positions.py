"""add collateralized short positions

Revision ID: 3f1c2b7a9d10
Revises: 1108d859d72d
Create Date: 2026-12-13 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '3f1c2b7a9d10'
down_revision = '1108d859d72d'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('portfolio_assets', schema=None) as batch_op:
        batch_op.add_column(sa.Column('side', sa.String(length=8), server_default='long', nullable=False))
        batch_op.add_column(sa.Column('collateral_usd', sa.Numeric(precision=18, scale=4), server_default='0', nullable=False))


def downgrade():
    with op.batch_alter_table('portfolio_assets', schema=None) as batch_op:
        batch_op.drop_column('collateral_usd')
        batch_op.drop_column('side')
