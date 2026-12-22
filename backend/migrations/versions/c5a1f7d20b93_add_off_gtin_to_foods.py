"""add off_gtin to foods

Expand-only: one nullable column without a default, so a food saved from a
barcode lookup keeps the credit the ODbL asks for (app/foods.py). The
previous version of the app neither reads nor writes it, so a rollback pin
keeps working. No foreign key: off_products is a cache.

Revision ID: c5a1f7d20b93
Revises: 49efcc863c08
Create Date: 2026-12-22 02:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c5a1f7d20b93"
down_revision: str | Sequence[str] | None = "49efcc863c08"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("foods", sa.Column("off_gtin", sa.String(length=14), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("foods", "off_gtin")
