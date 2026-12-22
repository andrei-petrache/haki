"""Sends bad text, numbers and dates to every operation in the OpenAPI schema.

The operations, their parameters and their bodies come from the schema, so a
new endpoint is covered without a new test. Each request is valid but for one
value. Used on SQLite (tests/test_bad_input.py) and on PostgreSQL, which
refuses values SQLite stores (tests/integration/test_bad_input_pg.py).
"""

import json
from collections.abc import Iterator
from copy import deepcopy
from datetime import date
from typing import Any
from urllib.parse import quote, urlencode

from fastapi.testclient import TestClient
from httpx2 import Response

from app.main import app

SCHEMA = app.openapi()
# In every bad text sent: no answer and no log line may hold it
TYPED = "typed-by-a-user"
# Written as they are into the JSON: Python's own encoder has no way to
NUMBERS = ["NaN", "Infinity", "-Infinity", "1e999", "-1e999", "1" + "0" * 400]
NUL, SURROGATE = f"{TYPED}\x00", f"{TYPED}\ud800"
EDGE_DAYS = ["0001-01-01", "9999-12-31"]
# Percent-encoded, for paths and query strings: NUL, a surrogate, not UTF-8
URL_TEXTS = [f"{TYPED}%00", f"{TYPED}%ED%A0%80", f"{TYPED}%FF"]
BODIES = {
    "deep lists": b"[" * 5_000 + b"]" * 5_000,
    "deeper lists": b"[" * 200_000 + b"]" * 200_000,
    "deep objects": b'{"a":' * 5_000 + b"1" + b"}" * 5_000,
    "cut short": b'{"' + TYPED.encode(),
    "not UTF-8": b'{"' + TYPED.encode() + b'": "\xff\xfe"}',
    "a 5,000-digit number": b"9" * 5_000,
}

# Fields whose rule the schema does not say
EXAMPLES = {
    # A real one would be looked up at Open Food Facts
    "barcode": None,
    # Not from_meal: a meal cannot be copied onto itself
    "to_meal": "dinner",
}

Schema = dict[str, Any]
Place = tuple[str | int, ...]


def resolve(schema: Schema) -> Schema:
    """The schema itself: references followed, "or null" left out."""
    while "$ref" in schema or "anyOf" in schema:
        if "$ref" in schema:
            schema = SCHEMA["components"]["schemas"][schema["$ref"].split("/")[-1]]
        else:
            options = [each for each in schema["anyOf"] if each.get("type") != "null"]
            schema = {**schema, **options[0]}
            del schema["anyOf"]
    return schema


def example(schema: Schema, name: str, ids: dict[str, int]) -> Any:
    """A valid value; `ids` holds rows the user has, by field name."""
    schema = resolve(schema)
    kind = schema.get("type")
    if name in EXAMPLES:
        return EXAMPLES[name]
    if name in ids:
        return ids[name]
    if kind == "object":
        fields = schema.get("properties", {})
        return {field: example(sub, field, ids) for field, sub in fields.items()}
    if kind == "array":
        return [example(schema["items"], name, ids)]
    if "const" in schema or "enum" in schema:
        return schema.get("const") or schema["enum"][0]
    if kind in ("integer", "number"):
        low = schema.get("minimum", schema.get("exclusiveMinimum", 0) + 1)
        return max(low, 1) if schema.get("maximum", 1) >= 1 else low
    if kind == "boolean":
        return True
    if schema.get("format") == "date":
        return date.today().isoformat()
    if schema.get("format") == "email":
        return "somebody@example.com"
    return "a" * max(schema.get("minLength", 1), 1)


def leaves(
    schema: Schema, value: Any, at: Place = ()
) -> Iterator[tuple[Place, Schema]]:
    """Each plain value in an example body: where it is, and its schema."""
    schema = resolve(schema)
    if isinstance(value, dict):
        assert "properties" in schema, (
            f"tests/bad_input.py cannot fill the field {at}, a dict with free keys: "
            "give it a model with named fields, or teach example() and leaves() "
            "to send bad keys and values in it"
        )
        for field, sub in schema["properties"].items():
            yield from leaves(sub, value[field], (*at, field))
    elif isinstance(value, list):
        yield from leaves(schema["items"], value[0], (*at, 0))
    else:
        yield at, schema


def with_value(body: Any, at: Place, raw: str) -> bytes:
    """The body as JSON, with `raw` JSON in one place."""
    body = deepcopy(body)
    holder = body
    for step in at[:-1]:
        holder = holder[step]
    holder[at[-1]] = "@here@"
    return json.dumps(body).replace('"@here@"', raw).encode()


def bad_values(schema: Schema, field: str) -> Iterator[tuple[str, bool]]:
    """Raw JSON to put in a field, and whether a 422 is the only right answer."""
    number = schema.get("type") in ("integer", "number")
    day = schema.get("format") == "date"
    for raw in NUMBERS:
        yield raw, number or not day
    yield json.dumps(SURROGATE), True
    # A password is hashed, never stored: any character may be in it, and an
    # account that has one must keep opening
    yield json.dumps(NUL), "password" not in field
    if day:
        yield from ((json.dumps(edge), False) for edge in EDGE_DAYS)


def operations() -> Iterator[tuple[str, str, Schema]]:
    for path, methods in SCHEMA["paths"].items():
        for method, operation in methods.items():
            yield method.upper(), path, operation


def requests(
    ids: dict[str, int],
) -> Iterator[tuple[str, dict[str, Any], bool | None]]:
    """Every bad request: what it is, how to send it, and whether it must be
    refused (else it only must not fail). None: the valid body the bad ones
    are made from, which must not be refused, or they would prove nothing."""
    for method, path, operation in operations():
        parameters = operation.get("parameters", [])
        in_path = {
            each["name"]: str(example(each["schema"], each["name"], ids))
            for each in parameters
            if each["in"] == "path"
        }
        in_query = {
            each["name"]: str(example(each["schema"], each["name"], ids))
            for each in parameters
            if each["in"] == "query" and each["required"]
        }
        content = operation.get("requestBody", {}).get("content", {})
        schema = content.get("application/json", {}).get("schema")
        body = None if schema is None else example(schema, "", ids)

        def request(
            raw_path: dict[str, str] = in_path,
            raw_query: dict[str, str] | None = None,
            raw_body: bytes | None = None,
            method: str = method,
            path: str = path,
            query: dict[str, str] = in_query,
            body: Any = body,
        ) -> dict[str, Any]:
            search = urlencode(query)
            for name, raw in (raw_query or {}).items():
                search += f"&{name}={raw}"
            if raw_body is None and body is not None:
                raw_body = json.dumps(body).encode()
            url = path.format(**raw_path)
            return {"method": method, "url": f"{url}?{search}", "content": raw_body}

        where = f"{method} {path}"
        for each in parameters:
            name, kind = each["name"], resolve(each["schema"])
            texts = [*URL_TEXTS, *NUMBERS, *EDGE_DAYS]
            must = kind.get("type") in ("integer", "number")
            for raw in texts:
                if each["in"] == "path":
                    sent = request(raw_path={**in_path, name: raw})
                elif each["in"] == "query":
                    sent = request(raw_query={name: raw})
                else:
                    sent = request() | {"headers": {name: quote(raw)}}
                yield f"{where}: {name}={raw[:40]}", sent, must
        # All the days of a range at one edge
        days = [
            each["name"]
            for each in parameters
            if each["in"] == "query" and resolve(each["schema"]).get("format") == "date"
        ]
        for edge in EDGE_DAYS if days else []:
            sent = request(raw_query=dict.fromkeys(days, edge))
            yield f"{where}: {days}={edge}", sent, False

        if body is None:
            continue
        yield where, request(), None
        for at, leaf in leaves(schema, body):
            for raw, must in bad_values(leaf, str(at[-1])):
                sent = request(raw_body=with_value(body, at, raw))
                yield f"{where}: {at}={raw[:40]}", sent, must
        for name, raw_body in BODIES.items():
            yield f"{where}: {name}", request(raw_body=raw_body), True


def problem(response: Response, must_refuse: bool | None) -> str | None:
    """What is wrong with the answer to a bad request, if anything."""
    status = response.status_code
    if status >= 500:
        return f"{status}"
    if must_refuse is None:
        return f"{status} for a valid body: see EXAMPLES" if status == 422 else None
    if must_refuse and status not in (400, 422):
        return f"{status}, not refused"
    if status < 400:
        return None
    body = response.json()
    if set(body) != {"detail", "code"}:
        return f"{status} with the fields {sorted(body)}"
    if status == 422 and isinstance(body["detail"], list):
        extra = {key for each in body["detail"] for key in each}
        if extra != {"type", "loc", "msg"}:
            return f"422 whose problems have {sorted(extra)}"
    if TYPED in response.text:
        return f"{status} that repeats what was sent"
    return None


def problems(client: TestClient, headers: dict[str, str]) -> list[str]:
    """Send every bad request as a user who has one of each thing."""

    def create(path: str, body: dict[str, Any]) -> Any:
        response = client.post(path, json=body, headers=headers)
        assert response.status_code == 201, response.text
        return response.json()

    today = date.today().isoformat()
    per_100g = dict.fromkeys(
        ("calories_per_100g", "protein_per_100g", "carbs_per_100g", "fat_per_100g"), 1
    )
    food = create("/foods", {"name": "Oats", **per_100g})["id"]
    exercise = create("/exercises", {"name": "Squat"})["id"]
    entry = {"food_id": food, "eaten_on": today, "meal_type": "lunch", "grams": 80}
    planned = {"exercise_id": exercise, "sets": 3, "reps": 5, "weight_kg": 100}
    day = {"position": 1, "name": "Legs", "exercises": [planned]}
    program = create("/programs", {"name": "Strength", "days": [day]})
    workout = create("/workouts", {"performed_on": today, "exercises": []})
    consent = {"version": "v1", "locale": "en"}
    given = client.put("/auth/me/consents/health_data", json=consent, headers=headers)
    assert given.status_code == 200
    ids = {
        "food_id": food,
        "exercise_id": exercise,
        "entry_id": create("/entries", entry)["id"],
        "workout_id": workout["id"],
        "program_id": program["id"],
        "day_id": program["days"][0]["id"],
    }

    found = []
    for what, request, must_refuse in requests(ids):
        sent = request.pop("headers", {})
        response = client.request(
            **request, headers={"Content-Type": "application/json", **headers, **sent}
        )
        if wrong := problem(response, must_refuse):
            found.append(f"{what} -> {wrong}")
    return found
