"""Signup by invitation only (app/invitations.py, app/invitation_codes.py)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app import auth
from app.config import LOCAL_BASE_URL, Settings, settings
from app.errors import ApiError
from app.invitation_codes import code_hash, use_up_invitation
from app.models import Invitation, User
from tests.conftest import register_and_login

PASSWORD = "correct-horse-battery"
GUEST = "guest@example.com"
INVITATIONS = "/auth/me/invitations"


@pytest.fixture
def inviter(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    """The first account signs up while signup is open; then it closes."""
    headers = register_and_login(client, "andrei@example.com")
    me = client.get("/auth/me", headers=headers).json()["id"]
    monkeypatch.setattr(settings, "invitations_enabled", True)
    monkeypatch.setattr(settings, "invitation_user_ids", frozenset({me}))
    return headers


def invite(client: TestClient, headers: dict[str, str]) -> dict[str, Any]:
    """A new invitation, with the code from its link."""
    response = client.post(INVITATIONS, headers=headers)
    assert response.status_code == 201, response.text
    invitation = response.json()
    return invitation | {"code": invitation["link"].split("#code=")[1]}


def sign_up(client: TestClient, code: str | None, email: str = GUEST) -> Any:
    body = {"email": email, "password": PASSWORD}
    if code is not None:
        body["invitation"] = code
    return client.post("/auth/signup", json=body)


def count(session: Session, model: type[Any]) -> int:
    return session.scalar(select(func.count()).select_from(model)) or 0


def expire_all(session: Session) -> None:
    session.execute(
        update(Invitation).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    session.commit()


def test_off_signup_is_open_and_the_endpoints_do_not_exist(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    assert settings.invitations_enabled is False
    assert sign_up(client, None).status_code == 201
    # A code left over from when it was on is ignored
    assert sign_up(client, "any-code", "other@example.com").status_code == 201
    for method, path in (
        ("GET", INVITATIONS),
        ("POST", INVITATIONS),
        ("DELETE", f"{INVITATIONS}/1"),
    ):
        response = client.request(method, path, headers=auth_headers)
        assert response.status_code == 404
        assert response.json()["code"] == "not_found"


def test_an_invitation_lets_one_person_in(
    client: TestClient, inviter: dict[str, str], session: Session
) -> None:
    code = invite(client, inviter)["code"]

    first = sign_up(client, code)
    second = sign_up(client, code, "second@example.com")

    assert first.status_code == 201
    assert second.status_code == 400
    assert second.json()["code"] == "invalid_invitation"
    assert count(session, User) == 2
    # Used, it is gone, and with it who invited whom
    assert count(session, Invitation) == 0
    assert client.get(INVITATIONS, headers=inviter).json() == []


@pytest.mark.parametrize("code", [None, ""])
def test_signup_without_an_invitation_is_refused(
    client: TestClient, inviter: dict[str, str], session: Session, code: str | None
) -> None:
    response = sign_up(client, code)

    assert response.status_code == 403
    assert response.json() == {
        "detail": "Signing up needs an invitation",
        "code": "invitation_required",
    }
    assert count(session, User) == 1


@pytest.mark.parametrize("code", [None, "not-a-code"])
def test_without_a_valid_invitation_a_taken_email_looks_like_a_free_one(
    client: TestClient,
    inviter: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    code: str | None,
) -> None:
    def no_hashing(password: str) -> str:
        raise AssertionError("a stranger must not cost an Argon2 hash")

    monkeypatch.setattr(auth, "hash_password", no_hashing)

    taken = sign_up(client, code, "andrei@example.com")
    free = sign_up(client, code, "nobody@example.com")

    assert taken.status_code == free.status_code
    assert taken.json() == free.json()


def test_only_the_listed_accounts_may_invite(
    client: TestClient, inviter: dict[str, str], session: Session
) -> None:
    code = invite(client, inviter)["code"]
    assert sign_up(client, code).json()["can_invite"] is False
    login = client.post("/auth/login", json={"email": GUEST, "password": PASSWORD})
    guest = {"Authorization": f"Bearer {login.json()['access_token']}"}

    refused = client.post(INVITATIONS, headers=guest)

    assert refused.status_code == 403
    assert refused.json()["code"] == "invitation_not_allowed"
    assert count(session, Invitation) == 0
    assert client.get("/auth/me", headers=guest).json()["can_invite"] is False
    assert client.get("/auth/me", headers=inviter).json()["can_invite"] is True


def test_nobody_may_invite_unless_listed_and_switched_on(
    client: TestClient, inviter: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert Settings.model_fields["invitation_user_ids"].default == frozenset()

    monkeypatch.setattr(settings, "invitations_enabled", False)

    me = client.get("/auth/me", headers=inviter).json()
    assert me["can_invite"] is False


def test_the_accounts_that_may_invite_come_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INVITATION_USER_IDS", "[1, 7]")

    assert Settings().invitation_user_ids == {1, 7}


def test_an_expired_invitation_is_refused_and_not_listed(
    client: TestClient, inviter: dict[str, str], session: Session
) -> None:
    code = invite(client, inviter)["code"]
    expire_all(session)

    response = sign_up(client, code)

    assert response.status_code == 400
    assert response.json()["code"] == "invalid_invitation"
    assert client.get(INVITATIONS, headers=inviter).json() == []


def test_a_signup_that_fails_does_not_use_up_the_invitation(
    client: TestClient, inviter: dict[str, str]
) -> None:
    code = invite(client, inviter)["code"]

    taken = sign_up(client, code, "Andrei@example.com")
    short = client.post(
        "/auth/signup", json={"email": GUEST, "password": "short", "invitation": code}
    )

    assert taken.status_code == 409
    assert taken.json()["code"] == "email_taken"
    assert short.status_code == 422
    assert sign_up(client, code).status_code == 201


def test_an_invitation_used_up_after_the_check_is_refused(
    client: TestClient, inviter: dict[str, str], session: Session
) -> None:
    code = invite(client, inviter)["code"]
    use_up_invitation(session, code)

    with pytest.raises(ApiError) as refused:
        use_up_invitation(session, code)

    assert refused.value.code == "invalid_invitation"


def test_the_link_is_shown_once_and_only_a_hash_is_stored(
    client: TestClient,
    inviter: dict[str, str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "public_base_url", "https://haki.example/")

    made = invite(client, inviter)

    # In the fragment: never sent to a server, so in no log
    assert made["link"] == f"https://haki.example/invite#code={made['code']}"
    assert len(made["code"]) == 43
    stored = session.scalars(select(Invitation)).one()
    assert stored.code_hash == code_hash(made["code"]) != made["code"]
    assert stored.expires_at - stored.created_at == timedelta(days=7)
    listed = client.get(INVITATIONS, headers=inviter).json()
    assert [set(row) for row in listed] == [{"id", "created_at", "expires_at"}]


def test_the_limit_counts_open_invitations_only(
    client: TestClient,
    inviter: dict[str, str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "invitations_max_open", 2)
    first, second = invite(client, inviter), invite(client, inviter)

    refused = client.post(INVITATIONS, headers=inviter)

    assert refused.status_code == 409
    assert refused.json()["code"] == "invitation_limit"
    listed = client.get(INVITATIONS, headers=inviter).json()
    assert [row["id"] for row in listed] == [second["id"], first["id"]]
    # Used, withdrawn or expired, one makes room for another
    assert sign_up(client, first["code"]).status_code == 201
    third = invite(client, inviter)
    client.delete(f"{INVITATIONS}/{third['id']}", headers=inviter)
    invite(client, inviter)
    expire_all(session)
    invite(client, inviter)
    # The expired ones were deleted, not only left out
    assert count(session, Invitation) == 1


def test_a_withdrawn_invitation_stops_working(
    client: TestClient, inviter: dict[str, str]
) -> None:
    made = invite(client, inviter)
    path = f"{INVITATIONS}/{made['id']}"

    response = client.delete(path, headers=inviter)

    assert response.status_code == 204
    assert sign_up(client, made["code"]).json()["code"] == "invalid_invitation"
    again = client.delete(path, headers=inviter)
    assert again.status_code == 404
    assert again.json()["code"] == "invitation_not_found"


def test_another_users_invitation_is_not_found(
    client: TestClient, inviter: dict[str, str]
) -> None:
    mine = invite(client, inviter)
    assert sign_up(client, mine["code"]).status_code == 201
    login = client.post("/auth/login", json={"email": GUEST, "password": PASSWORD})
    guest = {"Authorization": f"Bearer {login.json()['access_token']}"}
    made = invite(client, inviter)

    response = client.delete(f"{INVITATIONS}/{made['id']}", headers=guest)

    assert response.status_code == 404
    assert response.json()["code"] == "invitation_not_found"
    assert client.get(INVITATIONS, headers=guest).json() == []
    assert len(client.get(INVITATIONS, headers=inviter).json()) == 1


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", INVITATIONS), ("POST", INVITATIONS), ("DELETE", f"{INVITATIONS}/1")],
)
def test_invitations_need_a_login(
    client: TestClient, inviter: dict[str, str], method: str, path: str
) -> None:
    assert client.request(method, path).status_code == 401


def test_deleting_the_account_ends_its_invitations(
    client: TestClient, inviter: dict[str, str]
) -> None:
    code = invite(client, inviter)["code"]

    deleted = client.request(
        "DELETE", "/auth/me", json={"password": PASSWORD}, headers=inviter
    )

    assert deleted.status_code == 204
    assert sign_up(client, code).json()["code"] == "invalid_invitation"


@pytest.mark.parametrize("url", [LOCAL_BASE_URL, f"{LOCAL_BASE_URL}/"])
def test_prod_refuses_invitation_links_to_the_local_default(url: str) -> None:
    with pytest.raises(ValidationError, match="PUBLIC_BASE_URL"):
        Settings(environment="prod", invitations_enabled=True, public_base_url=url)
    # Prod with the flag off, or with its own address, starts; so does dev
    Settings(environment="prod", invitations_enabled=False, public_base_url=url)
    Settings(
        environment="prod",
        invitations_enabled=True,
        public_base_url="https://haki.example",
    )
    Settings(environment="dev", invitations_enabled=True, public_base_url=url)
