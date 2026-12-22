"""POST /auth/logout-others: end every other session, keep the password."""

from datetime import timedelta
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import auth
from app.auth import logout_others, token_for
from app.config import settings
from app.errors import ApiError
from app.models import User
from app.schemas import LogoutOthersIn
from app.security import (
    RESET,
    TokenClaims,
    create_access_token,
    create_token,
    decode_token,
    renew_access_token,
    verify_password,
)
from tests.conftest import register_and_login

EMAIL = "andrei@example.com"
# The password register_and_login signs up with
PASSWORD = "correct-horse-battery"
NEW_PASSWORD = "new-staple-battery-horse"


def token_of(headers: dict[str, str]) -> str:
    return headers["Authorization"].removeprefix("Bearer ")


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login(client: TestClient, password: str = PASSWORD) -> Any:
    return client.post("/auth/login", json={"email": EMAIL, "password": password})


def ask(client: TestClient, token: str, body: Any) -> Any:
    return client.post("/auth/logout-others", json=body, headers=bearer(token))


def end_others(client: TestClient, token: str) -> str:
    response = ask(client, token, {"password": PASSWORD})
    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    return response.json()["access_token"]


def me_status(client: TestClient, token: str) -> int:
    return client.get("/auth/me", headers=bearer(token)).status_code


def change_password(client: TestClient, token: str) -> str:
    body = {"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    response = client.put("/auth/me/password", json=body, headers=bearer(token))
    assert response.status_code == 200
    return response.json()["access_token"]


def payload(token: str) -> dict[str, Any]:
    return jwt.decode(token, options={"verify_signature": False})


def checked(session: Session, token: str) -> tuple[TokenClaims, User]:
    """What a request holds once its token was checked, before it goes on:
    the tests below let another request finish in between."""
    claims = decode_token(token)
    assert claims is not None
    user = session.get(User, claims.user_id)
    assert user is not None
    session.expunge(user)
    session.rollback()
    return claims, user


def test_it_ends_every_other_session_and_keeps_this_one(client: TestClient) -> None:
    mine = token_of(register_and_login(client, EMAIL))
    other_device = login(client).json()["access_token"]

    fresh = end_others(client, mine)

    assert me_status(client, fresh) == 200
    assert me_status(client, other_device) == 401
    # A copy of this device's own token is a stolen one: refused as well
    assert me_status(client, mine) == 401
    renewal = client.post("/auth/renew", headers=bearer(other_device))
    assert renewal.status_code == 401


def test_the_password_stays_the_same(client: TestClient) -> None:
    end_others(client, token_of(register_and_login(client, EMAIL)))

    response = login(client)

    assert response.status_code == 200
    assert me_status(client, response.json()["access_token"]) == 200


def test_giving_the_password_starts_a_new_login(client: TestClient) -> None:
    headers = register_and_login(client, EMAIL)
    user_id = client.get("/auth/me", headers=headers).json()["id"]
    a_moment_ago = payload(token_of(headers))["auth_time"] - 30
    token = create_access_token(user_id, None, a_moment_ago)

    fresh = end_others(client, token)

    assert payload(fresh)["auth_time"] > a_moment_ago


@pytest.mark.parametrize(
    ("body", "status", "code"),
    [
        ({"password": "not-the-password"}, 403, "wrong_password"),
        ({"password": ""}, 403, "wrong_password"),
        ({}, 422, "validation_error"),
        (None, 422, "validation_error"),
        ({"password": "x" * 129}, 422, "validation_error"),
    ],
)
def test_a_stolen_token_without_the_password_ends_nothing(
    client: TestClient, session: Session, body: Any, status: int, code: str
) -> None:
    # In a loop it would end each session the owner opens, before they can
    # change the password
    stolen = token_of(register_and_login(client, EMAIL))

    for _ in range(3):
        response = ask(client, stolen, body)
        assert response.status_code == status
        assert response.json()["code"] == code
        assert "access_token" not in response.json()

    assert session.scalar(select(User.password_changed_at)) is None
    owner = login(client).json()["access_token"]
    assert me_status(client, change_password(client, owner)) == 200
    assert me_status(client, stolen) == 401


def test_the_owner_can_repeat_it(client: TestClient) -> None:
    token = token_of(register_and_login(client, EMAIL))

    for _ in range(3):
        token = end_others(client, token)

    assert me_status(client, token) == 200


def test_after_a_lost_answer_the_owner_logs_in_and_repeats_it(
    client: TestClient,
) -> None:
    token = token_of(register_and_login(client, EMAIL))
    end_others(client, token)  # its answer never arrived

    again = ask(client, token, {"password": PASSWORD})

    assert again.status_code == 401
    fresh = end_others(client, login(client).json()["access_token"])
    assert me_status(client, fresh) == 200


def test_a_slow_call_works_whatever_the_app_does_meanwhile(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = token_of(register_and_login(client, EMAIL))
    renewals = []

    def slow_verify(password: str, hashed: str) -> bool:
        # While it waits for a hashing slot, the app renews and carries on
        renewal = client.post("/auth/renew", headers=bearer(token))
        renewals.append(renewal.json()["access_token"])
        return verify_password(password, hashed)

    monkeypatch.setattr(auth, "verify_password", slow_verify)
    fresh = end_others(client, token)

    assert me_status(client, fresh) == 200
    # Why the app must not store a renewal once the stored token has changed
    assert me_status(client, renewals[0]) == 401


def test_other_accounts_are_unaffected(
    client: TestClient, other_auth_headers: dict[str, str]
) -> None:
    end_others(client, token_of(register_and_login(client, EMAIL)))

    assert client.get("/auth/me", headers=other_auth_headers).status_code == 200


def test_it_requires_a_working_token(client: TestClient) -> None:
    old = token_of(register_and_login(client, EMAIL))
    end_others(client, old)

    body = {"password": PASSWORD}
    assert client.post("/auth/logout-others", json=body).status_code == 401
    # One that was logged out cannot log the others out in return
    assert ask(client, old, body).status_code == 401


def test_a_reset_link_sent_before_stops_working(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    token = token_of(register_and_login(client, EMAIL))
    user_id = client.get("/auth/me", headers=bearer(token)).json()["id"]
    link_token = create_token(user_id, None, RESET, timedelta(minutes=30))

    end_others(client, token)

    body = {"token": link_token, "new_password": NEW_PASSWORD}
    response = client.post("/auth/password-reset/confirm", json=body)
    assert response.status_code == 400
    assert login(client).status_code == 200


# Races: another request finishes between the token's check and the answer


def test_a_password_change_in_between_wins(
    client: TestClient, session: Session
) -> None:
    # The thief even knows the old password
    stolen = token_of(register_and_login(client, EMAIL))
    _, user = checked(session, stolen)
    owner = change_password(client, login(client).json()["access_token"])

    with pytest.raises(ApiError) as error:
        logout_others(LogoutOthersIn(password=PASSWORD), user, session)

    # The thief gets no token, and the owner's is not logged out
    assert error.value.status_code == 401
    assert me_status(client, owner) == 200


def test_of_two_devices_at_once_one_wins(client: TestClient, session: Session) -> None:
    first = token_of(register_and_login(client, EMAIL))
    second = login(client).json()["access_token"]
    _, user = checked(session, second)
    winner = end_others(client, first)

    with pytest.raises(ApiError) as error:
        logout_others(LogoutOthersIn(password=PASSWORD), user, session)

    assert error.value.status_code == 401
    assert me_status(client, winner) == 200


def test_an_account_deleted_in_between_is_401(
    client: TestClient, session: Session
) -> None:
    claims, user = checked(session, token_of(register_and_login(client, EMAIL)))
    session.execute(delete(User).where(User.id == claims.user_id))
    session.commit()

    with pytest.raises(ApiError) as error:
        logout_others(LogoutOthersIn(password=PASSWORD), user, session)

    assert error.value.status_code == 401


def test_a_renewal_or_a_login_overtaken_by_it_is_refused(
    client: TestClient, session: Session
) -> None:
    mine = token_of(register_and_login(client, EMAIL))
    claims, user = checked(session, login(client).json()["access_token"])
    end_others(client, mine)

    late_renewal = renew_access_token(claims)
    late_login = token_for(user).access_token

    assert me_status(client, late_renewal) == 401
    assert me_status(client, late_login) == 401
