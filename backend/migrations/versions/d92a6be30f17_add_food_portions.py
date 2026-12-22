"""add food_portions

Expand-only: a new, empty table, which the previous version ignores; its
rows go with their food (ON DELETE CASCADE), so deleting a food or an
account works from the previous version too. A rollback pin keeps working.

Revision ID: d92a6be30f17
Revises: c41f7d2a9b63
Create Date: 2026-12-22 02:20:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d92a6be30f17"
down_revision: str | Sequence[str] | None = "c41f7d2a9b63"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "food_portions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("food_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("grams", sa.Float(), nullable=False),
        sa.CheckConstraint("grams > 0", name="ck_food_portions_grams_positive"),
        sa.ForeignKeyConstraint(["food_id"], ["foods.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("food_id", "name", name="uq_food_portions_food_id_name"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("food_portions")
