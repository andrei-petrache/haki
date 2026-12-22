"""add portions to catalog_foods and meal_entries

Expand-only: catalog_foods.portions is NOT NULL with the server default '[]',
which PostgreSQL 11+ stores once, without rewriting the table, and which also
fills the inserts of the previous version's import. meal_entries.portion is
nullable: null means the entry was logged in grams, as all of them were. A
rollback pin keeps working.

Revision ID: c41f7d2a9b63
Revises: 5b0d3a7c9e14
Create Date: 2026-12-22 02:10:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c41f7d2a9b63"
down_revision: str | Sequence[str] | None = "5b0d3a7c9e14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    json = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    op.add_column(
        "catalog_foods",
        sa.Column("portions", json, server_default="[]", nullable=False),
    )
    op.add_column("meal_entries", sa.Column("portion", json, nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("meal_entries", "portion")
    op.drop_column("catalog_foods", "portions")
