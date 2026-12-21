"""Renewing a login: POST /auth/renew, its idle limit and its absolute one."""

import base64
import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient
from jwt import api_jwt
from pydantic import ValidationError

from app import security
from app.config import Settings, settings
from app.security import RESET, create_token, decode_token, renew_access_token
from tests.conftest import register_and_login

EMAIL = "andrei@example.com"
# The password register_and_login signs up with
PASSWORD = "correct-horse-battery"
NEW_PASSWORD = "new-staple-battery-horse"
IDLE = timedelta(minutes=settings.access_token_expire_minutes)
LONGEST = timedelta(days=settings.session_max_days)
SECOND = timedelta(seconds=1)
# Far ahead: accounts are created at the database's real time, and a login
# older than its account is refused
START = datetime(2100, 1, 4, 18, 0, tzinfo=UTC)

SetClock = Callable[[datetime], None]


@pytest.fixture
def set_clock(monkeypatch: pytest.MonkeyPatch) -> SetClock:
    """Set the time that tokens are signed and checked at."""

    def set_to(moment: datetime) -> None:
        class FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz: Any = None) -> datetime:
                # An instance of this class: PyJWT looks for datetimes by it
                return cls.fromtimestamp(moment.timestamp(), tz)

        monkeypatch.setattr(security, "datetime", FrozenDatetime)
        monkeypatch.setattr(api_jwt, "datetime", FrozenDatetime)

    return set_to


def token_of(headers: dict[str, str]) -> str:
    return headers["Authorization"].removeprefix("Bearer ")


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def claims_of(token: str) -> dict[str, Any]:
    """The payload, unverified."""
    return jwt.decode(token, options={"verify_signature": False})


def sign(claims: dict[str, Any], key: str = settings.jwt_secret_key) -> str:
    return jwt.encode(claims, key, algorithm=settings.jwt_algorithm)


def renew(client: TestClient, token: str) -> Any:
    return client.post("/auth/renew", headers=bearer(token))


def renewed(client: TestClient, token: str) -> str:
    response = renew(client, token)
    assert response.status_code == 200
    return response.json()["access_token"]


def me_status(client: TestClient, token: str) -> int:
    return client.get("/auth/me", headers=bearer(token)).status_code


def change_password(client: TestClient, token: str) -> str:
    body = {"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    response = client.put("/auth/me/password", json=body, headers=bearer(token))
    assert response.status_code == 200
    return response.json()["access_token"]


def test_renewal_gives_a_later_token_of_the_same_login(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))
    set_clock(START + timedelta(days=3))

    response = renew(client, token)

    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    new = response.json()["access_token"]
    assert me_status(client, new) == 200
    old_claims, new_claims = claims_of(token), claims_of(new)
    assert new_claims["exp"] - old_claims["exp"] == 3 * 24 * 60 * 60
    assert new_claims["auth_time"] == old_claims["auth_time"] == START.timestamp()
    assert new_claims["sub"] == old_claims["sub"]


def test_opening_the_app_every_few_days_keeps_someone_logged_in(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))

    for days in range(4, settings.session_max_days, 4):
        set_clock(START + timedelta(days=days))
        token = renewed(client, token)

    assert me_status(client, token) == 200


def test_renewal_requires_a_token(client: TestClient) -> None:
    response = client.post("/auth/renew")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


def test_a_token_works_until_the_second_it_expires(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))

    set_clock(START + IDLE - SECOND)
    last_moment = renew(client, token).status_code
    set_clock(START + IDLE)
    expired = renew(client, token)

    assert last_moment == 200
    assert expired.status_code == 401
    assert expired.json()["code"] == "invalid_token"


def test_no_renewal_outlives_the_longest_session(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))
    moment = START
    while moment + IDLE < START + LONGEST:
        moment += IDLE - SECOND
        set_clock(moment)
        token = renewed(client, token)

    set_clock(START + LONGEST - SECOND)
    last = renewed(client, token)
    before_the_end = me_status(client, last)
    set_clock(START + LONGEST)

    assert claims_of(last)["exp"] == (START + LONGEST).timestamp()
    assert before_the_end == 200
    assert me_status(client, last) == 401
    assert renew(client, last).status_code == 401


def test_a_new_login_starts_a_new_session(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    register_and_login(client, EMAIL)
    set_clock(START + LONGEST)

    body = {"email": EMAIL, "password": PASSWORD}
    token = client.post("/auth/login", json=body).json()["access_token"]

    assert claims_of(token)["auth_time"] == (START + LONGEST).timestamp()
    assert renew(client, token).status_code == 200


def test_a_lower_limit_ends_the_sessions_already_open(
    client: TestClient, set_clock: SetClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))
    set_clock(START + timedelta(days=2))
    assert me_status(client, token) == 200

    monkeypatch.setattr(settings, "session_max_days", 1)

    assert me_status(client, token) == 401
    assert renew(client, token).status_code == 401


def test_a_password_change_ends_every_other_session(client: TestClient) -> None:
    first = token_of(register_and_login(client, EMAIL))
    other_device = renewed(client, first)

    fresh = change_password(client, first)

    for token in (first, other_device):
        assert me_status(client, token) == 401
        assert renew(client, token).status_code == 401
    assert me_status(client, renewed(client, fresh)) == 200


def test_a_renewal_overtaken_by_a_password_change_is_refused(
    client: TestClient,
) -> None:
    token = token_of(register_and_login(client, EMAIL))
    # The renewal has checked its token; the change lands before it answers
    claims = decode_token(token)
    assert claims is not None
    change_password(client, token)

    late = renew_access_token(claims)

    assert me_status(client, late) == 401


def test_a_deleted_account_cannot_renew(client: TestClient) -> None:
    token = token_of(register_and_login(client, EMAIL))
    other_device = renewed(client, token)
    response = client.request(
        "DELETE", "/auth/me", json={"password": PASSWORD}, headers=bearer(token)
    )
    assert response.status_code == 204

    assert renew(client, token).status_code == 401
    assert renew(client, other_device).status_code == 401


def test_two_renewals_of_one_token_both_work(client: TestClient) -> None:
    # Two tabs at once: nothing is stored, so neither uses the token up
    token = token_of(register_and_login(client, EMAIL))

    first, second = renewed(client, token), renewed(client, token)

    for each in (token, first, second):
        assert me_status(client, each) == 200


def test_a_token_from_before_renewals_works_and_can_be_renewed(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    claims = claims_of(token_of(register_and_login(client, EMAIL)))
    # As the version before this one signed it: 30 minutes, no "auth_time"
    del claims["auth_time"]
    claims["exp"] = claims["iat"] + 30 * 60
    old = sign(claims)
    set_clock(START + timedelta(minutes=29))

    new = renewed(client, old)
    set_clock(START + timedelta(minutes=30))

    # Its session began when it was issued: by a login, there was no renewal
    assert claims_of(new)["auth_time"] == START.timestamp()
    assert me_status(client, old) == 401
    assert me_status(client, new) == 200


def test_a_changed_claim_breaks_the_signature(client: TestClient) -> None:
    token = token_of(register_and_login(client, EMAIL))
    header, _, signature = token.split(".")
    claims = claims_of(token)

    for name in ("auth_time", "exp", "iat"):
        changed = json.dumps({**claims, name: claims[name] + 60}).encode()
        payload = base64.urlsafe_b64encode(changed).rstrip(b"=").decode()

        assert renew(client, f"{header}.{payload}.{signature}").status_code == 401


def test_a_token_signed_with_another_key_or_none_is_refused(
    client: TestClient,
) -> None:
    claims = claims_of(token_of(register_and_login(client, EMAIL)))

    other_key = sign(claims, "attacker-key-long-enough-to-pass-length-check")
    unsigned = jwt.encode(claims, None, algorithm="none")

    assert renew(client, other_key).status_code == 401
    assert renew(client, unsigned).status_code == 401


@pytest.mark.parametrize("value", ["1767549600", None, 1.5, [1]])
def test_a_malformed_sign_in_time_is_refused(client: TestClient, value: Any) -> None:
    claims = claims_of(token_of(register_and_login(client, EMAIL)))

    assert renew(client, sign({**claims, "auth_time": value})).status_code == 401


def test_a_reset_token_cannot_be_renewed(client: TestClient) -> None:
    headers = register_and_login(client, EMAIL)
    user_id = client.get("/auth/me", headers=headers).json()["id"]

    reset = create_token(user_id, None, RESET, timedelta(minutes=30))

    assert renew(client, reset).status_code == 401


def test_another_pods_clock_may_be_a_little_behind(
    client: TestClient, set_clock: SetClock
) -> None:
    set_clock(START)
    token = token_of(register_and_login(client, EMAIL))
    set_clock(START + timedelta(days=1))
    new = renewed(client, token)

    # The pod that signed it was ahead: refusing it would sign the user out
    set_clock(START + timedelta(days=1) - timedelta(seconds=5))

    assert me_status(client, new) == 200


def test_a_login_from_the_future_is_refused(
    client: TestClient, set_clock: SetClock
) -> None:
    # Signed while a clock was far ahead: it would outlast the longest session
    set_clock(START + timedelta(days=365))
    token = token_of(register_and_login(client, EMAIL))

    set_clock(START)

    assert me_status(client, token) == 401


@pytest.mark.parametrize(
    "limits",
    [
        {"access_token_expire_minutes": 0},
        {"access_token_expire_minutes": 43_201},
        {"session_max_days": 0},
        {"session_max_days": 91},
    ],
)
def test_session_limits_have_bounds(limits: dict[str, int]) -> None:
    given = {"jwt_secret_key": "k" * 32, "database_url": "postgresql://u:p@h/d"}

    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None, **given, **limits)

    assert {e["loc"][0] for e in error.value.errors()} == set(limits)
