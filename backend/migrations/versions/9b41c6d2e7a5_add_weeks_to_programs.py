"""add weeks to programs

Revision ID: 9b41c6d2e7a5
Revises: 5d0c7e91ab34
Create Date: 2026-12-23 20:40:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9b41c6d2e7a5"
down_revision: str | Sequence[str] | None = "5d0c7e91ab34"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Expand only: null for every program there is, as the previous version
    writes them."""
    op.add_column("programs", sa.Column("weeks", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "ck_programs_weeks", "programs", "weeks BETWEEN 1 AND 52"
    )


def downgrade() -> None:
    op.drop_constraint("ck_programs_weeks", "programs", type_="check")
    op.drop_column("programs", "weeks")
