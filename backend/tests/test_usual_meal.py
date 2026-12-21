"""The meal each recent food is usually logged at (app.foods.usual_meals)."""

from collections.abc import Callable
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.foods import USUAL_MEAL_DAYS
from tests.test_foods import create_food
from tests.test_last_logged import log
from tests.test_workouts import count_queries

TODAY = date(2026, 11, 12)


@pytest.fixture(autouse=True)
def today(freeze_today: Callable[[date], None]) -> None:
    freeze_today(TODAY)


def usual(client: TestClient, headers: dict[str, str]) -> dict[str, str]:
    foods = client.get("/foods/recent", headers=headers).json()
    return {food["name"]: food["usual_meal"] for food in foods}


def log_at(
    client: TestClient, headers: dict[str, str], food_id: int, *meals: str, ago: int = 0
) -> None:
    for meal in meals:
        log(client, headers, food_id, 50, meal, str(TODAY - timedelta(days=ago)))


def test_the_most_frequent_meal_wins_over_the_last_one(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    oats = create_food(client, auth_headers, name="Oats")["id"]
    rice = create_food(client, auth_headers, name="Rice")["id"]
    log_at(client, auth_headers, oats, "breakfast", "breakfast", "snack")
    log_at(client, auth_headers, rice, "dinner")

    foods = client.get("/foods/recent", headers=auth_headers).json()

    assert [(f["name"], f["usual_meal"]) for f in foods] == [
        ("Rice", "dinner"),
        ("Oats", "breakfast"),
    ]
    # What the client had before is all still there
    assert foods[1]["last_logged"]["meal_type"] == "snack"


def test_a_tie_goes_to_the_meal_logged_last(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    oats = create_food(client, auth_headers, name="Oats")["id"]
    log_at(client, auth_headers, oats, "snack", "breakfast", "breakfast", "snack")

    assert usual(client, auth_headers) == {"Oats": "snack"}


def test_older_habits_do_not_count(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    oats = create_food(client, auth_headers, name="Oats")["id"]
    old = USUAL_MEAL_DAYS
    log_at(client, auth_headers, oats, "dinner", "dinner", "dinner", ago=old)
    log_at(client, auth_headers, oats, "breakfast", ago=old - 1)

    assert usual(client, auth_headers) == {"Oats": "breakfast"}


def test_meals_planned_ahead_do_not_count(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    oats = create_food(client, auth_headers, name="Oats")["id"]
    log_at(client, auth_headers, oats, "breakfast", ago=-1)
    log_at(client, auth_headers, oats, "dinner", "dinner", ago=-2)

    assert usual(client, auth_headers) == {"Oats": "breakfast"}


def test_a_food_not_logged_lately_has_the_meal_of_its_last_time(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    oats = create_food(client, auth_headers, name="Oats")["id"]
    log_at(client, auth_headers, oats, "dinner", "dinner", "lunch", ago=200)

    assert usual(client, auth_headers) == {"Oats": "lunch"}


def test_another_users_entries_do_not_count(
    client: TestClient, auth_headers: dict[str, str], other_auth_headers: dict[str, str]
) -> None:
    mine = create_food(client, auth_headers, name="Oats")["id"]
    theirs = create_food(client, other_auth_headers, name="Oats")["id"]
    log_at(client, auth_headers, mine, "breakfast")
    log_at(client, other_auth_headers, theirs, "dinner", "dinner")

    assert usual(client, auth_headers) == {"Oats": "breakfast"}
    assert usual(client, other_auth_headers) == {"Oats": "dinner"}


def test_the_list_takes_the_same_queries_however_many_foods(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    def queries() -> int:
        with count_queries() as statements:
            usual(client, auth_headers)
        return len(statements)

    for i in range(2):
        food_id = create_food(client, auth_headers, name=f"Food {i}")["id"]
        log_at(client, auth_headers, food_id, "lunch")
        if i == 0:
            one = queries()

    assert queries() == one
