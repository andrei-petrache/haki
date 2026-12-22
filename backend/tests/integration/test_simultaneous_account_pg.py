"""Requests about one account at the same moment: its password, its settings
and its deletion.

Each request commits on its own connection, as in production; the fixture
`db`, one transaction for everything, cannot show two of them meeting. The
account is deleted afterwards, and its rows go with it.
"""

import time
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, delete, func, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.body import server_today
from app.config import settings
from app.consent import CURRENT_VERSIONS, withdraw_consent
from app.db import get_session
from app.main import app
from app.models import Erasure, TdeeEstimate, User
from app.security import create_reset_token, password_stamp
from tests.conftest import register_and_login

pytestmark = pytest.mark.integration

EMAIL = "simultaneous-account@example.com"
PASSWORD = "correct-horse-battery"
CONSENT = "/auth/me/consents/health_data"
VERSION = CURRENT_VERSIONS["health_data"]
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

    def delete_account(self, password: str = PASSWORD) -> Response:
        return self("DELETE", "/auth/me", {"password": password})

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
    monkeypatch.setattr(settings, "body_weight_enabled", True)
    sessions = sessionmaker(bind=pg_engine, expire_on_commit=False)

    def get_committing_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = get_committing_session
    created: Api | None = None
    try:
        # A failure is the 500 a client would get, not an exception here
        with TestClient(app, raise_server_exceptions=False) as client:
            created = Api(client, sessions)
            yield created
    finally:
        app.dependency_overrides.clear()
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))
            if created is not None:
                mine = Erasure.user_id == created.user_id
                session.execute(delete(Erasure).where(mine))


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


def erasures(api: Api) -> int:
    query = select(func.count()).select_from(Erasure)
    with api.sessions() as session:
        return session.scalars(query.where(Erasure.user_id == api.user_id)).one()


def wait_for_a_blocked_request(api: Api) -> None:
    """Until a request waits for a row that another transaction holds."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    for _ in range(500):
        with api.sessions() as session:
            if session.scalar(waiting):
                return
        time.sleep(0.01)
    raise AssertionError("no request waited for the lock")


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


def test_deleting_the_account_twice_at_once(api: Api) -> None:
    answers = at_once(*[api.delete_account] * 4)

    # Signed out, which is what the other device now is
    assert codes(answers) == {"ok": 1, "invalid_token": 3}
    assert erasures(api) == 1


@pytest.mark.parametrize("round_", range(ROUNDS))
def test_deleting_the_account_while_its_password_changes(api: Api, round_: int) -> None:
    changed, deleted = at_once(
        lambda: api.change_password("changed-in-settings"), api.delete_account
    )

    # Whichever came first ended the other one's session
    assert codes([changed, deleted]) == {"ok": 1, "invalid_token": 1}
    assert erasures(api) == (1 if deleted.is_success else 0)
    assert api.login("changed-in-settings") == (200 if changed.is_success else 401)


WRITES: dict[str, tuple[str, str, Any]] = {
    "language": ("PUT", "/auth/me", {"language": "ro"}),
    "target": ("PUT", "/auth/me/target", {"daily_calorie_target": 2000}),
    "consent": ("PUT", CONSENT, {"version": VERSION, "locale": "en"}),
    "withdrawal": ("DELETE", CONSENT, None),
    "weight": ("PUT", f"/weights/{server_today()}", {"weight_kg": 80}),
}


@pytest.mark.parametrize("write", WRITES)
def test_writing_while_the_account_is_deleted(api: Api, write: str) -> None:
    with ThreadPoolExecutor(max_workers=1) as pool, api.sessions() as deletion:
        deletion.execute(delete(User).where(User.id == api.user_id))

        # Let in, since the deletion is not committed; then it waits for it
        answer = pool.submit(api, *WRITES[write])
        wait_for_a_blocked_request(api)
        deletion.commit()

    # Signed out, as the next request would be
    assert answer.result().status_code == 401
    assert answer.result().json()["code"] == "invalid_token"


def test_no_estimate_is_stored_after_the_consent_is_withdrawn(api: Api) -> None:
    api("PUT", CONSENT, {"version": VERSION, "locale": "en"})
    api("PUT", "/auth/me/target", {"daily_calorie_target": 2000})
    api("PUT", "/auth/me/goal", {"target_mode": "adaptive", "goal_kg_per_week": 0})
    summary = f"/summary?date={server_today()}"

    with ThreadPoolExecutor(max_workers=1) as pool, api.sessions() as withdrawal:
        user = withdrawal.get_one(User, api.user_id)
        commit, withdrawal.commit = withdrawal.commit, withdrawal.flush
        withdraw_consent("health_data", user, withdrawal)

        # The first read of the week, let in while the consent still stands
        answer = pool.submit(api, "GET", summary)
        wait_for_a_blocked_request(api)
        commit()

    assert answer.result().json()["daily_calorie_target"] == 2000
    with api.sessions() as session:
        mine = TdeeEstimate.user_id == api.user_id
        assert session.scalars(select(TdeeEstimate).where(mine)).all() == []
