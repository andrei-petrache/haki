"""Asking for a reset link on PostgreSQL, where requests really run at once."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete
from sqlalchemy.orm import Session, sessionmaker

from app import password_reset
from app.config import settings
from app.db import get_session
from app.main import app
from app.models import User
from tests.conftest import register_and_login

pytestmark = [
    pytest.mark.integration,
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

EMAIL = "reset-race@example.com"


@pytest.fixture
def client(pg_engine: Engine, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """A session per request that commits, as in production; the user is
    deleted afterwards."""
    monkeypatch.setattr(settings, "password_reset_enabled", True)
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


def test_requests_at_once_send_at_most_three_links(
    client: TestClient, pg_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    register_and_login(client, EMAIL)
    sent: list[str] = []
    monkeypatch.setattr(
        password_reset, "send_password_reset", lambda to, link: sent.append(to)
    )
    barrier = Barrier(8)

    def ask() -> int:
        barrier.wait()
        body = {"email": EMAIL}
        return client.post("/auth/password-reset", json=body).status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        codes = [f.result() for f in [pool.submit(ask) for _ in range(8)]]

    assert codes == [202] * 8
    assert sent == [EMAIL] * 3


def test_no_connection_is_held_while_the_mail_goes_out(
    client: TestClient, pg_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    register_and_login(client, EMAIL)
    held: list[int] = []
    monkeypatch.setattr(
        password_reset,
        "send_password_reset",
        lambda to, link: held.append(pg_engine.pool.checkedout()),
    )

    client.post("/auth/password-reset", json={"email": EMAIL})

    # A slow mail server must not use up the pool
    assert held == [0]
