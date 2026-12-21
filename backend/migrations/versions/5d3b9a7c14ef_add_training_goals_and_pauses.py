"""add training goals and pauses

Expand-only: two new tables, which the previous version of the app never
reads. training_goals holds the weekly goal as history (from which week, how
many workouts, null for none), training_pauses the days on which the streak
is frozen (app/training.py). Both go with their user (ON DELETE CASCADE),
also when the previous version deletes the account. A rollback pin keeps
working.

Revision ID: 5d3b9a7c14ef
Revises: 7c1d5e0b92af
Create Date: 2026-12-22 02:05:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5d3b9a7c14ef"
down_revision: str | Sequence[str] | None = "7c1d5e0b92af"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "training_goals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("from_week", sa.Date(), nullable=False),
        sa.Column("weekly_goal", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "weekly_goal BETWEEN 1 AND 7", name="ck_training_goals_weekly_goal"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "from_week", name="uq_training_goals_user_id_from_week"
        ),
    )
    op.create_table(
        "training_pauses",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("ends_on >= starts_on", name="ck_training_pauses_ends_on"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "starts_on", name="uq_training_pauses_user_id_starts_on"
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("training_pauses")
    op.drop_table("training_goals")
