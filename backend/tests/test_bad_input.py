"""Bad text, numbers and dates answer 422, and good ones still pass."""

import pytest
from fastapi.testclient import TestClient

from app import barcode
from app.config import settings
from app.main import app
from tests.bad_input import TYPED, leaves, problems


@pytest.fixture(autouse=True)
def everything_on(monkeypatch: pytest.MonkeyPatch) -> None:
    for flag in (
        "body_weight_enabled",
        "password_reset_enabled",
        "barcode_enabled",
        "email_verification_enabled",
    ):
        monkeypatch.setattr(settings, flag, True)
    monkeypatch.setattr(barcode, "per_user", barcode.PerMinute(10_000))


def test_no_operation_fails_on_bad_input(
    auth_headers: dict[str, str],
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Now: with it on, the account above would have needed an invitation
    monkeypatch.setattr(settings, "invitations_enabled", True)
    # On the database of auth_headers; a crash is a 500, as in production
    client = TestClient(app, raise_server_exceptions=False)

    found = problems(client, auth_headers)

    assert not found, f"{len(found)}:\n" + "\n".join(found)
    assert TYPED not in caplog.text


def test_a_422_says_where_and_what_but_not_what_was_sent(client: TestClient) -> None:
    account = {"email": "typed@exa mple.com", "password": "typed"}

    response = client.post("/auth/signup", json=account)

    assert response.status_code == 422
    assert response.json() == {
        "detail": [
            {
                "type": "value_error",
                "loc": ["body", "email"],
                "msg": "value is not a valid email address",
            },
            {
                "type": "string_too_short",
                "loc": ["body", "password"],
                "msg": "String should have at least 8 characters",
            },
        ],
        "code": "validation_error",
    }


@pytest.mark.parametrize("text", ["two\nlines", "tab\there", "\x01", "Brânză 🧀"])
def test_every_other_character_is_kept(
    client: TestClient, auth_headers: dict[str, str], text: str
) -> None:
    created = client.post("/exercises", json={"name": text}, headers=auth_headers)

    assert created.status_code == 201
    assert created.json()["name"] == text


def test_an_account_whose_password_holds_a_nul_still_opens(client: TestClient) -> None:
    account = {"email": "nul@example.com", "password": "correct-horse\x00battery"}
    assert client.post("/auth/signup", json=account).status_code == 201

    response = client.post("/auth/login", json=account)

    assert response.status_code == 200


def test_a_dict_field_says_what_the_schema_test_needs() -> None:
    schema = {"type": "object", "additionalProperties": {"type": "string"}}

    with pytest.raises(AssertionError, match="labels.*a dict with free keys"):
        list(leaves(schema, {}, ("labels",)))


def test_a_malformed_barcode_keeps_its_own_code(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    per_100g = dict.fromkeys(
        ("calories_per_100g", "protein_per_100g", "carbs_per_100g", "fat_per_100g"), 1
    )

    response = client.post(
        "/foods",
        json={"name": "Oats", **per_100g, "barcode": "123"},
        headers=auth_headers,
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_barcode"
