"""foods.off_gtin on the schema the migrations create."""

from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from app import barcode, off_products
from app.config import settings
from app.models import Food, OffProduct, User
from tests.conftest import register_and_login
from tests.test_barcode import EAN13, PRODUCT
from tests.test_food_source import CREDIT, YOGURT

pytestmark = pytest.mark.integration


def test_a_scanned_food_keeps_its_credit_on_postgresql(
    db: Session, pg_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = register_and_login(pg_client, "food-source-pg@example.com")
    body = {**YOGURT, "barcode": EAN13}
    monkeypatch.setattr(settings, "barcode_enabled", True)
    # The first save asks Open Food Facts, which answers that it has none
    monkeypatch.setattr(barcode, "fetch_off", lambda code: None)
    monkeypatch.setattr(barcode, "not_found", barcode.NotFound())
    unknown = pg_client.post("/foods", json=body, headers=headers)
    barcode.save(db, off_products.to_row("0" + EAN13, PRODUCT, datetime.now(UTC)))

    created = pg_client.post("/foods", json=body, headers=headers)
    # No foreign key: Open Food Facts may drop a product that foods came from
    db.execute(delete(OffProduct))
    db.commit()
    db.expire_all()
    listed = pg_client.get("/foods", headers=headers).json()
    removed = pg_client.put(
        f"/foods/{listed[0]['id']}", json={**YOGURT, "barcode": None}, headers=headers
    )

    assert unknown.status_code == 404
    assert created.status_code == 201, created.text
    assert [food["source"] for food in listed] == [CREDIT]
    assert removed.status_code == 200 and removed.json()["source"] is None


def test_the_previous_version_still_inserts_and_updates_foods(
    db: Session, make_user: Callable[[str], User]
) -> None:
    # Expand-only: the previous image's statements name only the old columns
    user = make_user("food-source-old@example.com")
    food_id = db.scalar(
        text(
            "INSERT INTO foods (user_id, name, calories_per_100g, protein_per_100g, "
            "carbs_per_100g, fat_per_100g) VALUES (:user, 'Old', 1, 1, 1, 1) "
            "RETURNING id"
        ),
        {"user": user.id},
    )
    scanned = Food(user_id=user.id, off_gtin="0" + EAN13, **YOGURT)
    db.add(scanned)
    db.flush()
    db.execute(
        text("UPDATE foods SET name = 'Renamed' WHERE id = :id"), {"id": scanned.id}
    )
    db.expire_all()

    old = db.get(Food, food_id)
    assert old is not None and old.off_gtin is None
    assert (scanned.name, scanned.off_gtin) == ("Renamed", "0" + EAN13)
