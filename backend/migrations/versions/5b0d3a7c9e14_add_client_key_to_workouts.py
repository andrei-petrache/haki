"""add client_key and client_digest to workouts

Expand-only, as aea3fdffc977 did for entries: two nullable columns without
a default, and a unique index on (user_id, client_key) over the rows that
have a key only. Every existing workout keeps null, which the index leaves
out; the previous version neither reads nor writes the columns and still
inserts workouts, so a rollback pin keeps working. Building the index reads
the table once under a lock that blocks writes, as long as that read (a
small table, and under the 10 s lock_timeout in env.py).

Revision ID: 5b0d3a7c9e14
Revises: 5d2e8a41c7f3
Create Date: 2026-12-22 02:50:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5b0d3a7c9e14"
down_revision: str | Sequence[str] | None = "5d2e8a41c7f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("workouts", sa.Column("client_key", sa.Uuid(), nullable=True))
    op.add_column(
        "workouts", sa.Column("client_digest", sa.String(length=64), nullable=True)
    )
    op.create_index(
        "uq_workouts_user_id_client_key",
        "workouts",
        ["user_id", "client_key"],
        unique=True,
        postgresql_where=sa.text("client_key IS NOT NULL"),
        sqlite_where=sa.text("client_key IS NOT NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("uq_workouts_user_id_client_key", table_name="workouts")
    op.drop_column("workouts", "client_digest")
    op.drop_column("workouts", "client_key")
