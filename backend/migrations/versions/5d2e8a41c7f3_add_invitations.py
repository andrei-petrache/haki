"""add invitations

Expand-only: one new table, which the previous version of the app never
reads. One row per open invitation to sign up: who made it, the SHA-256 of
its code, when it ends. The signup that uses it deletes it, and rows go
with their user (ON DELETE CASCADE). A rollback pin keeps working.

Revision ID: 5d2e8a41c7f3
Revises: 5d3b9a7c14ef
Create Date: 2026-12-22 03:10:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5d2e8a41c7f3"
down_revision: str | Sequence[str] | None = "5d3b9a7c14ef"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "invitations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_hash", name="uq_invitations_code_hash"),
    )
    op.create_index("ix_invitations_user_id", "invitations", ["user_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_invitations_user_id", table_name="invitations")
    op.drop_table("invitations")
