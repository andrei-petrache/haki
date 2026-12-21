"""catalog_sources.estimated on the schema the migrations create, and the
flag of copies and entries, which compares stored values."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.catalog_import import import_catalog
from app.models import CatalogFood
from tests.conftest import register_and_login

pytestmark = pytest.mark.integration


def test_the_previous_versions_source_insert_gets_false(db: Session) -> None:
    # The previous version's import names only the columns it knows
    db.execute(
        text(
            "INSERT INTO catalog_sources (key, name, url, license, attribution, "
            "attribution_required, share_alike, version) VALUES ('old-import', "
            "'Old', 'https://example.com', 'CC0-1.0', 'Old', false, false, '1')"
        )
    )

    estimated = db.scalar(
        text("SELECT estimated FROM catalog_sources WHERE key = 'old-import'")
    )
    assert estimated is False


def test_every_untouched_copy_of_an_estimate_is_estimated(
    db: Session, pg_client: TestClient
) -> None:
    # The copy's values come back from PostgreSQL equal to the catalog's
    import_catalog(db)
    headers = register_and_login(pg_client, "estimated-pg@example.com")
    ids = list(
        db.scalars(select(CatalogFood.id).where(CatalogFood.source.has(estimated=True)))
    )
    for item_id in ids:
        copied = pg_client.post(
            "/foods/from-catalog", json={"catalog_food_id": item_id}, headers=headers
        )
        assert copied.status_code == 201, copied.text
    db.expire_all()

    foods = pg_client.get("/foods", headers=headers).json()
    food = foods[0]
    entry = {"eaten_on": "2026-11-12", "meal_type": "lunch", "grams": 100}
    logged = pg_client.post(
        "/entries", json={"food_id": food["id"], **entry}, headers=headers
    ).json()
    edited = pg_client.put(
        f"/foods/{food['id']}", json={**food, "fat_per_100g": 99}, headers=headers
    ).json()
    listed = pg_client.get(
        "/entries", params={"date": "2026-11-12"}, headers=headers
    ).json()

    assert len(foods) == 109
    assert all(food["estimated"] for food in foods)
    assert logged["estimated"] is True
    assert edited["estimated"] is False
    assert [entry["estimated"] for entry in listed] == [False]
