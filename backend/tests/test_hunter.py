"""The hunter's level, quests and badges (app/hunter.py)."""

from datetime import date, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.hunter import level_of, streaks
from tests.test_progress import TODAY, log, new_exercise


def hunter(client: TestClient, headers: dict[str, str]) -> dict[str, Any]:
    response = client.get(f"/progress/hunter?today={TODAY}", headers=headers)
    assert response.status_code == 200
    return response.json()


def test_each_level_takes_a_hundred_more() -> None:
    assert [level_of(xp) for xp in (0, 199, 200, 499, 500)] == [
        (1, 0, 200),
        (1, 199, 200),
        (2, 0, 300),
        (2, 299, 300),
        (3, 0, 400),
    ]


def test_a_streak_waits_for_today_but_not_longer() -> None:
    day = date(2026, 12, 23)
    ended = {day - timedelta(days=n) for n in (1, 2, 3, 6)}

    assert streaks(ended, day) == (3, 3)
    assert streaks(ended, day + timedelta(days=1)) == (0, 3)


def test_a_new_account_starts_at_level_one(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    status = hunter(client, auth_headers)

    assert (status["level"], status["xp"], status["streak"]) == (1, 0, 0)
    assert not any(quest["done"] for quest in status["quests"])
    assert all(badge["step"] == 0 for badge in status["badges"])


def test_workouts_and_meals_give_what_the_rules_say(
    client: TestClient,
    auth_headers: dict[str, str],
    other_auth_headers: dict[str, str],
) -> None:
    squat = new_exercise(client, auth_headers, "Squat")
    log(client, auth_headers, TODAY - timedelta(days=1), squat, [(5, 60)])
    log(client, auth_headers, TODAY, squat, [(5, 65), (5, 65)])
    for meal in ("breakfast", "lunch", "dinner"):
        entry = {
            "eaten_on": str(TODAY),
            "meal_type": meal,
            "calories": 500,
            "protein": 30,
        }
        added = client.post("/entries/quick", json=entry, headers=auth_headers)
        assert added.status_code == 201

    status = hunter(client, auth_headers)

    # Yesterday 100 + 5; today 100 + 10, a record 50, the meals 30 + 20
    assert (status["xp"], status["today_xp"], status["streak"]) == (315, 210, 2)
    done = {quest["id"]: quest["done"] for quest in status["quests"]}
    assert done["workout"] and done["meals"] and done["protein"]
    assert hunter(client, other_auth_headers)["xp"] == 0
