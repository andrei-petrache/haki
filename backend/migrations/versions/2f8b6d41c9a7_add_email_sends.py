"""add email sends

Expand-only: one new table, which the previous version of the app neither
reads nor writes.

Revision ID: 2f8b6d41c9a7
Revises: c3f81a6e2d47
Create Date: 2026-12-22 04:10:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "2f8b6d41c9a7"
down_revision: str | Sequence[str] | None = "c3f81a6e2d47"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "email_sends",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("address_hash", sa.String(length=64), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_email_sends_address_hash", "email_sends", ["address_hash"], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_email_sends_address_hash", table_name="email_sends")
    op.drop_table("email_sends")
