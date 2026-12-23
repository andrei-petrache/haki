"""Fill off_products from Open Food Facts' data export.

    python -m app.off_import FILE [--region romania|europe] [--dry-run]

FILE is their CSV export, still compressed (docs/research/off-import.md):
https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz
Download it with `python -m app.off_download FILE`, which checks that it is
whole and keeps the export's own date on the file (as `curl -LR` does): that
date becomes each row's fetched_at. So an imported product is served
like a looked-up one, asked for again once the export is 30 days old, and
dropped then if Open Food Facts no longer has it. The import itself deletes
nothing and downloads nothing.

Only products sold in the region, with a valid barcode, a name and all four
values usable are written, by the same code as a lookup (app/off_products.py).
The rest stay with the live lookup. The export has one name per product, in
its main language: a Romanian name an earlier lookup stored is kept.

Safe while the app runs, and idempotent. Each batch is an upsert committed on
its own, so a lookup never waits for the whole import; an import cut short
leaves good rows, and running it again completes them. A row is replaced only
if neither its fetch nor Open Food Facts' last change is newer than the
export's. One import at a time: a second one stops at once.

Memory does not grow with the file: it is read one line at a time. Needs only
the database settings: never import app.config or app.db here, which require
the JWT secret.
"""

import argparse
import gzip
import logging
import sys
import zlib
from collections.abc import Iterable, Iterator
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from itertools import batched
from pathlib import Path
from typing import Any, BinaryIO

from sqlalchemy import and_, create_engine, func, or_, select, text
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.orm import Session

from app.db_config import DatabaseSettings
from app.models import OffProduct
from app.off_products import to_gtin, to_row, usable_values

logger = logging.getLogger("app.off_import")

# Any constant, other than the catalog import's (app/catalog_import.py)
ADVISORY_LOCK_KEY = 4_242_002
BATCH_SIZE = 1_000
# Eight times the longest line of the real export (122 kB): a file without line
# breaks must not be read into memory whole
MAX_LINE_BYTES = 1024 * 1024

ROMANIA = frozenset({"en:romania"})
# Open Food Facts' names for the countries of Europe, without Russia and Turkey
EUROPEAN = """
albania andorra austria belarus belgium bosnia-and-herzegovina bulgaria
croatia cyprus czech-republic denmark estonia european-union faroe-islands
finland france germany gibraltar greece guernsey hungary iceland ireland
isle-of-man italy jersey kosovo latvia liechtenstein lithuania luxembourg
malta moldova monaco montenegro netherlands north-macedonia norway poland
portugal romania san-marino serbia slovakia slovenia spain sweden switzerland
ukraine united-kingdom
"""
EUROPE = frozenset(f"en:{country}" for country in EUROPEAN.split())
REGIONS = {"romania": ROMANIA, "europe": EUROPE}

# The export's columns we read, under the names the API gives them
NUTRIMENTS = (
    "energy-kcal_100g",
    "energy-kj_100g",
    "proteins_100g",
    "carbohydrates_100g",
    "fat_100g",
)
FIELDS = ("product_name", "brands", "quantity", "last_modified_t")
COLUMNS = ("code", "countries_tags", *FIELDS, *NUTRIMENTS)


class BadExport(ValueError):
    """The file is not Open Food Facts' CSV export, or is cut short."""


class AlreadyRunning(Exception):
    """Another import holds the lock."""


@dataclass
class Counts:
    """What one import read and did."""

    read: int = 0
    malformed: int = 0  # lines without exactly the header's columns
    in_region: int = 0
    bad_barcode: int = 0
    unusable: int = 0  # no name, or a value missing or impossible
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0


# Reading


def lines(file: BinaryIO) -> Iterator[list[str]]:
    """Each line's fields. Tab-separated, and a quote is only a character."""
    try:
        while line := file.readline(MAX_LINE_BYTES + 1):
            if len(line) > MAX_LINE_BYTES:
                raise BadExport(f"a line is longer than {MAX_LINE_BYTES} bytes")
            yield line.decode("utf-8", "replace").rstrip("\r\n").split("\t")
    except (EOFError, gzip.BadGzipFile, zlib.error) as error:
        raise BadExport(f"not a whole gzip file: {error}") from error


def read_products(
    file: BinaryIO, countries: frozenset[str], exported_at: datetime, counts: Counts
) -> Iterator[OffProduct]:
    """The rows to write, from the decompressed export."""
    rows = lines(file)
    header = next(rows, [])
    missing = [column for column in COLUMNS if column not in header]
    if missing:
        raise BadExport(f"columns missing: {', '.join(missing)}")
    at = {column: header.index(column) for column in COLUMNS}
    for fields in rows:
        counts.read += 1
        if len(fields) != len(header):
            counts.malformed += 1
            continue
        if countries.isdisjoint(fields[at["countries_tags"]].split(",")):
            continue
        counts.in_region += 1
        gtin = to_gtin(fields[at["code"]])
        if gtin is None:
            counts.bad_barcode += 1
            continue
        product: dict[str, Any] = {name: fields[at[name]] for name in FIELDS}
        product["nutriments"] = {name: fields[at[name]] for name in NUTRIMENTS}
        row = to_row(gtin, product, exported_at, from_export=True)
        values, _ = usable_values(row)
        if row.name is None or None in values.values():
            counts.unusable += 1
            continue
        yield row


# Writing


def last_change(row: OffProduct) -> int:
    return row.off_last_modified or 0


def upsert_batch(
    session: Session, rows: Iterable[OffProduct], counts: Counts, dry_run: bool
) -> None:
    """Insert new products and replace older copies, in one statement, so a
    lookup saving the same product at the same time cannot be overwritten."""
    products: dict[str, OffProduct] = {}
    for row in rows:
        # An upsert may not touch a row twice: of a repeated code, the newest
        known = products.get(row.gtin)
        if known is None or last_change(row) > last_change(known):
            products[row.gtin] = row
    table = OffProduct.__table__
    stored = set(
        session.scalars(select(table.c.gtin).where(table.c.gtin.in_(products)))
    )
    if dry_run:
        counts.inserted += len(products) - len(stored)
        counts.unchanged += len(stored)
        session.rollback()
        return
    dialect = postgresql if session.get_bind().dialect.name == "postgresql" else sqlite
    insert = dialect.insert(table)
    new = {c.name: insert.excluded[c.name] for c in table.columns if not c.primary_key}
    new["name_ro"] = func.coalesce(insert.excluded.name_ro, table.c.name_ro)
    upsert = insert.on_conflict_do_update(
        index_elements=[table.c.gtin],
        set_=new,
        where=and_(
            table.c.fetched_at <= insert.excluded.fetched_at,
            func.coalesce(table.c.off_last_modified, 0)
            <= func.coalesce(insert.excluded.off_last_modified, 0),
            or_(*(table.c[name].is_distinct_from(v) for name, v in new.items())),
        ),
    ).returning(table.c.gtin)
    values = [
        {c.name: getattr(row, c.name) for c in table.columns}
        for row in products.values()
    ]
    written = set(session.scalars(upsert, values))
    session.commit()
    counts.inserted += len(written - stored)
    counts.updated += len(written & stored)
    counts.unchanged += len(products) - len(written)


def import_export(
    session: Session,
    path: Path,
    countries: frozenset[str] = ROMANIA,
    dry_run: bool = False,
    batch_size: int = BATCH_SIZE,
) -> Counts:
    """Import the file; the session must stay on one connection, which holds
    the lock. A dry run only reads: `inserted` is then the products not in
    the table yet, `unchanged` those it has."""
    modified = datetime.fromtimestamp(path.stat().st_mtime, UTC)
    # Never in the future: such a row would stay fresh for too long
    exported_at = min(modified, datetime.now(UTC))
    counts = Counts()
    postgres = session.get_bind().dialect.name == "postgresql"
    lock = {"key": ADVISORY_LOCK_KEY}
    if postgres and not session.scalar(text("SELECT pg_try_advisory_lock(:key)"), lock):
        raise AlreadyRunning
    session.commit()  # the lock is the connection's, not the transaction's
    try:
        with gzip.open(path, "rb") as file:
            rows = read_products(file, countries, exported_at, counts)
            for batch in batched(rows, batch_size, strict=False):
                upsert_batch(session, batch, counts, dry_run)
    finally:
        session.rollback()
        if postgres:
            session.execute(text("SELECT pg_advisory_unlock(:key)"), lock)
            session.commit()
    return counts


# Exit codes, as the catalog import's, so a failed Job says why
EXIT_OK = 0
EXIT_ERROR = 1  # anything unexpected; the traceback is in the log
EXIT_BAD_DATA = 2  # the file is missing, cut short or not the export
EXIT_DATABASE = 3  # the database refused or could not be reached; retry
EXIT_RUNNING = 4  # another import is running


def main(argv: list[str] | None = None) -> int:
    """Run the import; return one of the EXIT_* codes."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(prog="python -m app.off_import")
    parser.add_argument("file", type=Path, help="the CSV export, gzip-compressed")
    parser.add_argument("--region", choices=REGIONS, default="romania")
    parser.add_argument("--dry-run", action="store_true", help="write nothing")
    args = parser.parse_args(argv)
    engine = create_engine(DatabaseSettings().db_url, pool_pre_ping=True)
    try:
        with engine.connect() as connection, Session(connection) as session:
            counts = import_export(
                session, args.file, REGIONS[args.region], args.dry_run
            )
    except (OSError, BadExport) as error:
        logger.error("Stopped, batches already written stay: %s", error)
        return EXIT_BAD_DATA
    except (OperationalError, PoolTimeoutError) as error:
        logger.error("Database unavailable, batches written stay: %s", error)
        return EXIT_DATABASE
    except AlreadyRunning:
        logger.error("Another import is running, nothing written")
        return EXIT_RUNNING
    finally:
        engine.dispose()
    done = ", ".join(f"{name} {count}" for name, count in asdict(counts).items())
    logger.info("%s%s: %s", "dry run, " if args.dry_run else "", args.region, done)
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
