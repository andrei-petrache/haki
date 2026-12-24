"""add warm-up sets and a rest per exercise

Revision ID: c4e07a2b91d3
Revises: 9b41c6d2e7a5
Create Date: 2026-12-24 16:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4e07a2b91d3"
down_revision: str | Sequence[str] | None = "9b41c6d2e7a5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Expand only: the previous version leaves both columns out, so its sets
    are no warm-ups and its exercises have no rest of their own."""
    op.add_column(
        "workout_sets",
        sa.Column("warmup", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column("exercises", sa.Column("rest_seconds", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "ck_exercises_positive_rest", "exercises", "rest_seconds > 0"
    )


def downgrade() -> None:
    op.drop_constraint("ck_exercises_positive_rest", "exercises", type_="check")
    op.drop_column("exercises", "rest_seconds")
    op.drop_column("workout_sets", "warmup")
