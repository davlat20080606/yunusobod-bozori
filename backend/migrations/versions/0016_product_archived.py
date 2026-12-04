"""A seller removes a product from the cabinet (Shuhrat, 2026-12-04). It is hidden, not erased: past orders,
nasiya entries and stock history still point at it.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-04 20:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0016'
down_revision = '0015'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.add_column(sa.Column('is_archived', sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade():
    with op.batch_alter_table('products', schema=None) as batch_op:
        batch_op.drop_column('is_archived')
