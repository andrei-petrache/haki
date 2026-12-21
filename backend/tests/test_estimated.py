"""`estimated`: whether a food's values are Haki's own estimates, on the
user's own foods as on the catalog's (app.foods.is_estimated)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CatalogFood, CatalogSource
from tests.test_catalog import FETA, catalog, catalog_food_id  # noqa: F401
from tests.test_catalog_names import copy_food
from tests.test_foods import create_food
from tests.test_last_logged import log
from tests.test_workouts import count_queries

Headers = dict[str, str]
TRIPE_SOUP = "ciorba-de-burta"  # In haki-ro-staples, whose values are estimates
NUTRIENTS = (
    "calories_per_100g",
    "protein_per_100g",
    "carbs_per_100g",
    "fat_per_100g",
)

pytestmark = pytest.mark.usefixtures("catalog")


def soup_copy(client: TestClient, headers: Headers, session: Session) -> dict[str, Any]:
    return copy_food(client, headers, catalog_food_id(session, TRIPE_SOUP), "ro")


def edit(
    client: TestClient, headers: Headers, food: dict[str, Any], **changes: Any
) -> dict[str, Any]:
    """PUT the food as the client does: every field, the changed ones new."""
    body = {**{key: food[key] for key in ("name", *NUTRIENTS)}, **changes}
    response = client.put(f"/foods/{food['id']}", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def get(client: TestClient, headers: Headers, path: str, **params: Any) -> Any:
    response = client.get(path, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def own_results(client: TestClient, headers: Headers, q: str) -> list[dict[str, Any]]:
    found = get(client, headers, "/foods/search", q=q, limit=50)
    return [result for result in found if result["origin"] == "own"]


def estimated_soups(session: Session, count: int) -> list[int]:
    """The ids of `count` estimated catalog foods that "ciorba" finds."""
    query = (
        select(CatalogFood.id)
        .join(CatalogSource, CatalogSource.id == CatalogFood.source_id)
        .where(CatalogSource.estimated, CatalogFood.search_text.contains("ciorba"))
        .order_by(CatalogFood.id)
        .limit(count)
    )
    ids = list(session.scalars(query))
    assert len(ids) == count
    return ids


# Foods


def test_a_copy_of_an_estimate_is_estimated_on_every_food_answer(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = soup_copy(client, auth_headers, session)
    log(client, auth_headers, food["id"], 300)

    # Asking for the same copy again answers 200 with the existing one
    copied_again = client.post(
        "/foods/from-catalog",
        json={"catalog_food_id": food["catalog_food_id"]},
        headers=auth_headers,
    ).json()
    marked = client.put(f"/foods/{food['id']}/favourite", headers=auth_headers).json()

    assert food["estimated"] is True
    assert copied_again["estimated"] is True
    assert marked["estimated"] is True
    assert get(client, auth_headers, "/foods")[0]["estimated"] is True
    favourites = get(client, auth_headers, "/foods", favourite=True)
    assert favourites[0]["estimated"] is True
    assert get(client, auth_headers, "/foods/recent")[0]["estimated"] is True
    assert own_results(client, auth_headers, "ciorba")[0]["estimated"] is True


def test_measured_copies_and_foods_typed_by_hand_are_not_estimated(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    copy_food(client, auth_headers, catalog_food_id(session, FETA), "en")
    create_food(client, auth_headers, name="Feta of mine")

    listed = get(client, auth_headers, "/foods")
    found = own_results(client, auth_headers, "feta")

    assert [food["estimated"] for food in listed] == [False, False]
    assert [food["estimated"] for food in found] == [False, False]


def test_a_food_typed_by_hand_with_an_estimates_values_is_not_estimated(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    # Only a copy can be an estimate: the user typed these numbers
    item = get(
        client, auth_headers, f"/catalog/foods/{catalog_food_id(session, TRIPE_SOUP)}"
    )

    food = create_food(client, auth_headers, **{key: item[key] for key in NUTRIENTS})

    assert food["estimated"] is False


def test_renaming_a_copy_keeps_it_estimated(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = soup_copy(client, auth_headers, session)

    renamed = edit(client, auth_headers, food, name="Ciorba mamei")

    assert renamed["estimated"] is True
    assert get(client, auth_headers, "/foods")[0]["estimated"] is True
    assert own_results(client, auth_headers, "mamei")[0]["estimated"] is True


@pytest.mark.parametrize("field", NUTRIENTS)
def test_changing_any_value_of_a_copy_makes_the_numbers_the_users(
    client: TestClient, auth_headers: Headers, session: Session, field: str
) -> None:
    food = soup_copy(client, auth_headers, session)

    edited = edit(client, auth_headers, food, **{field: food[field] + 0.1})

    assert edited["estimated"] is False
    # Still a copy, with the catalog's names: only the numbers are the user's
    assert edited["catalog_food_id"] == food["catalog_food_id"]
    assert edited["catalog_name_ro"] == "Ciorbă de burtă"
    assert get(client, auth_headers, "/foods")[0]["estimated"] is False
    assert own_results(client, auth_headers, "ciorba")[0]["estimated"] is False


def test_putting_the_estimates_values_back_makes_it_estimated_again(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = soup_copy(client, auth_headers, session)
    edit(client, auth_headers, food, calories_per_100g=99)

    restored = edit(client, auth_headers, food)

    assert restored["estimated"] is True


def test_another_users_edit_or_copy_never_shows(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
) -> None:
    mine = soup_copy(client, auth_headers, session)
    theirs = soup_copy(client, other_auth_headers, session)
    edit(client, other_auth_headers, theirs, name="Secret soup", fat_per_100g=9)

    refused = client.put(
        f"/foods/{mine['id']}",
        json={key: theirs[key] for key in ("name", *NUTRIENTS)},
        headers=other_auth_headers,
    )

    assert refused.status_code == 404
    assert "estimated" not in refused.text
    assert get(client, auth_headers, "/foods") == [mine]
    assert [f["id"] for f in own_results(client, auth_headers, "ciorba")] == [
        mine["id"]
    ]
    their_foods = get(client, other_auth_headers, "/foods")
    assert [(f["name"], f["estimated"]) for f in their_foods] == [
        ("Secret soup", False)
    ]


@pytest.mark.parametrize(
    ("path", "params"),
    [
        ("/foods", {}),
        ("/foods", {"favourite": True}),
        ("/foods/recent", {}),
        ("/foods/search", {"q": "ciorba"}),
    ],
)
def test_food_lists_take_the_same_queries_however_many_copies(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    path: str,
    params: dict[str, Any],
) -> None:
    def add(item_id: int) -> None:
        food = copy_food(client, auth_headers, item_id)
        log(client, auth_headers, food["id"], 100)
        client.put(f"/foods/{food['id']}/favourite", headers=auth_headers)

    def queries(copies: int) -> int:
        with count_queries() as statements:
            foods = get(client, auth_headers, path, **params)
        own = [food for food in foods if food.get("origin") != "catalog"]
        assert [food["estimated"] for food in own] == [True] * copies
        return len(statements)

    first, *others = estimated_soups(session, 6)
    add(first)
    one = queries(1)
    for item_id in others:
        add(item_id)

    assert queries(6) == one


# Entries

DAY = "2026-11-12"  # The day log() logs on


def copy_lunch(client: TestClient, headers: Headers, to_day: str) -> Any:
    body = {
        "from_day": DAY,
        "from_meal": "lunch",
        "to_day": to_day,
        "to_meal": "lunch",
    }
    response = client.post("/entries/copy", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_an_entry_of_an_estimate_is_estimated_on_every_answer(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = soup_copy(client, auth_headers, session)

    logged = log(client, auth_headers, food["id"], 300)
    changed = client.put(
        f"/entries/{logged['id']}",
        json={"grams": 250, "meal_type": "lunch"},
        headers=auth_headers,
    ).json()

    assert logged["estimated"] is True
    assert changed["estimated"] is True
    listed = get(client, auth_headers, "/entries", date=DAY)
    assert [entry["estimated"] for entry in listed] == [True]
    copies = copy_lunch(client, auth_headers, "2026-11-13")
    assert [entry["estimated"] for entry in copies] == [True]


def test_other_entries_are_not_estimated(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    feta = copy_food(client, auth_headers, catalog_food_id(session, FETA), "en")
    by_hand = create_food(client, auth_headers)
    log(client, auth_headers, feta["id"], 40)
    log(client, auth_headers, by_hand["id"], 40)
    quick = {"eaten_on": DAY, "meal_type": "lunch", "calories": 100}
    quick_logged = client.post("/entries/quick", json=quick, headers=auth_headers)

    listed = get(client, auth_headers, "/entries", date=DAY)
    copies = copy_lunch(client, auth_headers, "2026-11-13")

    assert quick_logged.json()["estimated"] is False
    assert [entry["estimated"] for entry in listed] == [False] * 3
    assert [entry["estimated"] for entry in copies] == [False] * 3


def test_an_entry_follows_its_foods_values_not_its_name(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    # An entry's calories are computed from the food as it is now
    food = soup_copy(client, auth_headers, session)
    log(client, auth_headers, food["id"], 300)

    renamed = edit(client, auth_headers, food, name="Ciorba mamei")
    after_name = get(client, auth_headers, "/entries", date=DAY)
    edit(client, auth_headers, renamed, calories_per_100g=60)
    after_values = get(client, auth_headers, "/entries", date=DAY)

    assert [entry["estimated"] for entry in after_name] == [True]
    assert [entry["estimated"] for entry in after_values] == [False]


def test_entry_lists_take_the_same_queries_however_many_copies(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    def add(item_id: int) -> None:
        food = copy_food(client, auth_headers, item_id)
        log(client, auth_headers, food["id"], 100)

    def queries(copies: int, to_day: str) -> tuple[int, int]:
        with count_queries() as listing:
            listed = get(client, auth_headers, "/entries", date=DAY)
        with count_queries() as copying:
            copied = copy_lunch(client, auth_headers, to_day)
        assert [entry["estimated"] for entry in listed] == [True] * copies
        assert [entry["estimated"] for entry in copied] == [True] * copies
        # SQLite writes the copies one INSERT each; only the reads count here
        reads = [sql for sql in copying if not sql.startswith("INSERT")]
        assert len(copying) - len(reads) == copies
        return len(listing), len(reads)

    first, *others = estimated_soups(session, 6)
    add(first)
    one = queries(1, "2026-11-13")
    for item_id in others:
        add(item_id)

    assert queries(6, "2026-11-14") == one


def test_a_single_entry_never_loads_the_source_by_itself(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = soup_copy(client, auth_headers, session)

    with count_queries() as statements:
        entry = log(client, auth_headers, food["id"], 300)
        client.put(
            f"/entries/{entry['id']}",
            json={"grams": 250, "meal_type": "dinner"},
            headers=auth_headers,
        )

    # It comes with the catalog food, joined, in the query that loads that
    assert any("JOIN catalog_sources" in statement for statement in statements)
    assert not any("FROM catalog_sources" in statement for statement in statements)


# Catalog rows of the search


def catalog_results(
    client: TestClient, headers: Headers, q: str, limit: int = 50
) -> list[dict[str, Any]]:
    found = get(client, headers, "/foods/search", q=q, limit=limit)
    return [result for result in found if result["origin"] == "catalog"]


def test_catalog_results_say_whether_their_source_is_estimated(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    soup_id = catalog_food_id(session, TRIPE_SOUP)
    feta_id = catalog_food_id(session, FETA)

    soups = catalog_results(client, auth_headers, "ciorba de burta")
    fetas = catalog_results(client, auth_headers, "feta")

    estimated = {result["id"]: result["estimated"] for result in [*soups, *fetas]}
    assert estimated[soup_id] is True
    assert estimated[feta_id] is False


def test_catalog_results_take_the_same_queries_however_many(
    client: TestClient, auth_headers: Headers
) -> None:
    def queries(limit: int) -> int:
        with count_queries() as statements:
            results = catalog_results(client, auth_headers, "ciorba", limit)
        assert [result["estimated"] for result in results] == [True] * limit
        return len(statements)

    assert queries(6) == queries(1)
