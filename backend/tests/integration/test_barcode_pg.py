"""Open Food Facts products on the schema the migrations create: what
PostgreSQL refuses (a NUL, a lone surrogate, an overlong string, a number
past BIGINT) must never reach it, or every lookup of that product fails."""

from datetime import UTC, datetime

import pytest
from sqlalchemy.orm import Session

from app import barcode, off_products
from app.models import OffProduct
from tests.test_barcode import BAD, EAN13

pytestmark = pytest.mark.integration


def test_an_odd_product_is_stored_on_postgresql(db: Session) -> None:
    row = off_products.to_row("0" + EAN13, BAD, datetime.now(UTC))

    barcode.save(db, row)
    db.expire_all()

    stored = db.get(OffProduct, "0" + EAN13)
    assert stored is not None
    assert stored.name == "Iaurt grecesc" and stored.brand == "Olym?pus"
    assert stored.off_last_modified is None


def test_a_refresh_with_odd_fields_replaces_the_row_on_postgresql(
    db: Session,
) -> None:
    barcode.save(db, off_products.to_row("0" + EAN13, BAD, datetime.now(UTC)))
    longest = dict(BAD, product_name="n" * 5000, last_modified_t=2**70)

    barcode.save(db, off_products.to_row("0" + EAN13, longest, datetime.now(UTC)))
    db.expire_all()

    stored = db.get(OffProduct, "0" + EAN13)
    assert stored is not None and stored.name == "n" * 200
