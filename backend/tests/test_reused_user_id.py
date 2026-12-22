"""A token never opens an account created after its login: a restored or new
database hands user ids out again (SQLite does too, after a deletion)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app import auth, security
from app.config import settings
from app.models import User
from app.security import (
    RESET,
    as_utc,
    create_access_token,
    create_token,
    decode_token,
)
from tests.conftest import register_and_login

EMAIL = "andrei@example.com"
NEWCOMER = "newcomer@example.com"
PASSWORD = "correct-horse-battery"


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def user_id(client: TestClient, headers: dict[str, str]) -> int:
    return client.get("/auth/me", headers=headers).json()["id"]


def give_the_id_to_a_newcomer(client: TestClient, session: Session, old: int) -> None:
    session.execute(delete(User).where(User.id == old))
    session.commit()
    assert user_id(client, register_and_login(client, NEWCOMER)) == old


def test_an_old_token_does_not_open_the_ids_new_account(
    client: TestClient, session: Session
) -> None:
    old = user_id(client, register_and_login(client, EMAIL))
    an_hour_ago = int(datetime.now(UTC).timestamp()) - 3600
    token = create_access_token(old, None, an_hour_ago)
    give_the_id_to_a_newcomer(client, session, old)

    for method, path in [
        ("GET", "/auth/me"),
        ("POST", "/auth/renew"),
        ("POST", "/auth/logout-others"),
    ]:
        body = {"password": PASSWORD} if path.endswith("others") else None
        response = client.request(method, path, json=body, headers=bearer(token))
        assert response.status_code == 401, path


def test_an_old_reset_link_does_not_open_it_either(
    client: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    old = user_id(client, register_and_login(client, EMAIL))
    before = datetime.now(UTC) - timedelta(minutes=10)

    class TenMinutesAgo(datetime):
        @classmethod
        def now(cls, tz: object = None) -> datetime:
            return before

    with monkeypatch.context() as patch:
        patch.setattr(security, "datetime", TenMinutesAgo)
        token = create_token(old, None, RESET, timedelta(minutes=30))
    give_the_id_to_a_newcomer(client, session, old)

    body = {"token": token, "new_password": "new-staple-battery-horse"}
    response = client.post("/auth/password-reset/confirm", json=body)

    assert response.status_code == 400
    credentials = {"email": NEWCOMER, "password": PASSWORD}
    assert client.post("/auth/login", json=credentials).status_code == 200


@pytest.mark.parametrize(("seconds", "status"), [(60, 200), (61, 401)])
def test_the_clocks_may_differ_by_a_minute(
    client: TestClient, session: Session, seconds: int, status: int
) -> None:
    # Signup and login may run on two pods: an account "created" just after
    # its first login must still open
    headers = register_and_login(client, EMAIL)
    claims = decode_token(headers["Authorization"].removeprefix("Bearer "))
    assert claims is not None
    created = datetime.fromtimestamp(claims.signed_in_at + seconds, UTC)
    session.execute(update(User).values(created_at=created))
    session.commit()

    assert client.get("/auth/me", headers=headers).status_code == status


def test_signup_takes_the_accounts_time_from_the_backends_clock(
    client: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    # As login does the token's: with the database's clock minutes ahead, a
    # new account would refuse every token of its own
    now = datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)

    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz: object = None) -> datetime:
            return now

    monkeypatch.setattr(auth, "datetime", FrozenDatetime)
    credentials = {"email": EMAIL, "password": PASSWORD}

    response = client.post("/auth/signup", json=credentials)

    assert response.status_code == 201
    stored = session.scalar(select(User.created_at))
    assert stored is not None and as_utc(stored) == now
