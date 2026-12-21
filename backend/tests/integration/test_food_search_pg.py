"""The unified food search on PostgreSQL: its trigram-indexed catalog
search, the NOT IN for copied items, and Romanian collation."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.catalog_import import import_catalog
from app.models import CatalogFood
from tests.conftest import register_and_login
from tests.test_food_search import (
    DIACRITIC_IDS,
    DIACRITIC_STARTS,
    EGGS,
    add_catalog_foods,
)

pytestmark = pytest.mark.integration

FETA = "173420"


def test_food_search_on_postgresql(db: Session, pg_client: TestClient) -> None:
    import_catalog(db)
    headers = register_and_login(pg_client, "search-pg@example.com")
    feta_id = db.scalar(select(CatalogFood.id).where(CatalogFood.source_ref == FETA))
    pg_client.post(
        "/foods/from-catalog",
        json={"catalog_food_id": feta_id, "language": "ro"},
        headers=headers,
    )

    response = pg_client.get(
        "/foods/search", params={"q": "branza", "language": "ro"}, headers=headers
    )

    assert response.status_code == 200
    results = response.json()
    assert (results[0]["origin"], results[0]["name"]) == ("own", "Brânză feta")
    catalog_ids = [r["id"] for r in results if r["origin"] == "catalog"]
    assert catalog_ids and feta_id not in catalog_ids


def names(
    client: TestClient, headers: dict[str, str], **params: object
) -> list[tuple[str, str]]:
    response = client.get("/foods/search", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return [(r["origin"], r["name"]) for r in response.json()]


def test_egg_comes_before_eggplant_on_postgresql(
    db: Session, pg_client: TestClient
) -> None:
    # PostgreSQL's collation sorts "Eggplant, raw" before "Egg, whole, raw"
    # (it skips punctuation and spaces at first): the bug this ranks away
    import_catalog(db)
    headers = register_and_login(pg_client, "egg-pg@example.com")
    per_100g = {
        "calories_per_100g": 100,
        "protein_per_100g": 1,
        "carbs_per_100g": 1,
        "fat_per_100g": 1,
    }
    pg_client.post("/foods", json={"name": "Egg", **per_100g}, headers=headers)
    eggplant = pg_client.post(
        "/foods", json={"name": "Eggplant", **per_100g}, headers=headers
    ).json()
    # Logged, so it led the user's foods before
    pg_client.post(
        "/entries",
        json={
            "food_id": eggplant["id"],
            "eaten_on": "2026-12-21",
            "meal_type": "lunch",
            "grams": 100,
        },
        headers=headers,
    )

    results = names(pg_client, headers, q="egg")

    own = [name for origin, name in results if origin == "own"]
    catalog = [name for origin, name in results if origin == "catalog"]
    assert own == ["Egg", "Eggplant"]
    assert catalog.index("Eggplant, raw") > max(
        catalog.index(name)
        for name in ("Egg, whole, raw", "Egg white, raw", "Egg, whole, hard-boiled")
    )


def test_catalog_tiers_and_limit_on_postgresql(
    db: Session, pg_client: TestClient
) -> None:
    add_catalog_foods(db, *EGGS)
    headers = register_and_login(pg_client, "tiers-pg@example.com")

    everything = names(pg_client, headers, q="egg")
    first = names(pg_client, headers, q="egg", limit=1)
    romanian = names(pg_client, headers, q="OU", language="ro", limit=2)

    assert [name for _, name in everything] == [
        "Egg",
        "Egg, whole",
        "Eggplant",
        "Boiled egg",
        "Scrambled eggs",
    ]
    assert first == [("catalog", "Egg")]
    assert romanian == [("catalog", "Ou"), ("catalog", "Ou fiert")]


@pytest.mark.parametrize(("q", "name_ro"), DIACRITIC_STARTS, ids=DIACRITIC_IDS)
def test_a_romanian_name_with_diacritics_is_ranked_on_postgresql(
    db: Session,
    pg_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    q: str,
    name_ro: str,
) -> None:
    # PostgreSQL's lower() makes "Ț" "ț", not "t": only folding the
    # diacritics reads this name before the two that fill the cap
    monkeypatch.setattr("app.food_search.MAX_RANKED", 2)
    add_catalog_foods(
        db,
        ("Filler a", f"Amestec {q}"),
        ("Filler b", f"Bol de {q}"),
        ("Target", name_ro),
    )
    headers = register_and_login(pg_client, "diacritics-pg@example.com")

    results = names(pg_client, headers, q=q, language="ro", limit=1)

    assert results == [("catalog", name_ro)]
