"""Saved meals (app/saved_meals.py)."""

import json
import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.entries import MAX_ENTRIES_PER_MEAL
from app.models import (
    CatalogFood,
    CatalogSource,
    Food,
    MealEntry,
    QuickEntry,
    SavedMeal,
    SavedMealFood,
    SavedMealLog,
    SavedMealQuickItem,
)
from app.saved_meals import MAX_SAVED_MEALS
from app.schemas import MAX_ITEMS_PER_SAVED_MEAL
from tests.test_copy_meal import EGGS, create_food
from tests.test_delete_account import PASSWORD
from tests.test_entries import DAY as FILLED_DAY
from tests.test_entries import RICE, create_entry, list_entries
from tests.test_meal_entry_cap import fill, user_id
from tests.test_quick_entries import quick_add
from tests.test_workouts import count_queries

Headers = dict[str, str]
DAY = "2026-12-21"
NEXT_DAY = "2026-12-22"
COFFEE = {"name": "Coffee", "calories": 40, "protein": 2, "carbs": 4, "fat": 1.5}
TARGET = {"eaten_on": NEXT_DAY, "meal_type": "breakfast"}


@pytest.fixture
def rice(client: TestClient, auth_headers: Headers) -> int:
    return create_food(client, auth_headers, RICE)


@pytest.fixture
def eggs(client: TestClient, auth_headers: Headers) -> int:
    return create_food(client, auth_headers, EGGS)


def body(*food_ids: int, **overrides: Any) -> dict[str, Any]:
    return {
        "name": "My breakfast",
        "foods": [{"food_id": food_id, "grams": 100} for food_id in food_ids],
        "quick_items": [],
        **overrides,
    }


def save(client: TestClient, headers: Headers, data: dict[str, Any]) -> dict[str, Any]:
    response = client.post("/saved-meals", json=data, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def log(
    client: TestClient,
    headers: Headers,
    meal_id: int,
    key: str | None = None,
    **overrides: Any,
) -> Any:
    extra = {} if key is None else {"Idempotency-Key": key}
    return client.post(
        f"/saved-meals/{meal_id}/log",
        json={**TARGET, **overrides},
        headers=headers | extra,
    )


def count(session: Session, *models: type) -> int:
    return sum(
        session.scalar(select(func.count()).select_from(model)) or 0 for model in models
    )


def code(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["code"]


# Creating, listing, changing


def test_a_saved_meal_shows_its_items_and_their_total(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    data = body(rice, eggs, name="  My breakfast ", quick_items=[COFFEE])

    created = save(client, auth_headers, data)

    assert created["name"] == "My breakfast"
    assert [
        (item["food_id"], item["food_name"], item["grams"], item["quick"])
        for item in created["items"]
    ] == [
        (rice, RICE["name"], 100, False),
        (eggs, EGGS["name"], 100, False),
        (None, "Coffee", None, True),
    ]
    calories = RICE["calories_per_100g"] + EGGS["calories_per_100g"] + 40
    assert created["totals"]["calories"] == pytest.approx(calories)
    path = f"/saved-meals/{created['id']}"
    assert client.get(path, headers=auth_headers).json() == created
    assert client.get("/saved-meals", headers=auth_headers).json() == [created]


def test_saved_meals_are_listed_by_name(
    client: TestClient, auth_headers: Headers, rice: int
) -> None:
    for name in ("snack", "Breakfast", "lunch"):
        save(client, auth_headers, body(rice, name=name))

    listed = client.get("/saved-meals", headers=auth_headers).json()

    assert [meal["name"] for meal in listed] == ["Breakfast", "lunch", "snack"]


def test_listing_takes_as_many_queries_for_many_meals_as_for_one(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    save(client, auth_headers, body(rice, name="One"))
    with count_queries() as one:
        client.get("/saved-meals", headers=auth_headers)
    for name in ("Two", "Three", "Four"):
        save(client, auth_headers, body(rice, eggs, name=name, quick_items=[COFFEE]))

    with count_queries() as many:
        client.get("/saved-meals", headers=auth_headers)

    assert len(many) == len(one)


def test_save_a_logged_breakfast_with_its_quick_entries(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    create_entry(client, auth_headers, rice, eaten_on=DAY, meal_type="breakfast")
    create_entry(client, auth_headers, eggs, eaten_on=DAY, meal_type="breakfast")
    quick_add(client, auth_headers, eaten_on=DAY, meal_type="breakfast", name="Coffee")
    create_entry(client, auth_headers, rice, eaten_on=DAY, meal_type="lunch")
    logged = list_entries(client, auth_headers, DAY)[:3]

    response = client.post(
        "/saved-meals/from-meal",
        json={"name": "Mine", "from_day": DAY, "from_meal": "breakfast"},
        headers=auth_headers,
    )

    assert response.status_code == 201
    not_on_items = {"id", "eaten_on", "meal_type"}
    assert response.json()["items"] == [
        {k: v for k, v in entry.items() if k not in not_on_items} for entry in logged
    ]


def test_an_amount_counted_in_portions_stays_so(
    client: TestClient, auth_headers: Headers, eggs: int
) -> None:
    portion = {"count": 2, "name": "egg", "name_plural": "eggs"}
    entry = {"food_id": eggs, "grams": 100, "portion": portion}
    client.post(
        "/entries",
        json={**entry, "eaten_on": "2026-12-20", "meal_type": "breakfast"},
        headers=auth_headers,
    )

    saved = client.post(
        "/saved-meals/from-meal",
        json={
            "name": "Eggs",
            "from_day": "2026-12-20",
            "from_meal": "breakfast",
        },
        headers=auth_headers,
    ).json()
    listed = save(client, auth_headers, {"name": "By hand", "foods": [entry]})
    logged = client.post(
        f"/saved-meals/{saved['id']}/log",
        json={"eaten_on": "2026-12-21", "meal_type": "breakfast"},
        headers=auth_headers,
    ).json()

    for item in (saved["items"][0], listed["items"][0], logged[0]):
        assert (item["grams"], item["portion"]["count"]) == (100, 2)
        assert item["portion"]["name_plural"] == "eggs"


def test_an_empty_meal_cannot_be_saved(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    response = client.post(
        "/saved-meals/from-meal",
        json={"name": "Mine", "from_day": DAY, "from_meal": "breakfast"},
        headers=auth_headers,
    )

    assert code(response) == (409, "meal_empty")
    assert count(session, SavedMeal) == 0


def test_put_renames_and_replaces_the_items(
    client: TestClient, auth_headers: Headers, session: Session, rice: int, eggs: int
) -> None:
    created = save(client, auth_headers, body(rice, quick_items=[COFFEE]))
    path = f"/saved-meals/{created['id']}"
    new = {
        "name": "MY BREAKFAST",  # only its own case changes: not a conflict
        "foods": [{"food_id": eggs, "grams": 120}, {"food_id": rice, "grams": 50}],
    }

    response = client.put(path, json=new, headers=auth_headers)

    assert response.status_code == 200
    changed = response.json()
    assert (changed["id"], changed["name"]) == (created["id"], "MY BREAKFAST")
    assert [(i["food_id"], i["grams"]) for i in changed["items"]] == [
        (eggs, 120),
        (rice, 50),
    ]
    assert client.get(path, headers=auth_headers).json() == changed
    assert count(session, SavedMealFood) == 2
    assert count(session, SavedMealQuickItem) == 0


def test_a_quick_item_sent_back_as_it_was_read_keeps_its_amounts(
    client: TestClient, auth_headers: Headers, rice: int
) -> None:
    bar = {"name": "Bar", "calories": 201.25, "protein": 7.15, "carbs": 12.34, "fat": 0}
    created = save(client, auth_headers, body(rice, quick_items=[bar]))
    read = created["items"][1]
    sent_back = {field: read[field] for field in ("calories", "protein", "carbs")}
    data = body(rice, name="Renamed", quick_items=[{**bar, **sent_back}])

    response = client.put(
        f"/saved-meals/{created['id']}", json=data, headers=auth_headers
    )

    assert response.status_code == 200, response.text
    item = response.json()["items"][1]
    assert {field: item[field] for field in sent_back} == {
        "calories": 201.25,
        "protein": 7.15,
        "carbs": 12.34,
    }


def test_a_name_is_taken_whatever_its_case(
    client: TestClient, auth_headers: Headers, rice: int
) -> None:
    save(client, auth_headers, body(rice))
    other = save(client, auth_headers, body(rice, name="Lunch"))
    taken = body(rice, name="my BREAKFAST")
    create_entry(client, auth_headers, rice, eaten_on=DAY, meal_type="snack")

    responses = [
        client.post("/saved-meals", json=taken, headers=auth_headers),
        client.put(f"/saved-meals/{other['id']}", json=taken, headers=auth_headers),
        client.post(
            "/saved-meals/from-meal",
            json={"name": taken["name"], "from_day": DAY, "from_meal": "snack"},
            headers=auth_headers,
        ),
    ]

    assert [code(r) for r in responses] == [(409, "saved_meal_name_taken")] * 3
    listed = client.get("/saved-meals", headers=auth_headers).json()
    assert [meal["name"] for meal in listed] == ["Lunch", "My breakfast"]


@pytest.mark.parametrize(
    "overrides",
    [
        {"name": "  "},
        {"name": "x" * 101},
        {"foods": []},
        {"foods": [{"food_id": 1, "grams": 0}]},
        {"foods": [{"food_id": 1, "grams": 5001}]},
        {"foods": [{"food_id": 2**31, "grams": 1}]},
        {"foods": [{"food_id": 1, "grams": 1}] * (MAX_ITEMS_PER_SAVED_MEAL + 1)},
        {
            "foods": [{"food_id": 1, "grams": 1}] * MAX_ITEMS_PER_SAVED_MEAL,
            "quick_items": [COFFEE],
        },
        {"quick_items": [{"calories": 40}]},
        {"quick_items": [COFFEE | {"calories": 5001}]},
        {"quick_items": [COFFEE | {"fat": -1}]},
    ],
)
def test_invalid_meals_are_refused(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    rice: int,
    overrides: dict[str, Any],
) -> None:
    response = client.post(
        "/saved-meals", json=body(rice, **overrides), headers=auth_headers
    )

    assert code(response) == (422, "validation_error")
    assert count(session, SavedMeal) == 0


def test_any_full_meal_can_be_saved_and_logged() -> None:
    assert MAX_ITEMS_PER_SAVED_MEAL == MAX_ENTRIES_PER_MEAL


def test_there_is_a_limit_on_saved_meals_per_user(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
    rice: int,
) -> None:
    uid = user_id(client, auth_headers)
    session.add_all(
        SavedMeal(user_id=uid, name=f"Meal {n}") for n in range(MAX_SAVED_MEALS)
    )
    session.commit()
    create_entry(client, auth_headers, rice, eaten_on=DAY, meal_type="snack")

    refused = [
        client.post("/saved-meals", json=body(rice), headers=auth_headers),
        client.post(
            "/saved-meals/from-meal",
            json={"name": "One more", "from_day": DAY, "from_meal": "snack"},
            headers=auth_headers,
        ),
    ]

    assert [code(r) for r in refused] == [(409, "too_many_saved_meals")] * 2
    assert refused[0].json()["detail"] == "At most 50 saved meals"
    save(client, other_auth_headers, body(quick_items=[COFFEE]))


# Logging


def test_logging_adds_every_item_as_a_copied_meal_would(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    meal = save(client, auth_headers, body(rice, eggs, quick_items=[COFFEE]))

    response = log(client, auth_headers, meal["id"])

    assert response.status_code == 201
    entries = response.json()
    assert [{k: v for k, v in entry.items() if k != "id"} for entry in entries] == [
        {**item, **TARGET} for item in meal["items"]
    ]
    assert list_entries(client, auth_headers, NEXT_DAY) == entries


def test_changing_or_deleting_a_saved_meal_never_changes_what_was_logged(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    meal = save(client, auth_headers, body(rice, quick_items=[COFFEE]))
    entries = log(client, auth_headers, meal["id"], str(uuid.uuid4())).json()
    path = f"/saved-meals/{meal['id']}"

    client.put(path, json=body(eggs, name="Other"), headers=auth_headers)
    after_change = list_entries(client, auth_headers, NEXT_DAY)
    deleted = client.delete(path, headers=auth_headers)

    assert deleted.status_code == 204
    assert code(client.get(path, headers=auth_headers)) == (404, "saved_meal_not_found")
    assert after_change == entries
    assert list_entries(client, auth_headers, NEXT_DAY) == entries


def test_a_meal_without_room_for_all_of_it_gets_none(
    client: TestClient, auth_headers: Headers, session: Session, rice: int, eggs: int
) -> None:
    meal = save(client, auth_headers, body(rice, eggs, quick_items=[COFFEE]))
    uid = user_id(client, auth_headers)
    fill(session, uid, rice, "breakfast", food=MAX_ENTRIES_PER_MEAL - 2)
    before = count(session, MealEntry, QuickEntry)
    key = str(uuid.uuid4())

    response = log(client, auth_headers, meal["id"], key, eaten_on=FILLED_DAY)

    assert code(response) == (409, "meal_full")
    assert count(session, MealEntry, QuickEntry) == before
    # The key is still free: the same request may go once there is room
    assert count(session, SavedMealLog) == 0


# Logging twice


def test_the_same_request_sent_again_returns_the_first_entries(
    client: TestClient, auth_headers: Headers, session: Session, rice: int
) -> None:
    meal = save(client, auth_headers, body(rice, quick_items=[COFFEE]))
    key = str(uuid.uuid4())

    first = log(client, auth_headers, meal["id"], key)
    again = log(client, auth_headers, meal["id"], key)

    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json() == first.json()
    assert count(session, MealEntry, QuickEntry) == 2


def test_without_a_key_logging_twice_logs_twice(
    client: TestClient, auth_headers: Headers, session: Session, rice: int
) -> None:
    meal = save(client, auth_headers, body(rice))

    statuses = [log(client, auth_headers, meal["id"]).status_code for _ in range(2)]

    assert statuses == [201, 201]
    assert count(session, MealEntry) == 2
    assert count(session, SavedMealLog) == 0


@pytest.mark.parametrize(
    "change", [{"eaten_on": DAY}, {"meal_type": "lunch"}, {"meal": "other"}]
)
def test_the_same_key_for_another_request_is_a_conflict(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    rice: int,
    change: dict[str, Any],
) -> None:
    meal = save(client, auth_headers, body(rice))
    other = save(client, auth_headers, body(rice, name="Other"))
    key = str(uuid.uuid4())
    log(client, auth_headers, meal["id"], key)
    meal_id = other["id"] if change.pop("meal", None) else meal["id"]

    response = log(client, auth_headers, meal_id, key, **change)

    assert code(response) == (409, "idempotency_key_reused")
    assert count(session, MealEntry) == 1


def test_a_replay_returns_what_is_left_after_edits_and_deletions(
    client: TestClient, auth_headers: Headers, session: Session, rice: int, eggs: int
) -> None:
    meal = save(client, auth_headers, body(rice, eggs, quick_items=[COFFEE]))
    key = str(uuid.uuid4())
    first, second, quick = log(client, auth_headers, meal["id"], key).json()
    edited = client.put(
        f"/entries/{second['id']}",
        json={"grams": 70, "meal_type": "lunch"},
        headers=auth_headers,
    ).json()
    client.delete(f"/entries/{first['id']}", headers=auth_headers)
    client.delete(f"/saved-meals/{meal['id']}", headers=auth_headers)

    again = log(client, auth_headers, meal["id"], key)

    # Nothing comes back that the user deleted, the saved meal included
    assert again.status_code == 200
    assert again.json() == [edited, quick]
    assert count(session, MealEntry, QuickEntry) == 2


@pytest.mark.parametrize("key", ["not-a-uuid", ""])
def test_a_key_that_is_not_a_uuid_is_refused(
    client: TestClient, auth_headers: Headers, session: Session, rice: int, key: str
) -> None:
    meal = save(client, auth_headers, body(rice))

    response = log(client, auth_headers, meal["id"], key)

    assert code(response) == (422, "invalid_idempotency_key")
    assert count(session, MealEntry) == 0


def test_keys_belong_to_their_user(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
) -> None:
    key = str(uuid.uuid4())
    mine = save(client, auth_headers, body(quick_items=[COFFEE]))
    theirs = save(client, other_auth_headers, body(quick_items=[COFFEE]))

    statuses = [
        log(client, auth_headers, mine["id"], key).status_code,
        log(client, other_auth_headers, theirs["id"], key).status_code,
    ]

    assert statuses == [201, 201]
    assert count(session, QuickEntry) == 2


# What happens to its foods


def test_a_saved_meal_follows_the_edits_of_its_foods(
    client: TestClient, auth_headers: Headers, rice: int
) -> None:
    meal = save(client, auth_headers, body(rice))
    client.put(
        f"/foods/{rice}",
        json=RICE | {"name": "Brown rice", "calories_per_100g": 111},
        headers=auth_headers,
    )

    (listed,) = client.get("/saved-meals", headers=auth_headers).json()
    (entry,) = log(client, auth_headers, meal["id"]).json()

    for shown in (listed["items"][0], entry):
        assert (shown["food_name"], shown["calories"]) == ("Brown rice", 111)


def test_a_food_in_a_saved_meal_cannot_be_deleted_until_it_is_taken_out(
    client: TestClient, auth_headers: Headers, rice: int, eggs: int
) -> None:
    meal = save(client, auth_headers, body(rice, eggs))
    path = f"/saved-meals/{meal['id']}"

    refused = client.delete(f"/foods/{rice}", headers=auth_headers)
    unchanged = client.get(path, headers=auth_headers).json()
    client.put(path, json=body(eggs), headers=auth_headers)
    accepted = client.delete(f"/foods/{rice}", headers=auth_headers)

    assert code(refused) == (409, "food_in_saved_meal")
    assert unchanged == meal
    assert accepted.status_code == 204


def test_a_food_in_the_diary_too_says_so(
    client: TestClient, auth_headers: Headers, rice: int
) -> None:
    # Changing the saved meal would not help: the diary keeps the food
    meal = save(client, auth_headers, body(rice))
    log(client, auth_headers, meal["id"])

    response = client.delete(f"/foods/{rice}", headers=auth_headers)

    assert code(response) == (409, "food_in_use")


def test_a_catalog_food_goes_in_as_the_users_copy(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    source = CatalogSource(
        key="test",
        name="Test",
        url="https://example.com",
        license="CC0-1.0",
        attribution="Test",
        attribution_required=False,
        share_alike=False,
        version="1",
        estimated=True,
    )
    item = CatalogFood(
        source=source,
        source_ref="1",
        name="Polenta",
        name_ro="Mămăligă",
        search_text="polenta mamaliga",
        calories_per_100g=70,
        protein_per_100g=1.6,
        carbs_per_100g=15,
        fat_per_100g=0.3,
    )
    session.add(item)
    session.commit()
    copy = client.post(
        "/foods/from-catalog", json={"catalog_food_id": item.id}, headers=auth_headers
    ).json()
    meal = save(client, auth_headers, body(copy["id"]))
    # A later import changes the catalog, never what the user has
    item.calories_per_100g = 85
    session.commit()

    (shown,) = client.get("/saved-meals", headers=auth_headers).json()[0]["items"]

    assert meal["items"][0]["estimated"] is True
    assert (shown["catalog_name"], shown["catalog_name_ro"]) == ("Polenta", "Mămăligă")
    assert shown["calories"] == 70


def test_an_open_food_facts_food_keeps_its_credit(
    client: TestClient, auth_headers: Headers, session: Session, rice: int
) -> None:
    # The ODbL asks for it wherever the product's data shows
    food = session.get(Food, rice)
    assert food is not None
    food.off_gtin = "03017620422003"
    session.commit()
    (listed,) = client.get("/foods", headers=auth_headers).json()

    meal = save(client, auth_headers, body(rice, quick_items=[COFFEE]))

    assert listed["source"]["license"] == "ODbL-1.0"
    assert [item["source"] for item in meal["items"]] == [listed["source"], None]


# Who may do what


def test_another_users_food_cannot_go_in(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
    rice: int,
) -> None:
    theirs = save(client, other_auth_headers, body(quick_items=[COFFEE]))

    responses = [
        client.post("/saved-meals", json=body(rice), headers=other_auth_headers),
        client.put(
            f"/saved-meals/{theirs['id']}", json=body(rice), headers=other_auth_headers
        ),
    ]

    assert [code(r) for r in responses] == [(404, "food_not_found")] * 2
    listed = client.get("/saved-meals", headers=other_auth_headers).json()
    assert listed == [theirs]


@pytest.mark.parametrize("owner", ["another user", "nobody"])
def test_a_saved_meal_of_another_user_is_a_404_and_stays_as_it_is(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
    rice: int,
    owner: str,
) -> None:
    meal = save(client, auth_headers, body(rice))
    path = f"/saved-meals/{meal['id'] if owner == 'another user' else 999}"
    change = body(name="Stolen", quick_items=[COFFEE])

    responses = [
        client.get(path, headers=other_auth_headers),
        client.put(path, json=change, headers=other_auth_headers),
        client.delete(path, headers=other_auth_headers),
        client.post(f"{path}/log", json=TARGET, headers=other_auth_headers),
    ]

    assert [code(r) for r in responses] == [(404, "saved_meal_not_found")] * 4
    assert client.get("/saved-meals", headers=other_auth_headers).json() == []
    assert client.get("/saved-meals", headers=auth_headers).json() == [meal]
    assert count(session, MealEntry, QuickEntry) == 0


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/saved-meals"),
        ("POST", "/saved-meals"),
        ("POST", "/saved-meals/from-meal"),
        ("GET", "/saved-meals/1"),
        ("PUT", "/saved-meals/1"),
        ("DELETE", "/saved-meals/1"),
        ("POST", "/saved-meals/1/log"),
    ],
)
def test_saved_meals_need_a_login(client: TestClient, method: str, path: str) -> None:
    assert client.request(method, path).status_code == 401


def test_the_export_holds_the_saved_meals_whole(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers, rice: int
) -> None:
    save(client, other_auth_headers, body(quick_items=[COFFEE], name="Theirs"))
    meal = save(client, auth_headers, body(rice, quick_items=[COFFEE]))
    key = str(uuid.uuid4())
    entry, quick = log(client, auth_headers, meal["id"], key).json()

    response = client.post(
        "/auth/me/export", json={"password": PASSWORD}, headers=auth_headers
    )

    data = json.loads(response.text)
    (saved,) = data["saved_meals"]
    assert (saved["id"], saved["name"]) == (meal["id"], "My breakfast")
    (food,) = data["saved_meal_foods"]
    assert (food["saved_meal_id"], food["food_id"]) == (meal["id"], rice)
    (item,) = data["saved_meal_quick_items"]
    assert (item["saved_meal_id"], item["name"]) == (meal["id"], "Coffee")
    (logged,) = data["saved_meal_logs"]
    assert logged["client_key"] == key
    assert logged["entry_ids"] == [entry["id"]]
    assert logged["quick_entry_ids"] == [quick["id"]]
