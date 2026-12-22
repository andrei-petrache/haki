"""The import of Open Food Facts' export on PostgreSQL: its upsert and lock."""

from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.off_import import ADVISORY_LOCK_KEY, AlreadyRunning, import_export
from tests.test_off_import import (
    BISCUITS,
    EXPORTED,
    WAFER,
    export,
    looked_up,
    product,
    stored,
)

pytestmark = pytest.mark.integration


def test_import_refresh_and_repeat_on_postgresql(db: Session, tmp_path: Path) -> None:
    db.add(looked_up("Vechi", EXPORTED - timedelta(days=1)))
    db.commit()
    file = export(tmp_path, product(BISCUITS), product(WAFER))

    first = import_export(db, file)
    second = import_export(db, file)

    assert (first.inserted, first.updated) == (1, 1)
    assert (second.inserted, second.updated, second.unchanged) == (0, 0, 2)
    row = stored(db)
    assert row is not None and row.from_export and row.name_ro == "Nume românesc"
    assert row.fetched_at == EXPORTED


def test_a_fresher_lookup_is_kept_on_postgresql(db: Session, tmp_path: Path) -> None:
    db.add(looked_up("Mai nou", EXPORTED + timedelta(hours=1)))
    db.commit()

    import_export(db, export(tmp_path, product(BISCUITS)))

    row = stored(db)
    assert row is not None and row.name == "Mai nou" and not row.from_export


def test_one_import_at_a_time(db: Session, pg_engine: Engine, tmp_path: Path) -> None:
    file = export(tmp_path, product(BISCUITS))
    key = {"key": ADVISORY_LOCK_KEY}

    with pg_engine.connect() as other:
        other.execute(text("SELECT pg_advisory_lock(:key)"), key)
        with pytest.raises(AlreadyRunning):
            import_export(db, file)
        other.execute(text("SELECT pg_advisory_unlock(:key)"), key)

    assert import_export(db, file).inserted == 1  # and the lock is free after it
    with pg_engine.connect() as other:
        assert other.scalar(text("SELECT pg_try_advisory_lock(:key)"), key)
        other.execute(text("SELECT pg_advisory_unlock(:key)"), key)
