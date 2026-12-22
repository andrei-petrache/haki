"""The group of each catalog food (scripts/food_groups.py), for its drawing."""

import json
from typing import get_args

import pytest
from fastapi.testclient import TestClient

from app.catalog_import import DATA_DIR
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
    # Whoever edits the lists runs the build scripts too
    for food in shipped("foods.json"):
        assert food["food_group"] == GROUP_OF_EXCEPTION.get(
            food["name"], food["food_group"]
        )
    for dish in shipped("ro_staples.json"):
        assert dish["food_group"] == ro_group(dish["ref"])


@pytest.mark.parametrize(
    ("name", "group"),
    [
        ("Egg, whole, raw", "egg"),
        ("Orange juice", "drink"),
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
