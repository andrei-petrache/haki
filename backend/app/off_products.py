"""What we keep of an Open Food Facts product, and what we change in it.

Shared by the live lookup (app/barcode.py) and the import of Open Food Facts'
export (app/off_import.py), so a product comes out the same either way.

The table is not a plain copy, so it is offered under the ODbL too (share-
alike; docs/legal/README.md, section 4). What to_row changes:
- only these fields are kept: barcode, name, Romanian name, brand, quantity,
  date of last change, and kcal, protein, carbohydrates and fat per 100 g;
- the barcode is the one asked for, zero-padded to 14 digits;
- a missing name is replaced by the English one;
- texts lose NUL characters and the spaces around them, get "?" for each
  half of a broken character (a lone surrogate), and are cut to 200
  characters, quantities to 100; one left empty is null;
- numbers written as text are read as numbers; what is no finite number is
  null, and so is a date of last change outside 1970-9999;
- missing kcal are worked out from kilojoules (kJ / 4.184).
Values no food could have (negative, or too high) are stored as given and
left out only of the answer.

Needs no settings: the import runs without the JWT secret, so never import
app.config or app.db here.
"""

import math
from datetime import datetime
from typing import Any

from sqlalchemy import String

from app.models import OffProduct
from app.schemas import MAX_CALORIES_PER_100G


def check_digit_ok(digits: str) -> bool:
    """GS1 mod 10: from the right, the digits before the check digit weigh
    3, 1, 3, 1..."""
    body, check = digits[:-1], int(digits[-1])
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def to_gtin(code: str) -> str | None:
    """The code as a GTIN-14 (zero-padded), so a UPC-A and the EAN-13 that
    is the same product share one row. None for anything else."""
    if not code.isascii() or not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return None
    return code.zfill(14) if check_digit_ok(code) else None


def number(value: Any) -> float | None:
    """A finite number from Open Food Facts' field, or None."""
    if isinstance(value, bool):
        return None
    try:
        result = float(value)
    # OverflowError: an integer of 310 digits or more, which JSON allows
    except TypeError, ValueError, OverflowError:
        return None
    return result if math.isfinite(result) else None


# The length of each text column of off_products, from the model itself
LENGTHS = {
    column.name: column.type.length
    for column in OffProduct.__table__.columns
    if isinstance(column.type, String) and column.type.length is not None
}
# 9999-12-31T23:59:59Z: past it a "Unix time" is no date we can show
MAX_UNIX_TIME = 253_402_300_799


def text(value: Any, column: str) -> str | None:
    """A string as PostgreSQL can store it in `column`: no NUL (text columns
    refuse it), no lone surrogate (not UTF-8), cut to the column's length."""
    if not isinstance(value, str):
        return None
    clean = value.replace("\x00", "").encode("utf-8", "replace").decode("utf-8")
    return clean.strip()[: LENGTHS[column]].strip() or None


def unix_time(value: Any) -> int | None:
    """Seconds since 1970 from Open Food Facts, or None if no plausible date."""
    seconds = number(value)
    if seconds is None or not 0 <= seconds <= MAX_UNIX_TIME:
        return None
    return int(seconds)


def to_row(
    gtin: str, product: dict[str, Any], now: datetime, from_export: bool = False
) -> OffProduct:
    """What Open Food Facts gave, cut to what the columns can hold: a product
    they could not store would fail every lookup of it. The module's docstring
    lists every change made here, and the legal texts rely on it."""
    nutriments = product.get("nutriments")
    if not isinstance(nutriments, dict):
        nutriments = {}
    kcal = number(nutriments.get("energy-kcal_100g"))
    if kcal is None:
        kilojoules = number(nutriments.get("energy-kj_100g"))
        kcal = None if kilojoules is None else kilojoules / 4.184
    return OffProduct(
        gtin=gtin,
        name=text(product.get("product_name"), "name")
        or text(product.get("product_name_en"), "name"),
        name_ro=text(product.get("product_name_ro"), "name_ro"),
        brand=text(product.get("brands"), "brand"),
        quantity=text(product.get("quantity"), "quantity"),
        calories_per_100g=kcal,
        protein_per_100g=number(nutriments.get("proteins_100g")),
        carbs_per_100g=number(nutriments.get("carbohydrates_100g")),
        fat_per_100g=number(nutriments.get("fat_100g")),
        off_last_modified=unix_time(product.get("last_modified_t")),
        fetched_at=now,
        # Always set: a lookup that refreshes an imported row clears the mark
        from_export=from_export,
    )


def usable_values(row: OffProduct) -> tuple[dict[str, float | None], list[str]]:
    """The row's values per 100 g with those no food could have as None, and
    the names of the ones left out."""
    values = {
        "calories_per_100g": row.calories_per_100g,
        "protein_per_100g": row.protein_per_100g,
        "carbs_per_100g": row.carbs_per_100g,
        "fat_per_100g": row.fat_per_100g,
    }
    bounds = {"calories_per_100g": MAX_CALORIES_PER_100G}
    macros = ("protein_per_100g", "carbs_per_100g", "fat_per_100g")
    given = {field: value for field, value in values.items() if value is not None}
    if any(value < 0 for value in given.values()):
        # The entry is wrong and we cannot tell where else, so no value of it
        # is used; in the sum below, a negative one would hide an excess
        out = list(given)
    else:
        out = [field for field, v in given.items() if v > bounds.get(field, 100)]
        if sum(given.get(m, 0) for m in macros) > 100:
            out += [m for m in macros if m in given and m not in out]
    for field in out:
        values[field] = None
    return values, out
