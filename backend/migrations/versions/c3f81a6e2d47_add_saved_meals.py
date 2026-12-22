"""add saved meals

Expand-only: four new tables, nothing changed in the existing ones. The
previous version of the app neither reads nor writes them, so a rollback
pin keeps working. Two things it does still meet their foreign keys:
deleting an account cascades to them, and deleting a food that a saved
meal uses fails at the commit, which it already answers with a 409.

Revision ID: c3f81a6e2d47
Revises: d92a6be30f17
Create Date: 2026-12-22 03:20:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c3f81a6e2d47"
down_revision: str | Sequence[str] | None = "d92a6be30f17"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "saved_meals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_saved_meals_user_id_lower_name",
        "saved_meals",
        ["user_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_table(
        "saved_meal_foods",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("saved_meal_id", sa.Integer(), nullable=False),
        sa.Column("food_id", sa.Integer(), nullable=False),
        sa.Column("grams", sa.Double(), nullable=False),
        sa.Column(
            "portion",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=True,
        ),
        sa.CheckConstraint("grams > 0", name="ck_saved_meal_foods_positive_grams"),
        sa.ForeignKeyConstraint(
            ["food_id"], ["foods.id"], initially="DEFERRED", deferrable=True
        ),
        sa.ForeignKeyConstraint(
            ["saved_meal_id"], ["saved_meals.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_saved_meal_foods_food_id"), "saved_meal_foods", ["food_id"]
    )
    op.create_index(
        op.f("ix_saved_meal_foods_saved_meal_id"), "saved_meal_foods", ["saved_meal_id"]
    )
    op.create_table(
        "saved_meal_quick_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("saved_meal_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("calories", sa.Double(), nullable=False),
        sa.Column("protein", sa.Double(), nullable=False),
        sa.Column("carbs", sa.Double(), nullable=False),
        sa.Column("fat", sa.Double(), nullable=False),
        sa.CheckConstraint(
            "calories >= 0 AND protein >= 0 AND carbs >= 0 AND fat >= 0",
            name="ck_saved_meal_quick_items_non_negative_nutrients",
        ),
        sa.ForeignKeyConstraint(
            ["saved_meal_id"], ["saved_meals.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_saved_meal_quick_items_saved_meal_id"),
        "saved_meal_quick_items",
        ["saved_meal_id"],
    )
    op.create_table(
        "saved_meal_logs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("client_key", sa.Uuid(), nullable=False),
        sa.Column("saved_meal_id", sa.Integer(), nullable=False),
        sa.Column("eaten_on", sa.Date(), nullable=False),
        sa.Column("meal_type", sa.String(length=20), nullable=False),
        sa.Column("entry_ids", postgresql.JSONB(), nullable=False),
        sa.Column("quick_entry_ids", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "client_key", name="uq_saved_meal_logs_user_id_client_key"
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("saved_meal_logs")
    op.drop_table("saved_meal_quick_items")
    op.drop_table("saved_meal_foods")
    op.drop_table("saved_meals")
