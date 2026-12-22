"""Training over time (app/progress.py)."""

from datetime import date, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.body import server_today

# A Wednesday, so the week holds days after it
TODAY = date(2026, 11, 11)


def progress(client: TestClient, headers: dict[str, str], today: date = TODAY) -> Any:
    return client.get("/progress", params={"today": str(today)}, headers=headers)


def new_exercise(client: TestClient, headers: dict[str, str], name: str) -> int:
    response = client.post("/exercises", json={"name": name}, headers=headers)
    assert response.status_code == 201
    return response.json()["id"]


def log(
    client: TestClient,
    headers: dict[str, str],
    day: date,
    exercise_id: int,
    sets: list[tuple[int, float]],
) -> None:
    body = {
        "performed_on": str(day),
        "exercises": [
            {
                "exercise_id": exercise_id,
                "sets": [{"reps": reps, "weight_kg": kg} for reps, kg in sets],
            }
        ],
    }
    assert client.post("/workouts", json=body, headers=headers).status_code == 201


def test_weeks_and_months(client: TestClient, auth_headers: dict[str, str]) -> None:
    squat = new_exercise(client, auth_headers, "Squat")
    log(client, auth_headers, TODAY, squat, [(5, 100), (5, 100)])
    log(client, auth_headers, date(2026, 11, 2), squat, [(10, 50)])
    log(client, auth_headers, date(2026, 10, 1), squat, [(1, 90)])

    body = progress(client, auth_headers).json()

    weeks = body["weeks"]
    assert len(weeks) == 12
    assert weeks[-1] == {
        "week_start": "2026-11-09",
        "workouts": 1,
        "sets": 2,
        "volume_kg": 1000,
    }
    assert weeks[-2]["volume_kg"] == 500
    assert weeks[0]["week_start"] == "2026-08-24"
    assert weeks[0]["workouts"] == 0
    assert body["month"] == {
        "month_start": "2026-11-01",
        "workouts": 2,
        "sets": 3,
        "volume_kg": 1500,
    }
    # The whole month before, its first day too
    assert body["previous_month"] == {
        "month_start": "2026-10-01",
        "workouts": 1,
        "sets": 1,
        "volume_kg": 90,
    }


def test_top_sets_and_record(client: TestClient, auth_headers: dict[str, str]) -> None:
    squat = new_exercise(client, auth_headers, "Squat")
    dips = new_exercise(client, auth_headers, "Dips")
    # The record is older than the twelve weeks shown
    log(client, auth_headers, TODAY - timedelta(days=200), squat, [(3, 120)])
    log(client, auth_headers, TODAY - timedelta(days=7), squat, [(5, 100), (6, 100)])
    log(client, auth_headers, TODAY, squat, [(8, 90), (4, 105)])
    log(client, auth_headers, TODAY, dips, [(8, 0), (12, 0)])

    exercises = progress(client, auth_headers).json()["exercises"]

    assert [item["name"] for item in exercises] == ["Squat", "Dips"]
    assert exercises[0]["sessions"] == 2
    assert exercises[0]["best"] == {
        "performed_on": str(TODAY - timedelta(days=200)),
        "reps": 3,
        "weight_kg": 120,
    }
    assert [(p["reps"], p["weight_kg"]) for p in exercises[0]["points"]] == [
        (6, 100),
        (4, 105),
    ]
    # Bodyweight: compared by reps
    assert exercises[1]["best"]["reps"] == 12


def test_a_tied_record_is_the_first_one(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    squat = new_exercise(client, auth_headers, "Squat")
    log(client, auth_headers, TODAY, squat, [(5, 100)])
    log(client, auth_headers, TODAY - timedelta(days=3), squat, [(5, 100)])

    best = progress(client, auth_headers).json()["exercises"][0]["best"]

    assert best["performed_on"] == str(TODAY - timedelta(days=3))


def test_after_today_does_not_count(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    squat = new_exercise(client, auth_headers, "Squat")
    log(client, auth_headers, TODAY, squat, [(5, 100)])
    log(client, auth_headers, TODAY + timedelta(days=1), squat, [(5, 200)])

    body = progress(client, auth_headers).json()

    assert body["weeks"][-1]["workouts"] == 1
    assert body["exercises"][0]["best"]["weight_kg"] == 100


def test_nothing_logged(client: TestClient, auth_headers: dict[str, str]) -> None:
    body = progress(client, auth_headers).json()

    assert body["exercises"] == []
    assert sum(week["sets"] for week in body["weeks"]) == 0


def test_only_ones_own(
    client: TestClient,
    auth_headers: dict[str, str],
    other_auth_headers: dict[str, str],
) -> None:
    squat = new_exercise(client, other_auth_headers, "Squat")
    log(client, other_auth_headers, TODAY, squat, [(5, 100)])

    body = progress(client, auth_headers).json()

    assert body["exercises"] == []
    assert body["month"]["workouts"] == 0


def test_auth_and_bad_days(client: TestClient, auth_headers: dict[str, str]) -> None:
    assert client.get("/progress", params={"today": str(TODAY)}).status_code == 401
    assert client.get("/progress", headers=auth_headers).status_code == 422
    far = server_today() + timedelta(days=2)
    assert progress(client, auth_headers, far).status_code == 422
    assert progress(client, auth_headers, date(1999, 12, 31)).status_code == 422
