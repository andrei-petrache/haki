"""add food_group to catalog_foods

Expand-only: one nullable column without a default. The next catalog import
fills it; the previous version's import neither reads nor writes it.

Revision ID: 7c1e94b2d6f0
Revises: 2f8b6d41c9a7
Create Date: 2026-12-23 02:30:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "7c1e94b2d6f0"
down_revision: str | Sequence[str] | None = "2f8b6d41c9a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "catalog_foods", sa.Column("food_group", sa.String(length=20), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("catalog_foods", "food_group")
