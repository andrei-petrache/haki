"""Barcode lookup through Open Food Facts (phase 5).

GET /barcode/{code} answers a product's name and nutrients per 100 g, from
Open Food Facts, credited, under the ODbL. It creates no food: the client
fills the usual "new food" form with it and the user saves their own food,
which keeps the barcode, and so the credit (app.foods.credit_for).

Products are cached in `off_products`, a database of their own, never mixed
with our catalog or users' foods. Only products found are stored; a code
Open Food Facts lacks is remembered for a day in memory, so made-up codes
cannot grow the table.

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

The call to Open Food Facts goes to one fixed host, with no redirects, 5 s
for the whole answer to arrive (fetch_off says what that does not bound) and
at most 512 KB read; the path holds only digits.

Calls are capped per pod (OFF_REQUESTS_PER_MINUTE, 2: Open Food Facts allows
15 a minute per IP address, which every pod of prod and staging shares;
app/config.py has the count), and lookups per user and pod (30 a minute;
saving a food with a new barcode is one too, app.foods.gtin_to_keep).
Both caps live in memory: with N pods they allow N times as much, still a
fixed bound. At most 8 calls run at once per
pod, so a slow Open Food Facts cannot take the threads every other request
needs; one more is answered at once, as if it were unreachable.

When Open Food Facts cannot be reached, a cached product up to 180 days old
is served, marked stale.

No barcode is logged: what a person scans is what they eat. This module logs
none, and Nginx's access log writes "-" for the code in the request's path
(frontend/nginx.conf, checked by scripts/check-log-privacy.sh).
"""

import http.client
import io
import json
import math
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
from collections import OrderedDict, deque
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import String, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.config import settings
from app.errors import ApiError, ErrorCode
from app.models import Food, OffProduct
from app.schemas import MAX_CALORIES_PER_100G, SourceCredit
from app.version import API_VERSION

OFF_HOST = "https://world.openfoodfacts.org"
FIELDS = (
    "code,product_name,product_name_en,product_name_ro,brands,quantity,"
    "nutriments,last_modified_t"
)
# Names the app and its version, never a person or an address
USER_AGENT = f"Haki/{API_VERSION} (open-source nutrition app)"
# Connecting times out after TIMEOUT_SECONDS per address; the whole answer,
# headers and body, must have arrived DEADLINE_SECONDS after the call began.
# fetch_off says what neither bounds
TIMEOUT_SECONDS = 5
DEADLINE_SECONDS = 5
CHUNK_BYTES = 64 * 1024
MAX_RESPONSE_BYTES = 512 * 1024
FRESH = timedelta(days=30)
STALE_AT_MOST = timedelta(days=180)
NOT_FOUND_FOR = timedelta(days=1)
NOT_FOUND_MAX = 10_000
LOOKUPS_PER_USER_PER_MINUTE = 30
# Of the 40 threads all sync routes share (anyio's default), how many may wait
# for Open Food Facts at once
CALLS_AT_ONCE = 8
SOURCE = {
    "key": "open-food-facts",
    "license": "ODbL-1.0",
    "attribution": "Open Food Facts contributors",
}


def require_enabled() -> None:
    """Off, the endpoint answers as if it did not exist."""
    if not settings.barcode_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")


router = APIRouter(
    prefix="/barcode", tags=["barcode"], dependencies=[Depends(require_enabled)]
)


# Codes


def check_digit_ok(digits: str) -> bool:
    """GS1 mod 10: from the right, the digits before the check digit weigh
    3, 1, 3, 1..."""
    body, check = digits[:-1], int(digits[-1])
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def normalize(code: str) -> str:
    """The code as a GTIN-14 (zero-padded), so a UPC-A and the EAN-13 that
    is the same product share one cache entry. 422 for anything else."""
    if not code.isascii() or not code.isdigit() or len(code) not in (8, 12, 13, 14):
        raise ApiError(ErrorCode.INVALID_BARCODE)
    if not check_digit_ok(code):
        raise ApiError(ErrorCode.INVALID_BARCODE)
    return code.zfill(14)


def off_code(gtin: str) -> str:
    """The form Open Food Facts files a product under: EAN-8 for a padded
    EAN-8, else EAN-13 when the GTIN-14 starts with 0."""
    if gtin.startswith("000000"):
        return gtin[6:]
    return gtin[1:] if gtin.startswith("0") else gtin


def credit(gtin: str) -> SourceCredit:
    """The credit the ODbL asks for, linking to the product's page."""
    return SourceCredit(**SOURCE, url=f"{OFF_HOST}/product/{off_code(gtin)}")


# Limits, in memory per pod


class PerMinute:
    """At most `limit` events a minute per key (a sliding window)."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.lock = threading.Lock()
        self.events: dict[Any, deque[float]] = {}

    def take(self, key: Any = None) -> bool:
        now = time.monotonic()
        with self.lock:
            window = self.events.setdefault(key, deque())
            while window and now - window[0] >= 60:
                window.popleft()
            if len(window) >= self.limit:
                return False
            window.append(now)
            return True


per_user = PerMinute(LOOKUPS_PER_USER_PER_MINUTE)
toward_off = PerMinute(settings.off_requests_per_minute)
off_slots = threading.BoundedSemaphore(CALLS_AT_ONCE)


class NotFound:
    """Codes Open Food Facts lacks, for a day; the oldest go first past the cap."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.until: OrderedDict[str, float] = OrderedDict()

    def add(self, gtin: str) -> None:
        with self.lock:
            self.until[gtin] = time.monotonic() + NOT_FOUND_FOR.total_seconds()
            self.until.move_to_end(gtin)
            while len(self.until) > NOT_FOUND_MAX:
                self.until.popitem(last=False)

    def __contains__(self, gtin: object) -> bool:
        with self.lock:
            expiry = self.until.get(gtin)  # type: ignore[arg-type]
            if expiry is None:
                return False
            if expiry < time.monotonic():
                del self.until[gtin]  # type: ignore[arg-type]
                return False
            return True


not_found = NotFound()


# Open Food Facts


class OffUnavailable(Exception):
    """Open Food Facts could not answer: down, slow, too big or garbled."""


class NoRedirects(urllib.request.HTTPRedirectHandler):
    """Leaves every redirect the HTTP error it is, without reading Location.

    Refusing it in redirect_request would be too late: urllib parses Location
    first, and a malformed one raises a bare ValueError."""

    def http_error_302(self, *args: Any) -> None:
        return None

    http_error_301 = http_error_303 = http_error_302
    http_error_307 = http_error_308 = http_error_302


class DeadlineReader(io.RawIOBase):
    """A socket's stream whose every read gets only the time left.

    A socket timeout alone bounds each read, not their sum: a server sending
    a byte every few seconds would hold the request's thread, and its slot,
    for as long as it likes."""

    def __init__(self, sock: socket.socket, stream: io.RawIOBase, deadline: float):
        self.sock = sock
        self.stream = stream
        self.deadline = deadline

    def readable(self) -> bool:
        return True

    def readinto(self, buffer: Any) -> int | None:
        left = self.deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError
        self.sock.settimeout(left)
        return self.stream.readinto(buffer)

    def close(self) -> None:
        self.stream.close()
        super().close()


class DeadlineResponse(http.client.HTTPResponse):
    """A response read through DeadlineReader from its status line on."""

    def __init__(self, sock: socket.socket, *args: Any, deadline: float, **kwargs: Any):
        super().__init__(sock, *args, **kwargs)
        self.fp = io.BufferedReader(DeadlineReader(sock, self.fp.detach(), deadline))


def with_deadline(
    connection: type[http.client.HTTPConnection], host: str, **options: Any
) -> http.client.HTTPConnection:
    made = connection(host, **options)
    deadline = time.monotonic() + DEADLINE_SECONDS
    made.response_class = partial(DeadlineResponse, deadline=deadline)
    return made


class DeadlineHTTP(urllib.request.HTTPHandler):
    def http_open(self, request: urllib.request.Request) -> Any:
        return self.do_open(partial(with_deadline, http.client.HTTPConnection), request)


class DeadlineHTTPS(urllib.request.HTTPSHandler):
    def __init__(self) -> None:
        self.tls = ssl.create_default_context()  # verifies certificate and name
        super().__init__(context=self.tls)

    def https_open(self, request: urllib.request.Request) -> Any:
        connection = partial(with_deadline, http.client.HTTPSConnection)
        return self.do_open(connection, request, context=self.tls)


opener = urllib.request.build_opener(NoRedirects, DeadlineHTTP, DeadlineHTTPS)


def read_body(response: http.client.HTTPResponse) -> bytes:
    """The body, a chunk at a time, given up past the size cap."""
    chunks: list[bytes] = []
    size = 0
    while True:
        chunk = response.read1(CHUNK_BYTES)
        if not chunk:
            break
        chunks.append(chunk)
        size += len(chunk)
        if size > MAX_RESPONSE_BYTES:
            raise OffUnavailable("response too large")
    if response.length:  # Content-Length promised more than came
        raise OffUnavailable("body cut short")
    return b"".join(chunks)


def fetch_off(code: str) -> dict[str, Any] | None:
    """The product's JSON from Open Food Facts, or None if it has none.
    `code` holds digits only (normalize), so the URL can name nothing else.

    Its thread is held for DEADLINE_SECONDS at most once connected, however
    slowly the answer drips in. Before that, the call can take longer:
    - DNS has no limit of ours: the lookup takes no timeout, so the system's
      resolver decides how long it lasts;
    - the TCP connection gets TIMEOUT_SECONDS per address the name has, tried
      one after another, and the TLS handshake TIMEOUT_SECONDS more.
    Time spent there counts: past the deadline the answer is not read."""
    url = f"{OFF_HOST}/api/v2/product/{code}?fields={FIELDS}"
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = read_body(response)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise OffUnavailable(f"HTTP {error.code}") from error
    except TimeoutError as error:
        raise OffUnavailable("too slow") from error
    # A garbled status line, an overlong header or a body cut short raise
    # http.client's HTTPException, which is no OSError
    except (
        urllib.error.URLError,
        http.client.HTTPException,
        OSError,
    ) as error:
        raise OffUnavailable(type(error).__name__) from error
    try:
        data = json.loads(body)
    # RecursionError: nested deeper than the parser can follow
    except (ValueError, RecursionError) as error:
        raise OffUnavailable("not JSON") from error
    if not isinstance(data, dict):
        raise OffUnavailable("not an object")
    # API v2 answers status 1 and the product, or status 0 (with HTTP 404 for
    # an unknown code, 200 for one it finds invalid). Any other answer says
    # nothing about the product: it must not cost us the copy we have.
    found, product = data.get("status"), data.get("product")
    if type(found) is int and found == 0:  # False == 0, but is no such answer
        return None
    if type(found) is not int or found != 1 or not isinstance(product, dict):
        raise OffUnavailable("unexpected answer")
    return product


def ask_off(code: str) -> dict[str, Any] | None:
    """fetch_off within our limits: past one, unavailable without a call.

    The slot comes first, so a lookup refused for want of one does not count
    against the calls per minute."""
    if not off_slots.acquire(blocking=False):
        raise OffUnavailable("too many calls at once")
    try:
        if not toward_off.take():
            raise OffUnavailable("too many calls this minute")
        return fetch_off(code)
    finally:
        off_slots.release()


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


def to_row(gtin: str, product: dict[str, Any], now: datetime) -> OffProduct:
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
    )


# The answer


class OwnFood(BaseModel):
    id: int
    name: str


class BarcodeResponse(BaseModel):
    barcode: str
    name: str | None
    name_ro: str | None
    brand: str | None
    quantity: str | None
    # Each null when Open Food Facts lacks it or it is outside what a food
    # may hold (out_of_range names those; all of them when one is negative):
    # the form never gets a value POST /foods would refuse
    calories_per_100g: float | None
    protein_per_100g: float | None
    carbs_per_100g: float | None
    fat_per_100g: float | None
    # All four values present
    complete: bool
    out_of_range: list[str]
    # Open Food Facts could not be reached: this is the copy we had
    # (not since when: that would hint at when somebody scanned it)
    stale: bool
    source: SourceCredit
    # The user's own food made from this product (the newest, if several), to
    # offer instead of a duplicate
    own_food: OwnFood | None = None


def to_response(row: OffProduct, stale: bool) -> BarcodeResponse:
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
    return BarcodeResponse(
        barcode=off_code(row.gtin),
        name=row.name,
        name_ro=row.name_ro,
        brand=row.brand,
        quantity=row.quantity,
        **values,
        complete=all(value is not None for value in values.values()),
        out_of_range=out,
        stale=stale,
        source=credit(row.gtin),
    )


def age(row: OffProduct, now: datetime) -> timedelta:
    fetched = row.fetched_at
    if fetched.tzinfo is None:  # SQLite drops the zone; it is UTC
        fetched = fetched.replace(tzinfo=UTC)
    return now - fetched


def stale_or_unavailable(row: OffProduct | None, now: datetime) -> BarcodeResponse:
    if row is not None and age(row, now) <= STALE_AT_MOST:
        return to_response(row, stale=True)
    raise ApiError(ErrorCode.BARCODE_UNAVAILABLE)


def save(session: Session, row: OffProduct) -> OffProduct:
    """Insert or refresh the product; two lookups at once keep one row."""
    merged = session.merge(row)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        merged = session.merge(row)
        session.commit()
    return merged


def own_food(session: Session, user_id: int, gtin: str) -> OwnFood | None:
    """The user's newest food made from the product; never another user's."""
    food = session.scalar(
        select(Food)
        .where(Food.user_id == user_id, Food.off_gtin == gtin)
        .order_by(Food.id.desc())
        .limit(1)
    )
    return None if food is None else OwnFood(id=food.id, name=food.name)


@router.get("/{code}", response_model=BarcodeResponse)
def look_up(
    code: str, current_user: CurrentUser, session: SessionDep
) -> BarcodeResponse:
    """A product by its barcode (EAN-8, UPC-A, EAN-13 or GTIN-14), and the
    food the user already made from it, if any."""
    gtin = normalize(code)
    user_id = current_user.id
    answer = find_product(session, user_id, gtin)
    # Read last: no connection is held while Open Food Facts answers
    answer.own_food = own_food(session, user_id, gtin)
    return answer


def find_product(session: Session, user_id: int, gtin: str) -> BarcodeResponse:
    """The product from the cache or from Open Food Facts, or an ApiError.

    May end the session's transaction: call it before changing anything."""
    if not per_user.take(user_id):
        raise ApiError(ErrorCode.BARCODE_RATE_LIMITED)
    now = datetime.now(UTC)
    row = session.get(OffProduct, gtin)
    if row is not None and age(row, now) < FRESH:
        return to_response(row, stale=False)
    if gtin in not_found:
        raise ApiError(ErrorCode.PRODUCT_NOT_FOUND)
    # The call may take TIMEOUT_SECONDS: end the transaction first, so the
    # pooled connection is not held while we wait. The copy we had stays
    # usable, detached, for a stale answer; writes take a fresh transaction.
    if row is not None:
        session.expunge(row)
    session.rollback()
    try:
        product = ask_off(off_code(gtin))
    except OffUnavailable:
        return stale_or_unavailable(row, now)
    if product is None:
        not_found.add(gtin)
        if row is not None:
            session.execute(delete(OffProduct).where(OffProduct.gtin == gtin))
            session.commit()
        raise ApiError(ErrorCode.PRODUCT_NOT_FOUND)
    return to_response(save(session, to_row(gtin, product, now)), stale=False)
