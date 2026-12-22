"""add from_export to off_products

Expand-only: one NOT NULL column with a constant default, which PostgreSQL
adds without rewriting the table; it marks the rows that came from Open Food
Facts' data export (app/off_import.py). The previous version of the app never
names the column, so its lookups get the default. A rollback pin keeps
working.

Revision ID: 5d0c7e91ab34
Revises: 7c1e94b2d6f0
Create Date: 2026-12-22 02:20:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5d0c7e91ab34"
down_revision: str | Sequence[str] | None = "7c1e94b2d6f0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "off_products",
        sa.Column(
            "from_export", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("off_products", "from_export")
