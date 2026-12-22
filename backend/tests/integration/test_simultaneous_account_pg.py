"""Requests about one account at the same moment: its password.

Each request commits on its own connection, as in production; the fixture
`db`, one transaction for everything, cannot show two of them meeting. The
account is deleted afterwards, and its rows go with it.
"""

from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.db import get_session
from app.main import app
from app.models import User
from app.security import create_reset_token, password_stamp
from tests.conftest import register_and_login

pytestmark = pytest.mark.integration

EMAIL = "simultaneous-account@example.com"
PASSWORD = "correct-horse-battery"
ROUNDS = 5

Send = Callable[[], Response]


class Api:
    """The API as one logged-in user."""

    def __init__(self, client: TestClient, sessions: sessionmaker[Session]) -> None:
        self.client = client
        self.sessions = sessions
        self.headers = register_and_login(client, EMAIL)
        with sessions() as session:
            query = select(User.id).where(User.email == EMAIL)
            self.user_id = session.scalars(query).one()

    def __call__(self, method: str, path: str, body: Any = None) -> Response:
        return self.client.request(method, path, json=body, headers=self.headers)

    def change_password(self, new: str, current: str = PASSWORD) -> Response:
        body = {"current_password": current, "new_password": new}
        return self("PUT", "/auth/me/password", body)

    def reset_token(self) -> str:
        """The token of a link sent now."""
        with self.sessions() as session:
            stamp = session.get_one(User, self.user_id).password_changed_at
        return create_reset_token(self.user_id, password_stamp(stamp))

    def reset(self, token: str, new: str) -> Response:
        body = {"token": token, "new_password": new}
        return self.client.post("/auth/password-reset/confirm", json=body)

    def login(self, password: str) -> int:
        body = {"email": EMAIL, "password": password}
        return self.client.post("/auth/login", json=body).status_code

    def works(self, answer: Response) -> bool:
        """Whether the token in this answer opens the account."""
        headers = {"Authorization": f"Bearer {answer.json()['access_token']}"}
        return self.client.get("/auth/me", headers=headers).status_code == 200


@pytest.fixture
def api(pg_engine: Engine, monkeypatch: pytest.MonkeyPatch) -> Iterator[Api]:
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    sessions = sessionmaker(bind=pg_engine, expire_on_commit=False)

    def get_committing_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = get_committing_session
    try:
        # A failure is the 500 a client would get, not an exception here
        with TestClient(app, raise_server_exceptions=False) as client:
            yield Api(client, sessions)
    finally:
        app.dependency_overrides.clear()
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))


def at_once(*sends: Send) -> list[Response]:
    """The answers to these requests, sent together."""
    barrier = Barrier(len(sends))

    def run(send: Send) -> Response:
        barrier.wait()
        return send()

    with ThreadPoolExecutor(max_workers=len(sends)) as pool:
        return list(pool.map(run, sends))


def codes(answers: list[Response]) -> Counter[str]:
    """How many answers of each kind: the error's code, or "ok"."""
    return Counter(
        "ok" if answer.is_success else answer.json()["code"] for answer in answers
    )


def check_only_one_won(api: Api, passwords: list[str], answers: list[Response]) -> None:
    """The password that was set is the one its sender was told was set."""
    (winner,) = [n for n, answer in enumerate(answers) if answer.is_success]
    assert api.works(answers[winner])
    logins = [api.login(password) for password in passwords]
    assert logins == [200 if n == winner else 401 for n in range(len(passwords))]


def test_a_reset_link_used_several_times_at_once_works_once(api: Api) -> None:
    token = api.reset_token()
    passwords = [f"chosen-from-the-link-{n}" for n in range(4)]

    answers = at_once(*(lambda new=new: api.reset(token, new) for new in passwords))

    assert codes(answers) == {"ok": 1, "invalid_reset_token": 3}
    check_only_one_won(api, passwords, answers)


def test_password_changes_at_once_only_one_is_made(api: Api) -> None:
    passwords = [f"changed-in-settings-{n}" for n in range(4)]

    answers = at_once(*(lambda new=new: api.change_password(new) for new in passwords))

    assert codes(answers) == {"ok": 1, "invalid_token": 3}
    check_only_one_won(api, passwords, answers)


@pytest.mark.parametrize("round_", range(ROUNDS))
def test_a_reset_and_a_password_change_at_once(api: Api, round_: int) -> None:
    token = api.reset_token()
    passwords = ["chosen-from-the-link", "changed-in-settings"]

    answers = at_once(
        lambda: api.reset(token, passwords[0]),
        lambda: api.change_password(passwords[1]),
    )

    assert codes(answers)["ok"] == 1
    check_only_one_won(api, passwords, answers)
