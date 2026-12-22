"""The import of Open Food Facts' export (app/off_import.py). The products
here are made up: their data has another licence than this repository."""

import gzip
import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import barcode, off_import
from app.config import settings
from app.models import OffProduct
from app.off_import import BadExport, Counts, import_export
from app.off_products import to_row

BISCUITS = "5901234123457"
JUICE = "036000291452"
WAFER = "96385074"
EXPORTED = datetime(2026, 10, 1, 6, tzinfo=UTC)
CHANGED = 1_700_000_000


def product(code: str, **changes: str) -> dict[str, str]:
    """A line of the export, with a column the import does not read."""
    line = {
        "code": code,
        "url": "http://example.test/",
        "last_modified_t": str(CHANGED),
        "product_name": 'Biscuiți "de probă"',
        "quantity": "100 g",
        "brands": "Exemplu",
        "countries_tags": "en:france,en:romania",
        "energy-kj_100g": "",
        "energy-kcal_100g": "450",
        "fat_100g": "15.5",
        "carbohydrates_100g": "70",
        "proteins_100g": "7",
    }
    return line | {name.replace("__", "-"): value for name, value in changes.items()}


def export(path: Path, *products: dict[str, str], at: datetime = EXPORTED) -> Path:
    """A compressed export made at `at`."""
    file = path / "products.csv.gz"
    table = [list(product("0")), *(list(line.values()) for line in products)]
    text = "".join("\t".join(fields) + "\n" for fields in table)
    file.write_bytes(gzip.compress(text.encode()))
    os.utime(file, (at.timestamp(), at.timestamp()))
    return file


def looked_up(name: str, fetched: datetime, changed: int = CHANGED) -> OffProduct:
    """BISCUITS as a live lookup stored it."""
    answer: dict[str, Any] = {
        "product_name": name,
        "product_name_ro": "Nume românesc",
        "last_modified_t": changed,
    }
    return to_row("0" + BISCUITS, answer, fetched)


def stored(session: Session, code: str = BISCUITS) -> OffProduct | None:
    session.expire_all()
    return session.get(OffProduct, code.zfill(14))


def test_a_product_is_imported_as_a_lookup_would_store_it(
    session: Session, tmp_path: Path
) -> None:
    file = export(tmp_path, product(BISCUITS))

    counts = import_export(session, file)

    row = stored(session)
    assert counts == Counts(read=1, in_region=1, inserted=1)
    assert row is not None and row.name == 'Biscuiți "de probă"'
    assert (row.brand, row.quantity) == ("Exemplu", "100 g")
    assert (row.calories_per_100g, row.protein_per_100g) == (450, 7)
    assert (row.carbs_per_100g, row.fat_per_100g) == (70, 15.5)
    assert row.off_last_modified == CHANGED and row.from_export
    assert row.fetched_at.replace(tzinfo=UTC) == EXPORTED


def test_only_usable_products_of_the_region_are_imported(
    session: Session, tmp_path: Path
) -> None:
    file = export(
        tmp_path,
        product(BISCUITS, countries_tags="en:france"),
        product("5901234123458"),  # wrong check digit
        product("123"),
        product(JUICE, product_name=" "),
        product(JUICE, fat_100g=""),
        product(JUICE, fat_100g="-1"),
        product(JUICE, energy__kcal_100g="4500"),
        product(JUICE, fat_100g="60"),  # 137 g in 100 g
        {"code": JUICE},  # a line cut short
        product(WAFER, energy__kcal_100g="", energy__kj_100g="1882.8"),
    )

    counts = import_export(session, file)

    assert counts == Counts(
        read=10, malformed=1, in_region=8, bad_barcode=2, unusable=5, inserted=1
    )
    wafer = stored(session, WAFER)
    assert wafer is not None and wafer.calories_per_100g == pytest.approx(450)


def test_europe_includes_romania_and_its_neighbours(
    session: Session, tmp_path: Path
) -> None:
    file = export(
        tmp_path,
        product(BISCUITS, countries_tags="en:romania"),
        product(WAFER, countries_tags="en:hungary"),
        product(JUICE, countries_tags="en:united-states"),
    )

    counts = import_export(session, file, off_import.EUROPE)

    assert counts.inserted == 2 and stored(session, JUICE) is None


def test_a_second_run_changes_nothing(session: Session, tmp_path: Path) -> None:
    file = export(tmp_path, product(BISCUITS), product(WAFER))
    import_export(session, file)

    again = import_export(session, file)

    assert (again.inserted, again.updated, again.unchanged) == (0, 0, 2)


def test_a_newer_export_refreshes_the_row(session: Session, tmp_path: Path) -> None:
    import_export(session, export(tmp_path, product(BISCUITS)))
    later = EXPORTED + timedelta(days=30)

    counts = import_export(
        session, export(tmp_path, product(BISCUITS, brands="Alt"), at=later)
    )

    row = stored(session)
    assert counts.updated == 1
    assert row is not None and row.brand == "Alt"
    assert row.fetched_at.replace(tzinfo=UTC) == later


@pytest.mark.parametrize(
    ("fetched", "changed"),
    [
        (EXPORTED + timedelta(hours=1), CHANGED),
        (EXPORTED - timedelta(days=1), CHANGED + 1),
    ],
    ids=["fetched after the export", "changed after the export"],
)
def test_a_fresher_lookup_is_kept(
    session: Session, tmp_path: Path, fetched: datetime, changed: int
) -> None:
    session.add(looked_up("Mai nou", fetched, changed))
    session.commit()

    counts = import_export(session, export(tmp_path, product(BISCUITS)))

    row = stored(session)
    assert (counts.updated, counts.unchanged) == (0, 1)
    assert row is not None and row.name == "Mai nou" and not row.from_export


def test_an_older_lookup_is_replaced_but_its_romanian_name_kept(
    session: Session, tmp_path: Path
) -> None:
    session.add(looked_up("Vechi", EXPORTED - timedelta(days=1)))
    session.commit()

    counts = import_export(session, export(tmp_path, product(BISCUITS)))

    row = stored(session)
    assert counts.updated == 1
    assert row is not None and row.name != "Vechi" and row.from_export
    assert row.name_ro == "Nume românesc"


@pytest.mark.parametrize("batch_size", [1, 1000])
@pytest.mark.parametrize("order", [1, -1])
def test_of_a_repeated_barcode_the_newest_is_kept(
    session: Session, tmp_path: Path, order: int, batch_size: int
) -> None:
    lines = [
        product(BISCUITS, brands="Old"),
        product(f"0{BISCUITS}", brands="New", last_modified_t=str(CHANGED + 9)),
    ][::order]

    import_export(session, export(tmp_path, *lines), batch_size=batch_size)

    row = stored(session)
    assert row is not None and row.brand == "New"


def test_a_dry_run_writes_nothing(session: Session, tmp_path: Path) -> None:
    session.add(looked_up("Vechi", EXPORTED - timedelta(days=1)))
    session.commit()
    file = export(tmp_path, product(BISCUITS), product(WAFER))

    counts = import_export(session, file, dry_run=True)

    row = stored(session)
    assert (counts.inserted, counts.unchanged) == (1, 1)
    assert row is not None and row.name == "Vechi"
    assert session.scalar(select(func.count()).select_from(OffProduct)) == 1


def test_a_file_dated_in_the_future_counts_as_todays(
    session: Session, tmp_path: Path
) -> None:
    tomorrow = datetime.now(UTC) + timedelta(days=1)

    import_export(session, export(tmp_path, product(BISCUITS), at=tomorrow))

    row = stored(session)
    assert row is not None
    assert row.fetched_at.replace(tzinfo=UTC) <= datetime.now(UTC)


def test_a_file_that_is_not_the_export_is_refused(
    session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    whole = export(tmp_path, *(product(BISCUITS) for _ in range(500))).read_bytes()
    file = tmp_path / "bad.gz"

    for content, message in (
        (b"code\tname\n", "not a whole gzip file"),
        (whole[:-20], "not a whole gzip file"),
        (gzip.compress(b""), "columns missing: code"),
        (gzip.compress(b"code\tproduct_name\n"), "columns missing: countries_tags"),
    ):
        file.write_bytes(content)
        with pytest.raises(BadExport, match=message):
            import_export(session, file)

    monkeypatch.setattr(off_import, "MAX_LINE_BYTES", 100)
    file.write_bytes(gzip.compress(b"x" * 200))
    with pytest.raises(BadExport, match="longer than 100 bytes"):
        import_export(session, file)


def test_an_imported_product_needs_no_call_to_open_food_facts(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(code: str) -> None:
        raise AssertionError("asked Open Food Facts")

    monkeypatch.setattr(settings, "barcode_enabled", True)
    monkeypatch.setattr(barcode, "fetch_off", fail)
    yesterday = datetime.now(UTC) - timedelta(days=1)
    import_export(session, export(tmp_path, product(BISCUITS), at=yesterday))

    response = client.get(f"/barcode/{BISCUITS}", headers=auth_headers)

    assert response.status_code == 200
    body = response.json()
    assert body["complete"] and not body["stale"]
    assert body["source"]["license"] == "ODbL-1.0"


def test_past_30_days_an_imported_product_is_looked_up_again(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    answer = {"product_name": "Proaspăt", "last_modified_t": CHANGED}
    monkeypatch.setattr(settings, "barcode_enabled", True)
    monkeypatch.setattr(barcode, "fetch_off", lambda code: answer)
    long_ago = datetime.now(UTC) - timedelta(days=31)
    import_export(session, export(tmp_path, product(BISCUITS), at=long_ago))

    response = client.get(f"/barcode/{BISCUITS}", headers=auth_headers)

    assert response.json()["name"] == "Proaspăt"
    row = stored(session)
    assert row is not None and not row.from_export


def test_the_command_needs_no_jwt_secret(tmp_path: Path) -> None:
    missing = tmp_path / "missing.csv.gz"
    env = {
        "PATH": os.environ["PATH"],
        "DATABASE_URL": f"sqlite:///{tmp_path / 'empty.db'}",
    }

    result = subprocess.run(
        [sys.executable, "-m", "app.off_import", str(missing)],
        cwd=Path(off_import.__file__).parents[1],
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode == off_import.EXIT_BAD_DATA, result.stderr
    assert "missing.csv.gz" in result.stderr
