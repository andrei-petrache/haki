"""Catalog search and copies on PostgreSQL, whose LIKE and ordering differ
from SQLite's in ways the unit tests cannot see."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.catalog_import import import_catalog
from app.catalog_search import normalize
from app.models import CatalogExercise
from tests.conftest import register_and_login
from tests.exercise_searches import COMMON_SEARCHES

pytestmark = pytest.mark.integration


@pytest.fixture
def headers(db: Session, pg_client: TestClient) -> dict[str, str]:
    import_catalog(db)
    return register_and_login(pg_client, "catalog@example.com")


def test_search_without_diacritics_on_postgresql(
    pg_client: TestClient, headers: dict[str, str]
) -> None:
    response = pg_client.get(
        "/catalog/foods", params={"q": "branza feta"}, headers=headers
    )

    assert response.status_code == 200
    assert [item["name_ro"] for item in response.json()] == ["Brânză feta"]


def test_common_exercise_searches_on_postgresql(
    db: Session, pg_client: TestClient, headers: dict[str, str]
) -> None:
    ids = {item.source_ref: item.id for item in db.scalars(select(CatalogExercise))}

    wrong = []
    for query, language, ref in COMMON_SEARCHES:
        for typed in (query, normalize(query)):
            found = pg_client.get(
                "/catalog/exercises",
                params={"q": typed, "language": language, "limit": 1},
                headers=headers,
            ).json()
            if [item["id"] for item in found] != [ids[ref]]:
                wrong.append((typed, [item["name"] for item in found]))

    assert wrong == []


def test_romanian_order_on_postgresql(
    db: Session, pg_client: TestClient, headers: dict[str, str]
) -> None:
    items = []
    while page := pg_client.get(
        "/catalog/exercises",
        params={"language": "ro", "limit": 100, "offset": len(items)},
        headers=headers,
    ).json():
        items += page

    # The database collation orders them ("Împins" among the I words, spaces
    # ignored at first): checked letter by letter, without diacritics
    initials = [normalize(item["name_ro"])[0] for item in items]
    assert len(initials) == db.scalar(select(func.count(CatalogExercise.id)))
    assert initials == sorted(initials)


def test_copy_twice_on_postgresql(
    pg_client: TestClient, headers: dict[str, str]
) -> None:
    feta = pg_client.get("/catalog/foods", params={"q": "feta"}, headers=headers)
    body = {"catalog_food_id": feta.json()[0]["id"], "language": "ro"}

    first = pg_client.post("/foods/from-catalog", json=body, headers=headers)
    second = pg_client.post("/foods/from-catalog", json=body, headers=headers)

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json() == first.json()


def test_muscle_filter_on_postgresql(
    pg_client: TestClient, headers: dict[str, str]
) -> None:
    response = pg_client.get(
        "/catalog/exercises",
        params={"muscle": "lower back", "limit": 100},
        headers=headers,
    )

    found = response.json()
    assert "Barbell Deadlift" in [item["name"] for item in found]
    assert all("lower back" in item["primary_muscles"] for item in found)
