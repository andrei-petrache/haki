"""Bad input on PostgreSQL, which refuses text and dates SQLite stores."""

from collections.abc import Callable, Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import DataError
from sqlalchemy.orm import Session

from app import barcode
from app.config import settings
from app.db import get_session
from app.main import app
from app.models import Exercise, User
from tests.bad_input import TYPED, problems
from tests.conftest import register_and_login

pytestmark = pytest.mark.integration


@pytest.fixture
def client(db: Session, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """The API with every feature on and a session per request, as in
    production, all inside the transaction of `db`; a crash is a 500."""
    for flag in (
        "body_weight_enabled",
        "password_reset_enabled",
        "barcode_enabled",
        "email_verification_enabled",
    ):
        monkeypatch.setattr(settings, flag, True)
    monkeypatch.setattr(barcode, "per_user", barcode.PerMinute(10_000))

    def session() -> Iterator[Session]:
        with Session(
            bind=db.get_bind(),
            join_transaction_mode="create_savepoint",
            expire_on_commit=False,
        ) as each:
            yield each

    app.dependency_overrides[get_session] = session
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
    app.dependency_overrides.clear()


def test_no_operation_fails_on_bad_input(
    client: TestClient,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = register_and_login(client, "bad-input@example.com")
    # Now: with it on, the account above would have needed an invitation
    monkeypatch.setattr(settings, "invitations_enabled", True)

    found = problems(client, headers)

    assert not found, f"{len(found)}:\n" + "\n".join(found)
    assert TYPED not in caplog.text


def test_no_stored_text_can_break_the_new_rule(
    db: Session, make_user: Callable[[str], User]
) -> None:
    user = make_user("stored@example.com")

    db.add(Exercise(user_id=user.id, name="Squat\x00"))

    # So every row already there can still be read, sent back and saved
    with pytest.raises(DataError):
        db.flush()
