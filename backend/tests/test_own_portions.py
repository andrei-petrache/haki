"""Portions users name on their own foods."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import FoodPortion
from app.portions import MAX_PORTIONS_PER_FOOD
from tests.test_catalog import catalog  # noqa: F401
from tests.test_catalog_names import copy_food
from tests.test_foods import create_food
from tests.test_portions import ONE_EGG, eggs, log  # noqa: F401
from tests.test_workouts import count_queries

Headers = dict[str, str]
SLICE = {"name": "slice", "grams": 32}


def add(client: TestClient, headers: Headers, food_id: int, **changes: Any) -> Any:
    body = {**SLICE, **changes}
    return client.post(f"/foods/{food_id}/portions", json=body, headers=headers)


def portions_of(client: TestClient, headers: Headers) -> Any:
    """The portions of the user's only food."""
    [food] = client.get("/foods", headers=headers).json()
    return food["portions"]


def stored(session: Session) -> int:
    return session.scalar(select(func.count()).select_from(FoodPortion)) or 0


def test_add_a_portion(client: TestClient, auth_headers: Headers) -> None:
    food = create_food(client, auth_headers)

    response = add(client, auth_headers, food["id"], name="  felie  ", grams=32.5)

    assert response.status_code == 201
    body = response.json()
    assert body == {
        "id": body["id"],
        "name": "felie",
        "name_plural": None,
        "name_ro": None,
        "name_plural_ro": None,
        "grams": 32.5,
        "estimated": False,
    }
    assert portions_of(client, auth_headers) == [body]


def test_own_portions_come_before_the_catalogs(
    client: TestClient,
    auth_headers: Headers,
    eggs: int,  # noqa: F811
) -> None:
    copy = copy_food(client, auth_headers, eggs)

    # The catalog has an "egg" too: the user's may weigh something else
    big = add(client, auth_headers, copy["id"], name="egg", grams=65).json()

    assert portions_of(client, auth_headers) == [big, ONE_EGG]
    found = client.get(
        "/foods/search", params={"q": "egg, whole, raw"}, headers=auth_headers
    ).json()
    assert (found[0]["origin"], found[0]["portions"]) == ("own", [big, ONE_EGG])


def test_a_portion_can_be_renamed_and_reweighed(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)
    made = add(client, auth_headers, food["id"]).json()

    response = client.put(
        f"/foods/{food['id']}/portions/{made['id']}",
        json={"name": "thick slice", "grams": 45},
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json() == {**made, "name": "thick slice", "grams": 45}
    assert portions_of(client, auth_headers) == [response.json()]


def test_changing_and_deleting_a_portion_leaves_entries_as_they_were(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)
    made = add(client, auth_headers, food["id"]).json()
    path = f"/foods/{food['id']}/portions/{made['id']}"
    portion = {"name": "slice", "count": 2}
    entry = log(client, auth_headers, food["id"], grams=64, portion=portion).json()
    day = {"date": entry["eaten_on"]}

    client.put(path, json={"name": "loaf", "grams": 500}, headers=auth_headers)
    changed = client.get("/entries", params=day, headers=auth_headers).json()
    deleted = client.delete(path, headers=auth_headers)
    after = client.get("/entries", params=day, headers=auth_headers).json()

    assert deleted.status_code == 204
    assert portions_of(client, auth_headers) == []
    assert entry["portion"]["count"] == 2
    assert changed == after == [entry]


@pytest.mark.parametrize(
    "changes",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 51},
        {"name": None},
        {"grams": 0},
        {"grams": -1},
        {"grams": 5001},
        {"grams": "many"},
    ],
)
def test_a_bad_portion_is_refused(
    client: TestClient, auth_headers: Headers, changes: dict[str, Any]
) -> None:
    food = create_food(client, auth_headers)
    made = add(client, auth_headers, food["id"], name="cup").json()
    path = f"/foods/{food['id']}/portions/{made['id']}"

    created = add(client, auth_headers, food["id"], **changes)
    updated = client.put(path, json={**SLICE, **changes}, headers=auth_headers)

    assert (created.status_code, updated.status_code) == (422, 422)
    assert portions_of(client, auth_headers) == [made]


def test_a_name_is_used_once_per_food(
    client: TestClient, auth_headers: Headers
) -> None:
    bread = create_food(client, auth_headers, name="Bread")["id"]
    cheese = create_food(client, auth_headers, name="Cheese")["id"]
    add(client, auth_headers, bread)
    cup = add(client, auth_headers, bread, name="cup").json()

    again = add(client, auth_headers, bread, grams=40)
    renamed = client.put(
        f"/foods/{bread}/portions/{cup['id']}", json=SLICE, headers=auth_headers
    )
    elsewhere = add(client, auth_headers, cheese)

    for response in (again, renamed):
        assert response.status_code == 409
        assert response.json()["code"] == "portion_name_taken"
    assert elsewhere.status_code == 201


def test_a_food_has_a_limit_of_portions(
    client: TestClient, auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)["id"]
    for number in range(MAX_PORTIONS_PER_FOOD):
        made = add(client, auth_headers, food, name=f"slice {number}")
        assert made.status_code == 201

    refused = add(client, auth_headers, food)
    client.delete(f"/foods/{food}/portions/{made.json()['id']}", headers=auth_headers)
    allowed = add(client, auth_headers, food)

    assert refused.status_code == 409
    assert refused.json()["code"] == "too_many_portions"
    assert "20" in refused.json()["detail"]
    assert allowed.status_code == 201


def test_another_users_food_and_portions_are_not_found(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)["id"]
    made = add(client, auth_headers, food).json()
    path = f"/foods/{food}/portions/{made['id']}"
    stolen = {"name": "stolen", "grams": 1}

    responses = [
        add(client, other_auth_headers, food, name="stolen"),
        client.put(path, json=stolen, headers=other_auth_headers),
        client.delete(path, headers=other_auth_headers),
    ]

    assert [r.status_code for r in responses] == [404, 404, 404]
    assert {r.json()["code"] for r in responses} == {"food_not_found"}
    assert portions_of(client, auth_headers) == [made]


def test_a_portion_is_not_reached_through_another_food(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    food = create_food(client, auth_headers)["id"]
    made = add(client, auth_headers, food).json()
    # Through the other user's own food, which they may change
    theirs = create_food(client, other_auth_headers)["id"]
    path = f"/foods/{theirs}/portions/{made['id']}"

    changed = client.put(path, json=SLICE, headers=other_auth_headers)
    deleted = client.delete(path, headers=other_auth_headers)

    for response in (changed, deleted):
        assert response.status_code == 404
        assert response.json()["code"] == "portion_not_found"
    assert portions_of(client, auth_headers) == [made]


def test_portions_need_a_login(client: TestClient) -> None:
    assert client.post("/foods/1/portions", json=SLICE).status_code == 401
    assert client.put("/foods/1/portions/1", json=SLICE).status_code == 401
    assert client.delete("/foods/1/portions/1").status_code == 401


def test_deleting_a_food_deletes_its_portions(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    food = create_food(client, auth_headers)["id"]
    add(client, auth_headers, food)

    response = client.delete(f"/foods/{food}", headers=auth_headers)

    assert response.status_code == 204
    assert stored(session) == 0


@pytest.mark.parametrize("path", ["/foods", "/foods/search?q=food", "/foods/recent"])
def test_a_longer_list_needs_no_more_queries(
    client: TestClient, auth_headers: Headers, path: str
) -> None:
    def food(name: str) -> None:
        food_id = create_food(client, auth_headers, name=name)["id"]
        add(client, auth_headers, food_id)
        log(client, auth_headers, food_id, grams=32)

    food("Food 0")
    with count_queries() as one:
        client.get(path, headers=auth_headers)
    for number in range(1, 6):
        food(f"Food {number}")

    with count_queries() as many:
        foods = client.get(path, headers=auth_headers).json()

    assert len(foods) == 6
    assert all(len(food["portions"]) == 1 for food in foods)
    assert len(many) == len(one)
