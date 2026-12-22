"""What a database error leaves in the log (app/logs.py), with the driver's
own errors: only PostgreSQL's quote the row."""

import logging
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, inspect
from sqlalchemy.exc import IntegrityError

from app import logs
from app.models import User

pytestmark = pytest.mark.integration

EMAIL, TYPED = "logged@example.com", "typed-by-a-user"
BACKEND = Path(__file__).resolve().parents[2]
# A unique index on rows that already hold the same text twice. It always
# fails, and the whole upgrade is one transaction: nothing of it stays
MIGRATION = """
from alembic import op

revision = "test_logs_pg"
down_revision = "{head}"


def upgrade() -> None:
    op.execute("CREATE TABLE test_logs_pg (name text)")
    # Joined by PostgreSQL, so that no line of code holds the text
    twice = "SELECT 'typed-by' || '-a-user' FROM generate_series(1, 2)"
    op.execute(f"INSERT INTO test_logs_pg {{twice}}")
    op.create_index("ix_test_logs_pg", "test_logs_pg", ["name"], unique=True)
"""


def test_a_logged_duplicate_names_its_constraint_not_the_e_mail(
    make_user: Callable[[str], User], caplog: pytest.LogCaptureFixture
) -> None:
    logs.keep_values_out_of_tracebacks()
    make_user(EMAIL)
    with pytest.raises(IntegrityError) as caught:
        make_user(EMAIL)

    logging.getLogger("uvicorn.error").error("Exception", exc_info=caught.value)

    assert (
        "SQLSTATE 23505, duplicate key value violates unique constraint "
        '"ix_users_email"'
    ) in caplog.text
    assert EMAIL not in caplog.text


def test_a_failed_migration_says_what_failed_but_not_on_which_text(
    pg_engine: Engine, tmp_path: Path
) -> None:
    ini = (BACKEND / "alembic.ini").read_text(encoding="utf-8")
    head = ScriptDirectory.from_config(
        Config(str(BACKEND / "alembic.ini"))
    ).get_current_head()
    versions = tmp_path / "versions"
    versions.mkdir()
    (versions / "test_logs_pg.py").write_text(MIGRATION.format(head=head))
    (tmp_path / "alembic.ini").write_text(
        ini.replace("%(here)s", str(BACKEND)).replace(
            "[alembic]",
            f"[alembic]\nversion_locations = {BACKEND}/migrations/versions:{versions}",
        ),
        encoding="utf-8",
    )
    env = {key: value for key, value in os.environ.items() if not key.startswith("DB_")}
    env["DATABASE_URL"] = pg_engine.url.render_as_string(hide_password=False)

    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", tmp_path / "alembic.ini"]
        + ["upgrade", "head"],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode == 1
    assert 'could not create unique index "ix_test_logs_pg"' in result.stderr
    assert "[SQL: CREATE UNIQUE INDEX ix_test_logs_pg" in result.stderr
    assert "test_logs_pg.py" in result.stderr
    assert TYPED not in result.stderr
    assert "DETAIL" not in result.stderr
    assert not inspect(pg_engine).has_table("test_logs_pg")
