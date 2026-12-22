"""Barcode lookup through Open Food Facts (app/barcode.py). Open Food Facts
itself is never called: fetch_off is replaced, or pointed at a local server."""

import json
import threading
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, ClassVar

import pytest
from annotated_types import Le
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import barcode, off_products
from app.config import Settings, settings
from app.db import get_session
from app.main import app
from app.models import Base, OffProduct
from app.version import API_VERSION

EAN13 = "5901234123457"  # GS1's own example, valid check digit
UPCA = "036000291452"  # the UPC-A on GS1's example, check digit 2
PRODUCT = {
    "code": EAN13,
    "product_name": "Iaurt grecesc 10%",
    "product_name_ro": "Iaurt grecesc 10%",
    "brands": "Olympus",
    "quantity": "400 g",
    "nutriments": {
        "energy-kcal_100g": 120,
        "proteins_100g": 5,
        "carbohydrates_100g": 4,
        "fat_100g": 10,
    },
    "last_modified_t": 1700000000,
}


@pytest.fixture(autouse=True)
def enabled(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """On, with fresh limits and memory for every test."""
    monkeypatch.setattr(settings, "barcode_enabled", True)
    monkeypatch.setattr(barcode, "per_user", barcode.PerMinute(30))
    monkeypatch.setattr(barcode, "toward_off", barcode.PerMinute(45))
    monkeypatch.setattr(barcode, "not_found", barcode.NotFound())
    slots = threading.BoundedSemaphore(barcode.CALLS_AT_ONCE)
    monkeypatch.setattr(barcode, "off_slots", slots)
    yield


@pytest.fixture
def off(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Open Food Facts answering PRODUCT for EAN13 and nothing else; the
    list collects the codes asked for."""
    asked: list[str] = []

    def fake(code: str) -> dict[str, Any] | None:
        asked.append(code)
        return dict(PRODUCT) if code == EAN13 else None

    monkeypatch.setattr(barcode, "fetch_off", fake)
    return asked


def look_up(client: TestClient, headers: dict[str, str], code: str) -> Any:
    return client.get(f"/barcode/{code}", headers=headers)


def rows(session: Session) -> int:
    return session.scalar(select(func.count()).select_from(OffProduct)) or 0


# Codes


@pytest.mark.parametrize(
    ("code", "gtin"),
    [
        (EAN13, "0" + EAN13),
        (UPCA, "00" + UPCA),
        ("96385074", "000000" + "96385074"),  # EAN-8
        ("0" + EAN13, "0" + EAN13),  # already GTIN-14
    ],
)
def test_codes_become_gtin_14(code: str, gtin: str) -> None:
    assert barcode.normalize(code) == gtin


@pytest.mark.parametrize(
    "code", ["5901234123458", "12345", "590123412345a", "٥٩٠١٢٣٤١٢٣٤٥٧", "1" * 15]
)
def test_bad_codes_are_refused(
    client: TestClient, auth_headers: dict[str, str], off: list[str], code: str
) -> None:
    response = look_up(client, auth_headers, code)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_barcode"
    assert off == []


def test_a_upc_a_and_its_ean_13_are_one_product(
    client: TestClient, auth_headers: dict[str, str], off: list[str], session: Session
) -> None:
    upc_as_ean = "0" + UPCA

    look_up(client, auth_headers, UPCA)
    look_up(client, auth_headers, upc_as_ean)

    assert off == [upc_as_ean]  # asked once, in Open Food Facts' form


# Found


def test_a_product_is_answered_credited_and_cached(
    client: TestClient, auth_headers: dict[str, str], off: list[str], session: Session
) -> None:
    first = look_up(client, auth_headers, EAN13)
    again = look_up(client, auth_headers, EAN13)

    body = first.json()
    assert first.status_code == again.status_code == 200
    assert (body["name"], body["brand"], body["quantity"]) == (
        "Iaurt grecesc 10%",
        "Olympus",
        "400 g",
    )
    assert body["calories_per_100g"] == 120 and body["fat_per_100g"] == 10
    assert body["complete"] is True and body["stale"] is False
    assert "fetched_at" not in body  # when somebody scanned it
    assert body["source"] == {
        "key": "open-food-facts",
        "license": "ODbL-1.0",
        "attribution": "Open Food Facts contributors",
        "url": f"https://world.openfoodfacts.org/product/{EAN13}",
    }
    assert off == [EAN13]  # the second came from the cache
    assert rows(session) == 1


def test_values_a_food_could_not_hold_are_left_out(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    odd = dict(
        PRODUCT,
        nutriments={
            "energy-kcal_100g": 2000,
            "proteins_100g": 60,
            "carbohydrates_100g": 50,
            "fat_100g": -1,
        },
    )
    monkeypatch.setattr(barcode, "fetch_off", lambda code: odd)

    body = look_up(client, auth_headers, EAN13).json()

    assert body["calories_per_100g"] is None
    assert body["fat_per_100g"] is None
    # 60 + 50 > 100 g: neither can be right
    assert body["protein_per_100g"] is None and body["carbs_per_100g"] is None
    assert body["complete"] is False
    assert set(body["out_of_range"]) == {
        "calories_per_100g",
        "protein_per_100g",
        "carbs_per_100g",
        "fat_per_100g",
    }


@pytest.mark.parametrize(
    ("kcal", "protein", "carbs", "fat"),
    [
        (500, -50, 90, 60),  # sums to 100, with 150 g of carbs and fat
        (500, -1, 50, 10),
        (-5, 5, 4, 10),
    ],
)
def test_a_negative_value_makes_the_others_unusable(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    kcal: float,
    protein: float,
    carbs: float,
    fat: float,
) -> None:
    nutriments = {
        "energy-kcal_100g": kcal,
        "proteins_100g": protein,
        "carbohydrates_100g": carbs,
        "fat_100g": fat,
    }
    odd = dict(PRODUCT, nutriments=nutriments)
    monkeypatch.setattr(barcode, "fetch_off", lambda code: odd)

    body = look_up(client, auth_headers, EAN13).json()

    fields = {f"{n}_per_100g" for n in ("calories", "protein", "carbs", "fat")}
    assert {field for field in fields if body[field] is None} == fields
    assert set(body["out_of_range"]) == fields


def test_kilojoules_stand_in_for_missing_kcal(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    kj_only = dict(PRODUCT, nutriments={"energy-kj_100g": 418.4, "fat_100g": 1})
    monkeypatch.setattr(barcode, "fetch_off", lambda code: kj_only)

    body = look_up(client, auth_headers, EAN13).json()

    assert body["calories_per_100g"] == pytest.approx(100)
    assert body["protein_per_100g"] is None  # missing stays missing, never 0
    assert body["complete"] is False and body["out_of_range"] == []


# What PostgreSQL could not store, or no column could hold
BAD = dict(
    PRODUCT,
    product_name="Iaurt\x00 grecesc",
    product_name_ro=" \x00 ",
    brands="Olym\ud800pus",
    quantity="1 kg " * 100,
    last_modified_t=1e30,
)


def test_a_product_is_cut_to_what_its_columns_hold() -> None:
    row = off_products.to_row("0" + EAN13, BAD, datetime.now(UTC))

    assert row.name == "Iaurt grecesc"
    assert row.name_ro is None  # nothing left once the NUL is gone
    assert row.brand == "Olym?pus"
    assert row.quantity is not None and len(row.quantity) <= 100
    assert row.off_last_modified is None


def test_every_text_column_has_a_known_length() -> None:
    assert off_products.LENGTHS == {
        "gtin": 14,
        "name": 200,
        "name_ro": 200,
        "brand": 200,
        "quantity": 100,
    }


@pytest.mark.parametrize("value", [1e30, -1, float("inf"), "soon", True, None])
def test_an_implausible_last_change_is_kept_as_none(value: Any) -> None:
    assert off_products.unix_time(value) is None


def test_a_plausible_last_change_is_kept() -> None:
    assert off_products.unix_time("1700000000") == 1_700_000_000


def test_a_product_with_odd_fields_is_answered(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(barcode, "fetch_off", lambda code: dict(BAD))

    response = look_up(client, auth_headers, EAN13)

    assert response.status_code == 200
    assert response.json()["name"] == "Iaurt grecesc"


# The shortest integer float() refuses, and the longest json.loads reads
@pytest.mark.parametrize("digits", [310, 4300])
def test_an_integer_too_big_for_a_float_is_left_out(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    digits: int,
) -> None:
    huge = json.loads("9" * digits)
    nutriments = dict(PRODUCT["nutriments"], proteins_100g=huge)
    odd = dict(PRODUCT, nutriments=nutriments, last_modified_t=huge)
    monkeypatch.setattr(barcode, "fetch_off", lambda code: odd)

    response = look_up(client, auth_headers, EAN13)

    assert response.status_code == 200
    body = response.json()
    assert off_products.unix_time(huge) is None
    assert body["protein_per_100g"] is None and body["calories_per_100g"] == 120


def test_all_pods_together_stay_below_what_open_food_facts_allows() -> None:
    cap = Settings.model_fields["off_requests_per_minute"]
    most = next(rule.le for rule in cap.metadata if isinstance(rule, Le))
    # Prod's 2 replicas and staging's 1, all replaced within one minute
    pods = 2 * (2 + 1)

    assert cap.default <= most
    assert pods * most < 15


@pytest.mark.parametrize("cached", [False, True])
def test_past_the_cap_on_calls_open_food_facts_is_not_asked(
    client: TestClient,
    auth_headers: dict[str, str],
    off: list[str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    cached: bool,
) -> None:
    other = "4006381333931"
    if cached:
        old = datetime.now(UTC) - timedelta(days=40)
        session.add(off_products.to_row("0" + other, PRODUCT, old))
        session.commit()
    monkeypatch.setattr(barcode, "toward_off", barcode.PerMinute(1))
    look_up(client, auth_headers, EAN13)  # spends the one call

    response = look_up(client, auth_headers, other)

    assert off == [EAN13]
    if cached:
        assert response.status_code == 200 and response.json()["stale"] is True
    else:
        assert response.status_code == 503
        assert response.json()["code"] == "barcode_unavailable"


@pytest.mark.parametrize("cached", [False, True])
def test_with_every_slot_taken_a_lookup_is_answered_without_a_call(
    client: TestClient,
    auth_headers: dict[str, str],
    off: list[str],
    session: Session,
    cached: bool,
) -> None:
    if cached:
        old = datetime.now(UTC) - timedelta(days=40)
        session.add(off_products.to_row("0" + EAN13, PRODUCT, old))
        session.commit()
    for _ in range(barcode.CALLS_AT_ONCE):  # as many calls under way
        assert barcode.off_slots.acquire(blocking=False)

    refused = look_up(client, auth_headers, EAN13)

    if cached:
        assert refused.status_code == 200 and refused.json()["stale"] is True
    else:
        assert refused.status_code == 503
        assert refused.json()["code"] == "barcode_unavailable"
    assert off == []
    assert barcode.toward_off.events == {}  # not counted as a call
    assert "0" + EAN13 not in barcode.not_found
    barcode.off_slots.release()  # one call ends: the same code is asked for
    assert look_up(client, auth_headers, EAN13).json()["stale"] is False
    assert off == [EAN13]


@pytest.mark.parametrize("calls_a_minute", [0, 45])
def test_a_failed_or_capped_call_gives_its_slot_back(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    calls_a_minute: int,
) -> None:
    def down(code: str) -> None:
        raise barcode.OffUnavailable("timeout")

    monkeypatch.setattr(barcode, "fetch_off", down)
    monkeypatch.setattr(barcode, "toward_off", barcode.PerMinute(calls_a_minute))

    look_up(client, auth_headers, EAN13)

    for _ in range(barcode.CALLS_AT_ONCE):
        assert barcode.off_slots.acquire(blocking=False)


def test_the_memory_of_unknown_codes_keeps_the_newest_10_000() -> None:
    memory = barcode.NotFound()
    codes = [f"{n:014d}" for n in range(barcode.NOT_FOUND_MAX + 1)]

    for code in codes:
        memory.add(code)

    assert barcode.NOT_FOUND_MAX == 10_000
    assert len(memory.until) == 10_000
    assert codes[0] not in memory  # the oldest went first
    assert codes[1] in memory and codes[-1] in memory


@pytest.fixture
def request_sessions(client: TestClient) -> Iterator[list[Session]]:
    """The sessions the app's requests use, collected as they are opened."""
    opened: list[Session] = []
    inner = app.dependency_overrides[get_session]

    def recording() -> Iterator[Session]:
        for request_session in inner():
            opened.append(request_session)
            yield request_session

    app.dependency_overrides[get_session] = recording
    yield opened
    app.dependency_overrides[get_session] = inner


def test_no_database_connection_is_held_while_open_food_facts_answers(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    request_sessions: list[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    old = datetime.now(UTC) - timedelta(days=40)
    session.add(off_products.to_row("0" + EAN13, PRODUCT, old))
    session.commit()
    during: list[bool] = []

    def slow(code: str) -> dict[str, Any]:
        during.append(request_sessions[-1].in_transaction())
        return dict(PRODUCT, product_name="Iaurt grecesc 2%")

    monkeypatch.setattr(barcode, "fetch_off", slow)

    body = look_up(client, auth_headers, EAN13).json()

    assert during == [False]  # the cache was read and its transaction ended
    assert body["name"] == "Iaurt grecesc 2%" and body["stale"] is False
    session.expire_all()
    refreshed = session.get(OffProduct, "0" + EAN13)
    assert refreshed is not None and refreshed.name == "Iaurt grecesc 2%"
    assert rows(session) == 1


def test_a_product_open_food_facts_dropped_leaves_the_cache(
    client: TestClient, auth_headers: dict[str, str], off: list[str], session: Session
) -> None:
    gone = "4006381333931"
    old = datetime.now(UTC) - timedelta(days=40)
    session.add(off_products.to_row("0" + gone, PRODUCT, old))
    session.commit()

    response = look_up(client, auth_headers, gone)

    assert response.status_code == 404
    assert response.json()["code"] == "product_not_found"
    assert rows(session) == 0


# Not found, unavailable, limits


def test_an_unknown_code_is_not_stored_and_not_asked_again_for_a_day(
    client: TestClient, auth_headers: dict[str, str], off: list[str], session: Session
) -> None:
    unknown = "4006381333931"

    first = look_up(client, auth_headers, unknown)
    again = look_up(client, auth_headers, unknown)

    assert first.status_code == again.status_code == 404
    assert first.json()["code"] == "product_not_found"
    assert off == [unknown]
    assert rows(session) == 0  # made-up codes never grow the table


def test_without_open_food_facts_an_old_copy_is_served_stale(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session.add(
        off_products.to_row(
            "0" + EAN13, PRODUCT, datetime.now(UTC) - timedelta(days=40)
        )
    )
    session.commit()

    def down(code: str) -> None:
        raise barcode.OffUnavailable("timeout")

    monkeypatch.setattr(barcode, "fetch_off", down)

    body = look_up(client, auth_headers, EAN13).json()

    assert body["stale"] is True and body["name"] == "Iaurt grecesc 10%"


@pytest.mark.parametrize("days_old", [None, 200])
def test_without_open_food_facts_and_a_usable_copy_it_is_unavailable(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    days_old: int | None,
) -> None:
    if days_old is not None:
        fetched = datetime.now(UTC) - timedelta(days=days_old)
        session.add(off_products.to_row("0" + EAN13, PRODUCT, fetched))
        session.commit()

    def down(code: str) -> None:
        raise barcode.OffUnavailable("timeout")

    monkeypatch.setattr(barcode, "fetch_off", down)

    response = look_up(client, auth_headers, EAN13)

    assert response.status_code == 503
    assert response.json()["code"] == "barcode_unavailable"


def test_lookups_per_user_are_capped(
    client: TestClient,
    auth_headers: dict[str, str],
    other_auth_headers: dict[str, str],
    off: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(barcode, "per_user", barcode.PerMinute(2))

    statuses = [look_up(client, auth_headers, EAN13).status_code for _ in range(3)]
    theirs = look_up(client, other_auth_headers, EAN13)

    assert statuses == [200, 200, 429]
    assert theirs.status_code == 200


def test_off_and_without_login(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get(f"/barcode/{EAN13}").status_code == 401
    monkeypatch.setattr(settings, "barcode_enabled", False)
    assert look_up(client, auth_headers, EAN13).status_code == 404


# The HTTP client, against a local server


# Well-formed JSON that is neither a product nor "no such product"
UNEXPECTED: dict[str, Any] = {
    "empty": {},
    "error": {"error": "try again later"},
    "product-list": {"status": 1, "product": []},
    "no-product": {"status": 1},
    "no-status": {"product": PRODUCT},
    "status-false": {"status": False},
    "status-null": {"status": None},
}


REDIRECTS = [301, 302, 303, 307, 308]


class Handler(BaseHTTPRequestHandler):
    # The User-Agent of every request it was sent
    agents: ClassVar[list[str]] = []

    def log_message(self, *args: Any) -> None:
        pass

    def do_GET(self) -> None:  # noqa: N802
        Handler.agents.append(self.headers.get("User-Agent", ""))
        if "redirect" in self.path:
            code = next(c for c in REDIRECTS if str(c) in self.path)
            self.send_response(code)
            malformed = "malformed" in self.path
            to = "http://[bad" if malformed else f"http://{self.headers['Host']}/"
            self.send_header("Location", to)
            self.end_headers()
            return
        if self.broken():
            return
        if "huge" in self.path:
            body = b"x" * (barcode.MAX_RESPONSE_BYTES + 10)
        else:
            body = json.dumps(self.answer()).encode()
        # Open Food Facts says 404 for an unknown code, 200 for an invalid one
        self.send_response(404 if "unknown" in self.path else 200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def answer(self) -> dict[str, Any]:
        for name, answer in UNEXPECTED.items():
            if name in self.path:
                return answer
        if "unknown" in self.path:
            return {"code": "1", "status": 0, "status_verbose": "product not found"}
        if "invalid" in self.path:
            verbose = "no code or invalid code"
            return {"code": "1", "status": 0, "status_verbose": verbose}
        return {"status": 1, "product": PRODUCT}

    def broken(self) -> bool:
        """Answers the ways a server can break HTTP or JSON, if asked to."""
        if "bad-status" in self.path:
            self.wfile.write(b"NONSENSE\r\n\r\n")
        elif "long-header" in self.path:
            self.send_response(200)
            self.send_header("X-Long", "a" * 70_000)
            self.end_headers()
        elif "cut-short" in self.path:
            self.send_response(200)
            self.send_header("Content-Length", "1000")
            self.end_headers()
            self.wfile.write(b'{"status": 1')
        elif "too-deep" in self.path:
            body = b"[" * 200_000  # under the size cap, past the parser's depth
            self.send_response(200)
            self.end_headers()
            self.wfile.write(body)
        elif "drip" in self.path:
            self.send_response(200)
            if "body" in self.path:
                self.send_header("Content-Length", "100")
                self.end_headers()
            else:  # a header that never ends
                self.flush_headers()
                self.wfile.write(b"X-Slow: ")
            # A byte every 0.2 s: each read is well within the socket timeout
            try:
                for _ in range(100):
                    self.wfile.write(b" ")
                    self.wfile.flush()
                    time.sleep(0.2)
            except OSError:  # the client hung up
                pass
        else:
            return False
        return True


BROKEN = [
    "bad-status",
    "long-header",
    "cut-short",
    "too-deep",
    "redirect-302-malformed",
    *UNEXPECTED,
]


@pytest.fixture
def local_off(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    """Open Food Facts played by a local server; yields its address."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    address = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setattr(barcode, "OFF_HOST", address)
    yield address
    server.shutdown()
    server.server_close()


@pytest.mark.usefixtures("local_off")
@pytest.mark.parametrize("path", BROKEN)
def test_a_broken_answer_is_unavailable_not_an_error(path: str) -> None:
    with pytest.raises(barcode.OffUnavailable):
        barcode.fetch_off(path)


@pytest.mark.usefixtures("local_off")
@pytest.mark.parametrize("path", ["drip-headers", "drip-body"])
def test_a_server_dripping_its_answer_is_cut_off_at_the_deadline(
    monkeypatch: pytest.MonkeyPatch, path: str
) -> None:
    monkeypatch.setattr(barcode, "DEADLINE_SECONDS", 0.5)
    started = time.monotonic()

    with pytest.raises(barcode.OffUnavailable, match="too slow"):
        barcode.fetch_off(path)

    # 100 bytes at 0.2 s would take 20 s; each read alone stays under 5 s
    assert time.monotonic() - started < 2


def test_https_calls_have_the_same_deadline() -> None:
    # The local servers here speak plain HTTP; Open Food Facts does not
    handlers = barcode.opener.handle_open["https"]

    assert [type(handler) for handler in handlers] == [barcode.DeadlineHTTPS]


@pytest.mark.parametrize("path", BROKEN)
@pytest.mark.parametrize("cached", [False, True])
def test_a_broken_answer_serves_the_old_copy_or_503(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    local_off: str,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    cached: bool,
) -> None:
    if cached:
        old = datetime.now(UTC) - timedelta(days=40)
        session.add(off_products.to_row("0" + EAN13, PRODUCT, old))
        session.commit()
    # The path the client asks for then names the way to break
    monkeypatch.setattr(barcode, "OFF_HOST", f"{local_off}/{path}")

    response = look_up(client, auth_headers, EAN13)

    if cached:
        assert response.status_code == 200 and response.json()["stale"] is True
    else:
        assert response.status_code == 503
        assert response.json()["code"] == "barcode_unavailable"
    assert rows(session) == int(cached)  # the copy is not dropped
    assert "0" + EAN13 not in barcode.not_found


@pytest.mark.usefixtures("local_off")
def test_the_client_reads_found_and_missing_products() -> None:
    assert barcode.fetch_off(EAN13)["brands"] == "Olympus"  # type: ignore[index]
    assert barcode.fetch_off("unknown") is None
    assert barcode.fetch_off("invalid") is None


@pytest.mark.usefixtures("local_off")
def test_the_client_names_the_app_and_its_version_and_no_one() -> None:
    Handler.agents.clear()

    barcode.fetch_off(EAN13)

    assert Handler.agents == [f"Haki/{API_VERSION} (open-source nutrition app)"]
    assert "@" not in Handler.agents[0]


@pytest.mark.usefixtures("local_off")
@pytest.mark.parametrize("location", ["fine", "malformed"])
@pytest.mark.parametrize("code", REDIRECTS)
def test_the_client_never_follows_a_redirect(code: int, location: str) -> None:
    Handler.agents.clear()

    # Followed, it would find a product
    with pytest.raises(barcode.OffUnavailable, match=f"HTTP {code}"):
        barcode.fetch_off(f"redirect-{code}-{location}")

    assert len(Handler.agents) == 1


@pytest.mark.usefixtures("local_off")
def test_the_client_never_reads_too_much() -> None:
    with pytest.raises(barcode.OffUnavailable, match="too large"):
        barcode.fetch_off("huge")


def test_the_client_gives_up_on_an_unreachable_host(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(barcode, "OFF_HOST", "http://127.0.0.1:9")

    with pytest.raises(barcode.OffUnavailable):
        barcode.fetch_off(EAN13)


# Open Food Facts data stays in off_products (Andrei, 14 Nov: never copied
# into our catalog, attributed wherever it appears)


def test_a_lookup_writes_off_products_and_nothing_else(
    client: TestClient, auth_headers: dict[str, str], off: list[str], session: Session
) -> None:
    def counts() -> dict[str, int]:
        return {
            table.name: session.scalar(select(func.count()).select_from(table)) or 0
            for table in Base.metadata.sorted_tables
        }

    before = counts()
    look_up(client, auth_headers, EAN13)
    after = counts()

    changed = {name for name in before if before[name] != after[name]}
    assert changed == {"off_products"}


def test_the_catalog_import_never_reads_open_food_facts_data() -> None:
    import app.catalog_import as catalog_import

    assert "OffProduct" not in vars(catalog_import)
    assert "off_products" not in Path(catalog_import.__file__).read_text()


@pytest.mark.parametrize("stale", [False, True])
def test_every_product_answer_carries_its_attribution(
    client: TestClient,
    auth_headers: dict[str, str],
    off: list[str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    stale: bool,
) -> None:
    if stale:
        fetched = datetime.now(UTC) - timedelta(days=40)
        session.add(off_products.to_row("0" + EAN13, PRODUCT, fetched))
        session.commit()

        def down(code: str) -> None:
            raise barcode.OffUnavailable("timeout")

        monkeypatch.setattr(barcode, "fetch_off", down)

    body = look_up(client, auth_headers, EAN13).json()

    assert body["stale"] is stale
    assert body["source"]["license"] == "ODbL-1.0"
    assert body["source"]["attribution"] == "Open Food Facts contributors"
    assert body["source"]["url"].startswith("https://world.openfoodfacts.org/")
