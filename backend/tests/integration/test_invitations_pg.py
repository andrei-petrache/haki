"""Invitations under real concurrency on PostgreSQL: each request commits
on its own connection. The accounts are deleted afterwards, and their
invitations with them (ON DELETE CASCADE): the database ends empty.
"""

import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from threading import Barrier, Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, func, select, text
from sqlalchemy.orm import Session, sessionmaker

from app import auth
from app.config import settings
from app.db import get_session
from app.invitation_codes import use_up_invitation
from app.main import app
from app.models import Invitation, User
from tests.conftest import register_and_login
from tests.test_invitations import INVITATIONS, invite, sign_up

pytestmark = pytest.mark.integration

DOMAIN = "invitation-race.example.com"
INVITER = f"inviter@{DOMAIN}"
ROUNDS = 10


@pytest.fixture
def client(pg_engine: Engine) -> Iterator[TestClient]:
    """The API with a session per request that commits, as in production."""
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
            session.execute(delete(User).where(User.email.like(f"%@{DOMAIN}")))


@pytest.fixture
def inviter(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    headers = register_and_login(client, INVITER)
    me = client.get("/auth/me", headers=headers).json()["id"]
    monkeypatch.setattr(settings, "invitations_enabled", True)
    monkeypatch.setattr(settings, "invitation_user_ids", frozenset({me}))
    return headers


def meet_while_hashing(monkeypatch: pytest.MonkeyPatch, requests: int) -> Barrier:
    """Signups wait for each other where they hash the password: every one
    has found its invitation valid before any of them uses it up. Returns
    the barrier, for a request of another kind to wait there too."""
    barrier = Barrier(requests, timeout=10)

    def fake_hash(password: str) -> str:
        barrier.wait()
        return "not-a-real-hash"

    monkeypatch.setattr(auth, "hash_password", fake_hash)
    return barrier


def at_once(calls: list[Callable[[], Any]]) -> list[Any]:
    """The answers of the calls, each made in a thread of its own."""
    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        return [future.result() for future in [pool.submit(call) for call in calls]]


def test_one_invitation_used_at_the_same_moment_makes_one_account(
    client: TestClient,
    inviter: dict[str, str],
    pg_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    meet_while_hashing(monkeypatch, 4)
    for round_ in range(ROUNDS):
        code = invite(client, inviter)["code"]
        emails = [f"guest{round_}-{n}@{DOMAIN}" for n in range(4)]

        answers = at_once([partial(sign_up, client, code, e) for e in emails])

        assert sorted(a.status_code for a in answers) == [201, 400, 400, 400]
        codes = {a.json()["code"] for a in answers if a.status_code == 400}
        assert codes == {"invalid_invitation"}
        with Session(pg_engine) as session:
            made = select(func.count()).select_from(User).where(User.email.in_(emails))
            assert session.scalar(made) == 1
            assert session.scalar(select(func.count()).select_from(Invitation)) == 0


def test_a_signup_that_fails_leaves_the_invitation_to_the_one_waiting(
    client: TestClient, inviter: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    meet_while_hashing(monkeypatch, 2)
    for round_ in range(ROUNDS):
        code = invite(client, inviter)["code"]

        taken, free = at_once(
            [
                partial(sign_up, client, code, INVITER),
                partial(sign_up, client, code, f"free{round_}@{DOMAIN}"),
            ]
        )

        assert free.status_code == 201, free.text
        assert taken.status_code == 409


def test_withdrawing_an_invitation_while_it_is_used_has_one_winner(
    client: TestClient, inviter: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    barrier = meet_while_hashing(monkeypatch, 2)

    def withdraw(path: str) -> Any:
        barrier.wait()
        return client.delete(path, headers=inviter)

    for round_ in range(ROUNDS):
        made = invite(client, inviter)

        withdrawn, used = at_once(
            [
                partial(withdraw, f"{INVITATIONS}/{made['id']}"),
                partial(sign_up, client, made["code"], f"race{round_}@{DOMAIN}"),
            ]
        )

        assert (withdrawn.status_code, used.status_code) in {(204, 400), (404, 201)}


def test_the_limit_holds_for_requests_at_the_same_moment(
    client: TestClient, inviter: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "invitations_max_open", 2)

    answers = at_once([lambda: client.post(INVITATIONS, headers=inviter)] * 8)

    assert sorted(a.status_code for a in answers) == [201] * 2 + [409] * 6
    assert len(client.get(INVITATIONS, headers=inviter).json()) == 2


def wait_until_blocked(pg_engine: Engine) -> None:
    """Until some request waits for a lock that another one holds."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    deadline = time.monotonic() + 10
    with pg_engine.connect().execution_options(isolation_level="AUTOCOMMIT") as probe:
        while not probe.scalar(waiting):
            assert time.monotonic() < deadline, "no request is waiting for a lock"
            time.sleep(0.01)


def test_signing_up_with_the_address_of_an_account_being_deleted_never_deadlocks(
    client: TestClient,
    inviter: dict[str, str],
    pg_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    code = invite(client, inviter)["code"]
    invitation_held = Event()

    def use_up_then_pause(session: Session, used: str | None) -> None:
        use_up_invitation(session, used)
        invitation_held.set()
        # The deletion now has the user and waits for the invitation: whoever
        # needs the user's address from here on waits in a circle
        wait_until_blocked(pg_engine)

    monkeypatch.setattr(auth, "use_up_invitation", use_up_then_pause)

    def sign_up_again() -> Any:
        try:
            return sign_up(client, code, INVITER)
        finally:
            invitation_held.set()

    def delete_account() -> Any:
        invitation_held.wait(10)
        body = {"password": "correct-horse-battery"}
        return client.request("DELETE", "/auth/me", json=body, headers=inviter)

    signup, deletion = at_once([sign_up_again, delete_account])

    # The address is taken until the deletion commits
    assert signup.status_code == 409, signup.text
    assert deletion.status_code == 204, deletion.text


def test_inviting_while_the_account_is_deleted_is_a_401(
    client: TestClient, inviter: dict[str, str], pg_engine: Engine
) -> None:
    with ThreadPoolExecutor(max_workers=1) as pool, pg_engine.connect() as deletion:
        deletion.execute(delete(User).where(User.email == INVITER))
        # The account is still there for this request, until the commit
        invited = pool.submit(client.post, INVITATIONS, headers=inviter)
        wait_until_blocked(pg_engine)
        deletion.commit()
        response = invited.result()

    assert response.status_code == 401, response.text
    assert response.json()["code"] == "invalid_token"
