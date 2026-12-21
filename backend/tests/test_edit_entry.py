from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.entries import MAX_ENTRIES_PER_MEAL
from app.models import MealEntry
from tests.test_entries import create_entry, create_food, list_entries
from tests.test_meal_entry_cap import fill, user_id
from tests.test_quick_entries import quick_add, summary


def edit(
    client: TestClient, headers: dict[str, str], entry_id: int, **body: Any
) -> Any:
    return client.put(f"/entries/{entry_id}", json=body, headers=headers)


def test_edit_entry_changes_grams_and_meal(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    food_id = create_food(client, auth_headers)
    entry = create_entry(client, auth_headers, food_id)

    response = edit(client, auth_headers, entry["id"], grams=300, meal_type="dinner")

    assert response.status_code == 200
    # Rice, 300 g: twice the 150 g of create_entry
    assert response.json() == {
        **entry,
        "meal_type": "dinner",
        "grams": 300,
        "calories": 390.0,
        "protein": 7.8,
        "carbs": 84.0,
        "fat": 1.0,
    }
    assert list_entries(client, auth_headers) == [response.json()]


def test_edited_entry_counts_with_its_new_values_in_the_summary(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    food_id = create_food(client, auth_headers)
    entry = create_entry(client, auth_headers, food_id, meal_type="lunch")

    edit(client, auth_headers, entry["id"], grams=50, meal_type="snack")

    totals = summary(client, auth_headers)
    assert totals["meals"]["lunch"]["calories"] == 0
    assert totals["meals"]["snack"]["calories"] == 65.0
    assert totals["totals"]["calories"] == 65.0


def test_edit_entry_keeps_its_food_and_day(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    food_id = create_food(client, auth_headers)
    other_food_id = client.post(
        "/foods",
        json={
            "name": "Oats",
            "calories_per_100g": 389,
            "protein_per_100g": 16.9,
            "carbs_per_100g": 66.3,
            "fat_per_100g": 6.9,
        },
        headers=auth_headers,
    ).json()["id"]
    entry = create_entry(client, auth_headers, food_id)

    response = edit(
        client,
        auth_headers,
        entry["id"],
        grams=150,
        meal_type="breakfast",
        food_id=other_food_id,
        eaten_on="2026-10-30",
    )

    assert response.status_code == 200
    assert response.json() == entry
    assert list_entries(client, auth_headers) == [entry]


@pytest.mark.parametrize(
    "body",
    [
        {"grams": 0, "meal_type": "lunch"},
        {"grams": -10, "meal_type": "lunch"},
        {"grams": 5001, "meal_type": "lunch"},
        {"grams": "a lot", "meal_type": "lunch"},
        {"grams": 100, "meal_type": "brunch"},
        {"grams": 100},
        {"meal_type": "lunch"},
        {},
    ],
)
def test_edit_entry_rejects_invalid_values(
    client: TestClient, auth_headers: dict[str, str], body: dict[str, Any]
) -> None:
    entry = create_entry(client, auth_headers, create_food(client, auth_headers))

    response = edit(client, auth_headers, entry["id"], **body)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert list_entries(client, auth_headers) == [entry]


def test_edit_unknown_entry_returns_404(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = edit(client, auth_headers, 999, grams=100, meal_type="lunch")

    assert response.status_code == 404
    assert response.json() == {"detail": "Entry not found", "code": "entry_not_found"}


@pytest.mark.parametrize("entry_id", [0, -1, 2**31])
def test_edit_out_of_range_entry_id_returns_422(
    client: TestClient, auth_headers: dict[str, str], entry_id: int
) -> None:
    response = edit(client, auth_headers, entry_id, grams=100, meal_type="lunch")

    assert response.status_code == 422


def test_user_cannot_edit_another_users_entry(
    client: TestClient,
    auth_headers: dict[str, str],
    other_auth_headers: dict[str, str],
) -> None:
    entry = create_entry(client, auth_headers, create_food(client, auth_headers))

    response = edit(client, other_auth_headers, entry["id"], grams=1, meal_type="snack")

    assert response.status_code == 404
    assert response.json()["code"] == "entry_not_found"
    assert list_entries(client, auth_headers) == [entry]


def test_edit_entry_does_not_reach_a_quick_entry(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    quick = quick_add(client, auth_headers)

    response = edit(client, auth_headers, quick["id"], grams=100, meal_type="snack")

    assert response.status_code == 404
    assert list_entries(client, auth_headers) == [quick]


def test_edit_entry_with_a_quick_entrys_id_changes_only_the_food_entry(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    # The first of each kind both get id 1
    food_entry = create_entry(client, auth_headers, create_food(client, auth_headers))
    quick = quick_add(client, auth_headers, meal_type="lunch")
    assert food_entry["id"] == quick["id"]

    response = edit(
        client, auth_headers, food_entry["id"], grams=300, meal_type="lunch"
    )

    assert response.status_code == 200
    assert response.json()["quick"] is False
    entries = {e["quick"]: e for e in list_entries(client, auth_headers)}
    assert entries[True] == quick
    assert entries[False]["grams"] == 300


def test_moving_an_entry_to_a_full_meal_is_refused(
    client: TestClient, auth_headers: dict[str, str], session: Session
) -> None:
    food_id = create_food(client, auth_headers)
    entry = create_entry(client, auth_headers, food_id)
    fill(session, user_id(client, auth_headers), food_id, "lunch", food=60, quick=40)

    response = edit(client, auth_headers, entry["id"], grams=150, meal_type="lunch")

    assert response.status_code == 409
    assert response.json()["code"] == "meal_full"
    breakfast = [
        e for e in list_entries(client, auth_headers) if e["meal_type"] == "breakfast"
    ]
    assert breakfast == [entry]


def test_moving_an_entry_into_a_meal_with_one_place_left_is_accepted(
    client: TestClient, auth_headers: dict[str, str], session: Session
) -> None:
    food_id = create_food(client, auth_headers)
    entry = create_entry(client, auth_headers, food_id)
    uid = user_id(client, auth_headers)
    fill(session, uid, food_id, "lunch", food=59, quick=MAX_ENTRIES_PER_MEAL - 60)

    response = edit(client, auth_headers, entry["id"], grams=150, meal_type="lunch")

    assert response.status_code == 200
    assert response.json()["meal_type"] == "lunch"
    lunch = [e for e in list_entries(client, auth_headers) if e["meal_type"] == "lunch"]
    assert len(lunch) == MAX_ENTRIES_PER_MEAL


def test_an_entry_deleted_while_it_is_edited_is_404(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    entry = create_entry(client, auth_headers, create_food(client, auth_headers))

    def deleted_meanwhile(session: Session, *_: Any) -> None:
        # Another request's DELETE, committed after the PUT loaded the entry
        # and before it writes: the UPDATE finds no row
        session.execute(
            delete(MealEntry)
            .where(MealEntry.id == entry["id"])
            .execution_options(synchronize_session=False)
        )

    monkeypatch.setattr("app.entries.check_room", deleted_meanwhile)

    response = edit(client, auth_headers, entry["id"], grams=150, meal_type="lunch")

    assert response.status_code == 404
    assert response.json()["code"] == "entry_not_found"


def test_an_entry_in_a_full_meal_can_still_change_its_grams(
    client: TestClient, auth_headers: dict[str, str], session: Session
) -> None:
    food_id = create_food(client, auth_headers)
    entry = create_entry(client, auth_headers, food_id, meal_type="lunch")
    uid = user_id(client, auth_headers)
    fill(session, uid, food_id, "lunch", food=MAX_ENTRIES_PER_MEAL - 1)

    response = edit(client, auth_headers, entry["id"], grams=200, meal_type="lunch")

    assert response.status_code == 200
    assert response.json()["grams"] == 200


def test_edit_entry_requires_authentication(client: TestClient) -> None:
    response = client.put("/entries/1", json={"grams": 100, "meal_type": "lunch"})

    assert response.status_code == 401
