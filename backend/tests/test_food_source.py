"""A food made from an Open Food Facts product keeps the credit the ODbL asks
for (app.foods.credit_for), wherever its values show."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app import barcode
from app.config import settings
from app.models import Food, OffProduct
from tests.conftest import register_and_login
from tests.test_barcode import (  # noqa: F401
    EAN13,
    UPCA,
    enabled,
    look_up,
    off,
    request_sessions,
)
from tests.test_delete_account import delete_account
from tests.test_export import exported
from tests.test_last_logged import log

Headers = dict[str, str]
UNKNOWN = "4006381333931"  # valid, but not in Open Food Facts here
GTIN = "0" + EAN13
YOGURT = {
    "name": "Iaurt grecesc 10%",
    "calories_per_100g": 120,
    "protein_per_100g": 5,
    "carbs_per_100g": 4,
    "fat_per_100g": 10,
}
CREDIT = {
    "key": "open-food-facts",
    "license": "ODbL-1.0",
    "attribution": "Open Food Facts contributors",
    "url": f"https://world.openfoodfacts.org/product/{EAN13}",
}

pytestmark = pytest.mark.usefixtures("off")


def save_scanned(client: TestClient, headers: Headers, **changes: Any) -> Any:
    """Look the product up and save it, as the client does."""
    assert look_up(client, headers, EAN13).status_code == 200
    body = {**YOGURT, "barcode": EAN13, **changes}
    response = client.post("/foods", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


# Saving


def test_a_scanned_food_is_credited_wherever_it_shows(
    client: TestClient, auth_headers: Headers
) -> None:
    food = save_scanned(client, auth_headers)
    entry = log(client, auth_headers, food["id"], 150)

    listed = client.get("/foods", headers=auth_headers).json()
    recent = client.get("/foods/recent", headers=auth_headers).json()
    found = client.get("/foods/search", params={"q": "iaurt"}, headers=auth_headers)
    day = client.get(
        "/entries", params={"date": entry["eaten_on"]}, headers=auth_headers
    ).json()

    own = [result for result in found.json() if result["origin"] == "own"]
    assert food["barcode"] == listed[0]["barcode"] == recent[0]["barcode"] == EAN13
    for shown in (food, entry, listed[0], recent[0], own[0], day[0]):
        assert shown["source"] == CREDIT


@pytest.mark.parametrize("code", [UPCA, "0" + UPCA, "00" + UPCA])
def test_every_form_of_a_code_names_the_same_product(
    client: TestClient, auth_headers: Headers, session: Session, code: str
) -> None:
    session.add(OffProduct(gtin="00" + UPCA, fetched_at=datetime.now(UTC)))
    session.commit()

    response = client.post(
        "/foods", json={**YOGURT, "barcode": code}, headers=auth_headers
    )

    assert response.json()["barcode"] == "0" + UPCA  # as GET /barcode answers it
    assert session.scalar(select(Food.off_gtin)) == "00" + UPCA


def test_a_product_open_food_facts_lacks_cannot_be_credited(
    client: TestClient, auth_headers: Headers
) -> None:
    created = client.post(
        "/foods", json={**YOGURT, "barcode": UNKNOWN}, headers=auth_headers
    )

    assert created.status_code == 404
    assert created.json()["code"] == "product_not_found"
    assert client.get("/foods", headers=auth_headers).json() == []


@pytest.mark.parametrize(
    ("code", "error"),
    [
        ("5901234123458", "invalid_barcode"),
        ("", "invalid_barcode"),
        ("../../admin", "invalid_barcode"),
        (5901234123457, "validation_error"),
    ],
)
def test_an_invalid_barcode_is_refused(
    client: TestClient, auth_headers: Headers, code: Any, error: str
) -> None:
    response = client.post(
        "/foods", json={**YOGURT, "barcode": code}, headers=auth_headers
    )

    assert response.status_code == 422
    assert response.json()["code"] == error


def test_a_taken_name_is_a_conflict_with_a_barcode_too(
    client: TestClient, auth_headers: Headers
) -> None:
    save_scanned(client, auth_headers)

    again = client.post(
        "/foods", json={**YOGURT, "barcode": EAN13}, headers=auth_headers
    )

    assert again.status_code == 409
    assert again.json()["code"] == "food_name_taken"


def test_saving_needs_a_login(client: TestClient) -> None:
    response = client.post("/foods", json={**YOGURT, "barcode": EAN13})

    assert response.status_code == 401


def test_with_the_flag_off_foods_work_and_keep_their_credit(
    client: TestClient, auth_headers: Headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    scanned = save_scanned(client, auth_headers)
    monkeypatch.setattr(settings, "barcode_enabled", False)

    typed = client.post(
        "/foods", json={**YOGURT, "name": "Typed"}, headers=auth_headers
    )
    listed = client.get("/foods", headers=auth_headers).json()

    assert typed.status_code == 201
    assert typed.json()["barcode"] is None and typed.json()["source"] is None
    assert {food["id"]: food["source"] for food in listed} == {
        scanned["id"]: CREDIT,
        typed.json()["id"]: None,
    }


# Editing


@pytest.mark.parametrize("sent", [{}, {"barcode": EAN13}])
def test_an_edit_keeps_the_credit(
    client: TestClient, auth_headers: Headers, sent: dict[str, Any]
) -> None:
    food = save_scanned(client, auth_headers)
    changed = {**YOGURT, "name": "Yogurt", "protein_per_100g": 9, **sent}

    edited = client.put(f"/foods/{food['id']}", json=changed, headers=auth_headers)

    assert edited.status_code == 200
    assert edited.json()["protein_per_100g"] == 9
    assert edited.json()["source"] == CREDIT


def test_the_credit_outlives_the_cached_product(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = save_scanned(client, auth_headers)
    # Refreshed with another value, then dropped by Open Food Facts
    session.execute(update(OffProduct).values(calories_per_100g=99))
    session.commit()
    refreshed = client.get("/foods", headers=auth_headers).json()
    session.execute(delete(OffProduct))
    session.commit()

    # A client that sends back the barcode it was given
    edited = client.put(
        f"/foods/{food['id']}",
        json={**YOGURT, "name": "Yogurt", "barcode": food["barcode"]},
        headers=auth_headers,
    )

    assert refreshed[0]["source"] == CREDIT
    assert edited.status_code == 200, edited.text
    assert edited.json()["source"] == CREDIT


def test_null_removes_a_wrong_barcode_from_a_logged_food(
    client: TestClient, auth_headers: Headers
) -> None:
    food = save_scanned(client, auth_headers)
    entry = log(client, auth_headers, food["id"], 150)

    edited = client.put(
        f"/foods/{food['id']}", json={**YOGURT, "barcode": None}, headers=auth_headers
    )
    day = client.get(
        "/entries", params={"date": entry["eaten_on"]}, headers=auth_headers
    ).json()

    assert edited.status_code == 200
    assert edited.json()["barcode"] is None and edited.json()["source"] is None
    assert day[0]["source"] is None
    assert look_up(client, auth_headers, EAN13).json()["own_food"] is None


def test_a_typed_food_can_take_a_scanned_products_values(
    client: TestClient, auth_headers: Headers
) -> None:
    typed = client.post("/foods", json=YOGURT, headers=auth_headers).json()
    path = f"/foods/{typed['id']}"
    changed = {**YOGURT, "name": "Changed", "barcode": UNKNOWN}

    unknown = client.put(path, json=changed, headers=auth_headers)
    unchanged = client.get("/foods", headers=auth_headers).json()
    updated = client.put(path, json={**YOGURT, "barcode": EAN13}, headers=auth_headers)

    assert (unknown.status_code, unknown.json()["code"]) == (404, "product_not_found")
    assert unchanged == [typed]
    assert updated.json()["source"] == CREDIT


def test_another_users_food_cannot_be_given_a_barcode(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
) -> None:
    typed = client.post("/foods", json=YOGURT, headers=auth_headers).json()
    look_up(client, other_auth_headers, EAN13)

    response = client.put(
        f"/foods/{typed['id']}",
        json={**YOGURT, "barcode": EAN13},
        headers=other_auth_headers,
    )

    assert response.status_code == 404
    assert response.json()["code"] == "food_not_found"
    assert session.scalar(select(Food.off_gtin)) is None


# The lookup behind a barcode the cache lacks


def test_saving_asks_open_food_facts_as_a_lookup_does(
    client: TestClient,
    auth_headers: Headers,
    off: list[str],  # noqa: F811
) -> None:
    created = client.post(
        "/foods", json={**YOGURT, "barcode": EAN13}, headers=auth_headers
    )

    assert created.status_code == 201
    assert created.json()["source"] == CREDIT
    assert off == [EAN13]


def test_a_failed_lookup_saves_the_food_without_the_barcode(
    client: TestClient, auth_headers: Headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    working = barcode.fetch_off

    def down(code: str) -> None:
        raise barcode.OffUnavailable("timeout")

    monkeypatch.setattr(barcode, "fetch_off", down)
    body = {**YOGURT, "barcode": EAN13}

    created = client.post("/foods", json=body, headers=auth_headers)
    path = f"/foods/{created.json()['id']}"
    edited = client.put(path, json={**body, "name": "Yogurt"}, headers=auth_headers)
    monkeypatch.setattr(barcode, "fetch_off", working)
    retried = client.put(path, json={**body, "name": "Yogurt"}, headers=auth_headers)

    assert (created.status_code, edited.status_code) == (201, 200)
    assert created.json()["source"] is None
    assert edited.json()["name"] == "Yogurt" and edited.json()["source"] is None
    assert retried.json()["source"] == CREDIT


def test_a_failed_lookup_keeps_the_barcode_the_food_has(
    client: TestClient, auth_headers: Headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    food = save_scanned(client, auth_headers)
    monkeypatch.setattr(barcode, "toward_off", barcode.PerMinute(0))

    edited = client.put(
        f"/foods/{food['id']}", json={**YOGURT, "barcode": UPCA}, headers=auth_headers
    )

    assert edited.status_code == 200
    assert edited.json()["source"] == CREDIT


def test_saving_counts_against_the_users_lookups(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    look_up(client, other_auth_headers, EAN13)
    monkeypatch.setattr(barcode, "per_user", barcode.PerMinute(1))

    # A product in the cache counts too, or saving would tell what is there
    saved = [
        client.post(
            "/foods",
            json={**YOGURT, "name": name, "barcode": EAN13},
            headers=auth_headers,
        )
        for name in ("One", "Two")
    ]

    assert [food.status_code for food in saved] == [201, 201]
    assert [food.json()["source"] for food in saved] == [CREDIT, None]
    assert look_up(client, auth_headers, EAN13).status_code == 429


def test_with_the_flag_off_a_new_barcode_is_an_unknown_field(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    off: list[str],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    look_up(client, other_auth_headers, EAN13)
    monkeypatch.setattr(settings, "barcode_enabled", False)

    answers = [
        client.post("/foods", json={**YOGURT, "barcode": code}, headers=auth_headers)
        for code in (EAN13, UNKNOWN)
    ]

    # The same answer whether or not somebody scanned the product
    for answer, code in zip(answers, (EAN13, UNKNOWN), strict=True):
        assert answer.status_code == 422
        assert answer.json() == {
            "detail": [
                {
                    "type": "extra_forbidden",
                    "loc": ["body", "barcode"],
                    "msg": "Extra inputs are not permitted",
                    "input": code,
                }
            ],
            "code": "validation_error",
        }
    assert off == [EAN13]


def test_with_the_flag_off_a_food_keeps_or_loses_its_own_barcode(
    client: TestClient, auth_headers: Headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    food = save_scanned(client, auth_headers)
    path = f"/foods/{food['id']}"
    monkeypatch.setattr(settings, "barcode_enabled", False)

    kept = client.put(path, json={**YOGURT, "barcode": EAN13}, headers=auth_headers)
    removed = client.put(path, json={**YOGURT, "barcode": None}, headers=auth_headers)

    assert kept.json()["source"] == CREDIT
    assert removed.status_code == 200 and removed.json()["source"] is None


def test_an_edit_holds_no_connection_during_the_lookup(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    request_sessions: list[Session],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    food = client.post("/foods", json=YOGURT, headers=auth_headers).json()
    during: list[bool] = []

    def deleted_meanwhile(code: str) -> dict[str, Any]:
        during.append(request_sessions[-1].in_transaction())
        session.execute(delete(Food))
        session.commit()
        return {"product_name": "Iaurt"}

    monkeypatch.setattr(barcode, "fetch_off", deleted_meanwhile)

    edited = client.put(
        f"/foods/{food['id']}", json={**YOGURT, "barcode": EAN13}, headers=auth_headers
    )

    assert during == [False]
    assert edited.status_code == 404
    assert edited.json()["code"] == "food_not_found"


# Looking up again


def test_a_lookup_offers_the_users_own_food_of_the_product(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    save_scanned(client, auth_headers)
    newest = save_scanned(client, auth_headers, name="Yogurt")

    mine = look_up(client, auth_headers, EAN13).json()
    theirs = look_up(client, other_auth_headers, EAN13).json()

    assert mine["own_food"] == {"id": newest["id"], "name": "Yogurt"}
    assert theirs["own_food"] is None


def test_a_stale_answer_offers_it_too(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    food = save_scanned(client, auth_headers)
    long_ago = datetime.now(UTC) - timedelta(days=40)
    session.execute(update(OffProduct).values(fetched_at=long_ago))
    session.commit()

    def down(code: str) -> None:
        raise barcode.OffUnavailable("timeout")

    monkeypatch.setattr(barcode, "fetch_off", down)

    body = look_up(client, auth_headers, EAN13).json()

    assert body["stale"] is True
    assert body["own_food"] == {"id": food["id"], "name": food["name"]}


# Export and deletion


def test_the_export_has_the_barcode_and_deletion_removes_it(
    client: TestClient, session: Session
) -> None:
    headers = register_and_login(client, "scanner@example.com")
    save_scanned(client, headers)

    data = exported(client, headers)
    deleted = delete_account(client, headers)

    assert [food["off_gtin"] for food in data["foods"]] == [GTIN]
    assert deleted.status_code == 204
    assert session.scalars(select(Food)).all() == []
    # The cached product names no one, and stays
    assert session.scalars(select(OffProduct.gtin)).all() == [GTIN]
