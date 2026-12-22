"""E-mail verification on PostgreSQL, where requests really run at once."""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, select, text
from sqlalchemy.orm import Session, sessionmaker

from app import verification
from app.config import settings
from app.db import get_session
from app.main import app
from app.models import EmailSend, EmailVerificationToken, User
from tests.conftest import register_and_login

pytestmark = [
    pytest.mark.integration,
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

EMAIL = "verify-race@example.com"
PATH = "/auth/email-verification"


@pytest.fixture(autouse=True)
def enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_verification_enabled", True)
    since = datetime.now(UTC) - timedelta(days=1)
    monkeypatch.setattr(settings, "email_verification_since", since)


@pytest.fixture
def tokens(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The token of every link sent, in order."""
    found: list[str] = []
    monkeypatch.setattr(
        verification,
        "send_verification",
        lambda to, link, language: found.append(link.split("#token=", 1)[1]),
    )
    return found


@pytest.fixture
def client(pg_engine: Engine) -> Iterator[TestClient]:
    """A session per request that commits, as in production; the user is
    deleted afterwards."""
    sessions = sessionmaker(bind=pg_engine, expire_on_commit=False)

    def get_committing_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = get_committing_session
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))
            session.execute(delete(EmailSend))


def at_once(times: int, send: Callable[[], Any]) -> list[int]:
    """The sorted status codes of `times` calls released together."""
    barrier = Barrier(times)

    def one() -> int:
        barrier.wait()
        return send().status_code

    with ThreadPoolExecutor(max_workers=times) as pool:
        futures = [pool.submit(one) for _ in range(times)]
        return sorted(future.result() for future in futures)


def user_row(engine: Engine) -> User:
    with Session(engine) as session:
        return session.scalars(select(User).where(User.email == EMAIL)).one()


def test_of_many_confirms_at_once_exactly_one_uses_the_link(
    client: TestClient, pg_engine: Engine, tokens: list[str]
) -> None:
    register_and_login(client, EMAIL)

    for round_ in range(10):
        codes = at_once(
            4,
            lambda: client.post(f"{PATH}/confirm", json={"token": tokens[-1]}),
        )

        assert codes == [204, 400, 400, 400], f"round {round_}"
        with Session(pg_engine) as session, session.begin():
            user = session.scalars(select(User).where(User.email == EMAIL)).one()
            assert user.email_verified_at is not None
            assert user.email_verified_at.utcoffset() is not None
            # Unverified again, with a fresh link, for the next round
            user.email_verified_at = None
            session.flush()
            now = datetime.now(UTC)
            tokens.append(verification.issue_token(session, user, now))


def test_requests_at_once_never_pass_the_limit(
    client: TestClient, pg_engine: Engine, tokens: list[str]
) -> None:
    headers = register_and_login(client, EMAIL)

    codes = at_once(6, lambda: client.post(PATH, headers=headers))

    assert codes == [202, 202, 429, 429, 429, 429]
    assert len(tokens) == 3
    # Only one of the three links still works
    with Session(pg_engine) as session:
        live = session.scalars(
            select(EmailVerificationToken).where(
                EmailVerificationToken.user_id == user_row(pg_engine).id,
                EmailVerificationToken.expires_at > datetime.now(UTC),
            )
        ).all()
    assert len(live) == 1


def test_old_sends_another_request_is_deleting_are_skipped(
    client: TestClient, pg_engine: Engine, tokens: list[str]
) -> None:
    now = datetime.now(UTC)
    with Session(pg_engine) as session, session.begin():
        ago = now - timedelta(days=2)
        session.add_all(EmailSend(address_hash=str(n), sent_at=ago) for n in range(2))

    with Session(pg_engine) as other, Session(pg_engine) as session:
        other.execute(delete(EmailSend).where(EmailSend.address_hash == "0"))
        session.execute(text("SET LOCAL lock_timeout = '2s'"))
        verification.forget_old_sends(session, now)
        session.commit()
        other.rollback()

        assert session.scalars(select(EmailSend.address_hash)).all() == ["0"]


def test_no_connection_is_held_while_the_mail_goes_out(
    client: TestClient, pg_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    held: list[int] = []
    monkeypatch.setattr(
        verification,
        "send_verification",
        lambda *args: held.append(pg_engine.pool.checkedout()),
    )

    # At signup, then on request
    headers = register_and_login(client, EMAIL)
    client.post(PATH, headers=headers)

    # A slow mail server must not use up the pool
    assert held == [0, 0]


def test_the_lock_on_the_user_does_not_hold_up_their_other_writes(
    client: TestClient, pg_engine: Engine, tokens: list[str]
) -> None:
    register_and_login(client, EMAIL)
    user_id = user_row(pg_engine).id

    with Session(pg_engine) as holder, Session(pg_engine) as writer:
        assert verification.lock_user(holder, user_id) is not None
        writer.execute(text("SET LOCAL lock_timeout = '2s'"))
        # The foreign key takes KEY SHARE on the user's row
        writer.execute(
            text("INSERT INTO exercises (user_id, name) VALUES (:id, 'Squat')"),
            {"id": user_id},
        )
        writer.rollback()
