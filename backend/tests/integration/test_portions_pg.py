"""Portions on the schema the migrations create."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.catalog_import import import_catalog
from tests.conftest import register_and_login

pytestmark = pytest.mark.integration


def test_the_previous_versions_food_insert_gets_no_portions(db: Session) -> None:
    import_catalog(db)

    # The previous version's import names only the columns it knows
    portions = db.scalar(
        text(
            "INSERT INTO catalog_foods (source_id, source_ref, name, name_ro, "
            "calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, "
            "search_text) SELECT id, 'old-import', 'Old', 'Vechi', 1, 0, 0, 0, "
            "'old vechi' FROM catalog_sources LIMIT 1 RETURNING portions"
        )
    )

    assert portions == []


def test_an_entrys_portion_survives_postgresql(
    db: Session, pg_client: TestClient
) -> None:
    headers = register_and_login(pg_client, "portions@example.com")
    food = {
        "name": "Ou de țară",
        "calories_per_100g": 143,
        "protein_per_100g": 12.6,
        "carbs_per_100g": 0.7,
        "fat_per_100g": 9.5,
    }
    food_id = pg_client.post("/foods", json=food, headers=headers).json()["id"]
    portion = {
        "count": 2.5,
        "name": "egg",
        "name_plural": "eggs",
        "name_ro": "ou",
        "name_plural_ro": "ouă",
    }
    body = {"food_id": food_id, "eaten_on": "2026-12-22", "meal_type": "lunch"}
    for amount in ({"grams": 125, "portion": portion}, {"grams": 70}):
        made = pg_client.post("/entries", json={**body, **amount}, headers=headers)
        assert made.status_code == 201, made.text
    db.expire_all()

    day = pg_client.get("/entries", params={"date": "2026-12-22"}, headers=headers)

    assert [entry["portion"] for entry in day.json()] == [portion, None]
    # SQL NULL, not a JSON null
    nulls = db.scalar(text("SELECT count(*) FROM meal_entries WHERE portion IS NULL"))
    assert nulls == 1
