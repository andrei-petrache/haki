"""The group of each catalog food (scripts/food_groups.py), for its drawing."""

import json
from collections import Counter
from typing import get_args

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.catalog_import import DATA_DIR, import_catalog
from app.models import CatalogFood
from app.schemas import FoodGroup
from scripts.food_groups import (
    GROUP_OF_EXCEPTION,
    GROUP_OF_RO_DISH,
    RO_EXCEPTIONS,
    USDA_CATEGORIES,
    USDA_EXCEPTIONS,
    ro_group,
)
from tests.test_entries import RICE

GROUPS = set(get_args(FoodGroup))


def shipped(name: str) -> list[dict]:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))["foods"]


def test_only_known_groups_are_given_and_each_is_used() -> None:
    given = {*USDA_CATEGORIES.values(), *USDA_EXCEPTIONS, *RO_EXCEPTIONS}

    assert given == GROUPS


def test_every_exception_names_a_food_once() -> None:
    # A renamed food would silently fall back to its USDA category
    names = {food["name"] for food in shipped("foods.json")}
    refs = {food["ref"] for food in shipped("ro_staples.json")}

    assert set(GROUP_OF_EXCEPTION) <= names
    assert set(GROUP_OF_RO_DISH) <= refs
    assert len(GROUP_OF_EXCEPTION) == sum(map(len, USDA_EXCEPTIONS.values()))
    assert len(GROUP_OF_RO_DISH) == sum(map(len, RO_EXCEPTIONS.values()))


def test_the_shipped_files_carry_the_groups() -> None:
    # Whoever edits the lists runs the build scripts too. USDA's category is
    # not in the file, so for the rest the number per group is pinned
    foods = shipped("foods.json")
    for food in foods:
        assert food["food_group"] == GROUP_OF_EXCEPTION.get(
            food["name"], food["food_group"]
        )
    assert Counter(food["food_group"] for food in foods) == {
        "bread": 39,
        "dairy": 63,
        "drink": 57,
        "egg": 12,
        "fish": 85,
        "fruit": 70,
        "grain": 69,
        "legume": 41,
        "meal": 36,
        "meat": 116,
        "nut": 39,
        "oil": 20,
        "poultry": 67,
        "sauce": 31,
        "sausage": 30,
        "snack": 18,
        "soup": 13,
        "spice": 49,
        "sweet": 75,
        "vegetable": 155,
    }
    for dish in shipped("ro_staples.json"):
        assert dish["food_group"] == ro_group(dish["ref"])


@pytest.mark.parametrize(
    ("name", "group"),
    [
        ("Egg, whole, raw", "egg"),
        ("Orange juice", "drink"),
        ("Peach nectar", "drink"),
        ("Bread, rye", "bread"),
        ("Olive oil", "oil"),
        ("Peanuts, raw", "nut"),
    ],
)
def test_a_food_has_the_group_one_expects(name: str, group: str) -> None:
    groups = {food["name"]: food["food_group"] for food in shipped("foods.json")}

    assert groups[name] == group


def test_a_food_typed_in_by_hand_has_no_group(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    created = client.post("/foods", json=RICE, headers=auth_headers).json()

    assert created["food_group"] is None


def test_an_unknown_group_shows_as_none(
    client: TestClient, auth_headers: dict[str, str], session: Session
) -> None:
    # A newer version's import may have written it before a rollback
    import_catalog(session, DATA_DIR)
    feta = session.scalars(
        select(CatalogFood).where(CatalogFood.name == "Feta cheese")
    ).one()
    client.post(
        "/foods/from-catalog", json={"catalog_food_id": feta.id}, headers=auth_headers
    )
    feta.food_group = "from-the-future"
    session.commit()

    answers = [
        client.get(path, headers=auth_headers)
        for path in ("/foods", "/foods/search?q=feta", f"/catalog/foods/{feta.id}")
    ]

    assert [answer.status_code for answer in answers] == [200, 200, 200]
    assert answers[0].json()[0]["food_group"] is None
    assert answers[1].json()[0]["food_group"] is None
    assert answers[2].json()["food_group"] is None


def test_search_and_catalog_say_the_group(
    client: TestClient, auth_headers: dict[str, str], session: Session
) -> None:
    import_catalog(session, DATA_DIR)

    found = client.get("/foods/search?q=feta", headers=auth_headers).json()[0]
    listed = client.get("/catalog/foods?q=feta", headers=auth_headers).json()[0]
    client.post(
        "/foods/from-catalog",
        json={"catalog_food_id": found["id"]},
        headers=auth_headers,
    )
    own = client.get("/foods/search?q=feta", headers=auth_headers).json()[0]

    assert (found["origin"], found["food_group"]) == ("catalog", "dairy")
    assert listed["food_group"] == "dairy"
    assert (own["origin"], own["food_group"]) == ("own", "dairy")


def test_the_next_import_fills_the_groups_of_an_older_one(session: Session) -> None:
    import_catalog(session, DATA_DIR)
    session.execute(update(CatalogFood).values(food_group=None))
    session.commit()

    import_catalog(session, DATA_DIR)

    missing = select(func.count()).where(CatalogFood.food_group.is_(None))
    assert session.scalar(missing) == 0
