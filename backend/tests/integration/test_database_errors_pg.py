"""What an unhandled database error writes to the log (app/db.py)."""

import traceback

import pytest
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.exc import IntegrityError

from app.db import hide_row_values

pytestmark = pytest.mark.integration

EMAIL = "logged@example.com"
INSERT = text("INSERT INTO users (email, password_hash) VALUES (:email, 'x')")
UPDATE = text("UPDATE users SET goal_kg_per_week = 5 WHERE email = :email")


@pytest.mark.parametrize(
    ("statement", "constraint"),
    [(INSERT, "users_email"), (UPDATE, "ck_users_")],
    ids=["duplicate", "refused row"],
)
def test_a_database_error_names_the_constraint_never_the_values(
    pg_engine: Engine, statement: object, constraint: str
) -> None:
    engine = create_engine(pg_engine.url, hide_parameters=True)
    event.listen(engine, "handle_error", hide_row_values)

    with engine.connect() as connection:
        connection.execute(INSERT, {"email": EMAIL})
        with pytest.raises(IntegrityError) as caught:
            connection.execute(statement, {"email": EMAIL})
        connection.rollback()
    engine.dispose()

    # The whole chain, the driver's own error included, as uvicorn logs it
    logged = "".join(traceback.format_exception(caught.value))
    assert EMAIL not in logged
    assert "DETAIL" not in logged
    assert constraint in logged
