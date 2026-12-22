"""Portions: named amounts of catalog foods ("1 egg" = 50 g), and how an
entry's grams were counted ("2 x egg")."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.catalog_import import BadData, import_catalog
from app.models import CatalogFood, MealEntry
from tests.test_catalog import catalog, catalog_food_id  # noqa: F401
from tests.test_catalog_import import data_dir, edit  # noqa: F401
from tests.test_catalog_names import copy_food
from tests.test_foods import create_food

Headers = dict[str, str]
EGG = "171287"  # Egg, whole, raw
DAY = "2026-12-22"
NAMES = {
    "name": "egg",
    "name_plural": "eggs",
    "name_ro": "ou",
    "name_plural_ro": "ouă",
}
ONE_EGG = {"id": None, **NAMES, "grams": 50.0, "estimated": False}
TWO_EGGS = {**NAMES, "count": 2.0}


@pytest.fixture
def eggs(session: Session, catalog: None) -> int:  # noqa: F811
    """The catalog's egg, with one portion of 50 g."""
    item = session.scalars(select(CatalogFood).where(CatalogFood.source_ref == EGG))
    egg = item.one()
    egg.portions = [ONE_EGG]
    session.commit()
    return egg.id


def get(client: TestClient, headers: Headers, path: str, **params: Any) -> Any:
    response = client.get(path, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def log(client: TestClient, headers: Headers, food_id: int, **fields: Any) -> Any:
    body = {"food_id": food_id, "eaten_on": DAY, "meal_type": "lunch", **fields}
    return client.post("/entries", json=body, headers=headers)


# On foods


def test_a_catalog_food_and_its_copy_carry_the_portions(
    client: TestClient, auth_headers: Headers, eggs: int
) -> None:
    query = {"q": "egg, whole, raw"}

    item = get(client, auth_headers, f"/catalog/foods/{eggs}")
    listed = get(client, auth_headers, "/catalog/foods", **query)
    found = get(client, auth_headers, "/foods/search", **query)
    copy = copy_food(client, auth_headers, eggs, "ro")
    own = get(client, auth_headers, "/foods/search", **query)
    log(client, auth_headers, copy["id"], grams=50)
    recent = get(client, auth_headers, "/foods/recent")

    assert item["portions"] == listed[0]["portions"] == [ONE_EGG]
    assert (found[0]["origin"], found[0]["portions"]) == ("catalog", [ONE_EGG])
    assert copy["portions"] == [ONE_EGG]
    assert (own[0]["origin"], own[0]["portions"]) == ("own", [ONE_EGG])
    assert recent[0]["portions"] == [ONE_EGG]


def test_an_edited_copy_keeps_the_portions(
    client: TestClient, auth_headers: Headers, eggs: int
) -> None:
    copy = copy_food(client, auth_headers, eggs)

    edited = client.put(
        f"/foods/{copy['id']}",
        json={**copy, "name": "Ouă de țară"},
        headers=auth_headers,
    )

    assert edited.json()["portions"] == [ONE_EGG]


def test_a_food_typed_by_hand_has_no_portions(
    client: TestClient, auth_headers: Headers
) -> None:
    assert create_food(client, auth_headers)["portions"] == []


# On entries


def test_an_entry_remembers_how_it_was_counted(
    client: TestClient, auth_headers: Headers, eggs: int
) -> None:
    food = copy_food(client, auth_headers, eggs)

    entry = log(client, auth_headers, food["id"], grams=100, portion=TWO_EGGS)

    assert entry.status_code == 201, entry.text
    assert entry.json()["portion"] == TWO_EGGS
    assert entry.json()["grams"] == 100
    assert entry.json()["calories"] == 143.0
    assert get(client, auth_headers, "/entries", date=DAY) == [entry.json()]
    last = get(client, auth_headers, "/foods/recent")[0]["last_logged"]
    assert (last["grams"], last["portion"]) == (100, TWO_EGGS)


def test_nutrition_comes_from_the_grams_alone(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers, calories_per_100g=100)
    absurd = {"name": "slice", "count": 999}

    entry = log(client, auth_headers, food["id"], grams=50, portion=absurd).json()

    assert (entry["grams"], entry["calories"]) == (50, 50)


def test_a_portion_with_one_name_is_enough(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)
    portion = {"name": "  slice ", "count": 1.5}

    entry = log(client, auth_headers, food["id"], grams=48, portion=portion).json()

    assert entry["portion"] == {
        "name": "slice",
        "name_plural": None,
        "name_ro": None,
        "name_plural_ro": None,
        "count": 1.5,
    }


def test_an_entry_in_grams_stores_null(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = create_food(client, auth_headers)

    entry = log(client, auth_headers, food["id"], grams=48).json()

    assert entry["portion"] is None
    # SQL NULL, as in the rows from before the column, not a JSON null
    nulls = select(MealEntry.id).where(MealEntry.portion.is_(None))
    assert list(session.scalars(nulls)) == [entry["id"]]


@pytest.mark.parametrize(
    "portion",
    [
        {"count": 2},
        {"name": "egg"},
        {"name": "egg", "count": 0},
        {"name": "egg", "count": 1001},
        {"name": " ", "count": 1},
        {"name": "x" * 51, "count": 1},
        {"name": "egg", "name_ro": "x" * 51, "count": 1},
    ],
)
def test_a_bad_portion_is_refused(
    client: TestClient, auth_headers: Headers, portion: dict[str, Any]
) -> None:
    food = create_food(client, auth_headers)

    response = log(client, auth_headers, food["id"], grams=100, portion=portion)

    assert response.status_code == 422
    assert get(client, auth_headers, "/entries", date=DAY) == []


def test_editing_an_entry_replaces_its_portion(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)
    made = log(client, auth_headers, food["id"], grams=100, portion=TWO_EGGS).json()
    path = f"/entries/{made['id']}"
    three = {**TWO_EGGS, "count": 3.0}

    body: dict[str, Any] = {"grams": 150, "meal_type": "lunch", "portion": three}
    counted = client.put(path, json=body, headers=auth_headers).json()
    # Without a portion the amount is in grams: "3 eggs" would be wrong
    body = {"grams": 70, "meal_type": "lunch"}
    weighed = client.put(path, json=body, headers=auth_headers).json()

    assert (counted["grams"], counted["portion"]) == (150, three)
    assert (weighed["grams"], weighed["portion"]) == (70, None)


def test_copying_a_meal_copies_how_it_was_counted(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)
    log(client, auth_headers, food["id"], grams=100, portion=TWO_EGGS)
    body = {
        "from_day": DAY,
        "from_meal": "lunch",
        "to_day": DAY,
        "to_meal": "dinner",
    }

    copies = client.post("/entries/copy", json=body, headers=auth_headers).json()

    assert [copy["portion"] for copy in copies] == [TWO_EGGS]


# In the import


def test_a_changed_portion_updates_the_food_and_no_entry(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    data_dir: Path,  # noqa: F811
    edit: Any,  # noqa: F811
) -> None:
    def weigh(grams: float) -> None:
        def change(data: dict[str, Any]) -> None:
            egg = next(food for food in data["foods"] if food["ref"] == EGG)
            egg["portions"] = [{**NAMES, "grams": grams, "basis": "a test"}]

        edit("foods.json", change)

    weigh(50)
    import_catalog(session, data_dir)
    again = import_catalog(session, data_dir)
    food = copy_food(client, auth_headers, catalog_food_id(session, EGG))
    entry = log(client, auth_headers, food["id"], grams=100, portion=TWO_EGGS).json()
    weigh(60)

    counts = import_catalog(session, data_dir)

    assert again["catalog_foods"].updated == 0
    assert counts["catalog_foods"].updated == 1
    # `basis` is for reviewers of the file, never stored
    assert get(client, auth_headers, "/foods")[0]["portions"] == [
        {**ONE_EGG, "grams": 60.0}
    ]
    assert get(client, auth_headers, "/entries", date=DAY) == [entry]


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"grams": 0}, "greater than 0"),
        ({"grams": 5001}, "less than or equal to 5000"),
        ({"name_plural_ro": ""}, "at least 1 character"),
        ({"gram": 50}, "Extra inputs"),
    ],
)
def test_a_bad_portion_in_a_file_writes_nothing(
    session: Session,
    data_dir: Path,  # noqa: F811
    edit: Any,  # noqa: F811
    changes: dict[str, Any],
    message: str,
) -> None:
    bad = {**NAMES, "grams": 50, **changes}
    edit("foods.json", lambda d: d["foods"][0].update(portions=[bad]))

    with pytest.raises(BadData, match=message):
        import_catalog(session, data_dir)


def test_two_portions_of_a_food_cannot_share_a_name(
    session: Session,
    data_dir: Path,  # noqa: F811
    edit: Any,  # noqa: F811
) -> None:
    twice = [{**NAMES, "grams": 50}, {**NAMES, "name": "big egg", "grams": 60}]
    edit("foods.json", lambda d: d["foods"][0].update(portions=twice))

    with pytest.raises(BadData, match="two portions with one name_ro"):
        import_catalog(session, data_dir)
