"""The character's muscles (app/muscles.py)."""

from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import CatalogExercise, CatalogSource
from app.muscles import points_of
from tests.test_progress import TODAY, log, new_exercise


@pytest.mark.parametrize(
    ("name", "primary", "secondary", "expected"),
    [
        (
            "Barbell Incline Bench Press",
            ["chest"],
            ["shoulders", "triceps"],
            {"chest_upper": 1, "delt_front": 0.5, "triceps": 0.5},
        ),
        ("Decline Push-Up", ["chest"], [], {"chest_upper": 1}),
        ("Side Lateral Raise", ["shoulders"], [], {"delt_side": 1}),
        (
            "Bent Over Barbell Row",
            ["middle back"],
            ["shoulders"],
            {"mid_back": 1, "delt_rear": 0.5},
        ),
    ],
)
def test_points_go_to_the_part_worked(
    name: str, primary: list[str], secondary: list[str], expected: dict[str, float]
) -> None:
    assert points_of(name, primary, secondary) == expected


@pytest.fixture
def squat(client: TestClient, auth_headers: dict[str, str], session: Session) -> int:
    """The user's squat, known by its catalog name."""
    source = CatalogSource(
        key="test",
        name="Test",
        url="https://example.com",
        license="CC0-1.0",
        attribution="Test",
        attribution_required=False,
        share_alike=False,
        version="1",
    )
    session.add(source)
    session.flush()
    session.add(
        CatalogExercise(
            source_id=source.id,
            source_ref="squat",
            name="Barbell Squat",
            search_text="barbell squat",
            primary_muscles=["quadriceps"],
            secondary_muscles=["glutes"],
            image_refs=[],
        )
    )
    session.commit()
    return new_exercise(client, auth_headers, "barbell squat")


def character(client: TestClient, headers: dict[str, str]) -> Any:
    params = {"today": str(TODAY)}
    body = client.get("/progress/muscles", params=params, headers=headers).json()
    return body | {"muscles": {m["id"]: m for m in body["muscles"]}}


def test_points_add_up_from_the_workouts(
    client: TestClient,
    auth_headers: dict[str, str],
    other_auth_headers: dict[str, str],
    squat: int,
) -> None:
    own = new_exercise(client, auth_headers, "My own thing")
    log(client, auth_headers, TODAY, squat, [(5, 100), (5, 100)])
    log(client, auth_headers, TODAY - timedelta(days=3), squat, [(5, 90)])
    log(client, auth_headers, TODAY, own, [(5, 10)])

    body = character(client, auth_headers)

    quads = body["muscles"]["quads"]
    assert (quads["points"], quads["recent"], quads["today"]) == (2, 2, 1)
    assert not quads["fading"]
    assert body["muscles"]["glutes"]["points"] == 1
    assert body["muscles"]["chest_upper"]["points"] == 0
    assert body["unknown"] == ["My own thing"]
    other = character(client, other_auth_headers)
    assert other["muscles"]["quads"]["points"] == 0
    assert other["rest_days"] is None


@pytest.mark.parametrize(("days_off", "kept"), [(3, 1), (4, 1), (5, 0.99), (14, 0.9)])
def test_a_long_break_takes_points_back(
    client: TestClient,
    auth_headers: dict[str, str],
    squat: int,
    days_off: int,
    kept: float,
) -> None:
    log(client, auth_headers, TODAY - timedelta(days=days_off), squat, [(5, 100)])

    quads = character(client, auth_headers)["muscles"]["quads"]

    assert quads["points"] == pytest.approx(kept, abs=0.006)
    assert quads["earned"] == 1
    assert quads["fading"] == (days_off > 3)


def test_food_shapes_the_body(
    client: TestClient, auth_headers: dict[str, str], squat: int
) -> None:
    client.put(
        "/auth/me/target", json={"daily_calorie_target": 2000}, headers=auth_headers
    )

    def eat(days_ago: int, kcal: float) -> None:
        entry = {
            "eaten_on": str(TODAY - timedelta(days=days_ago)),
            "meal_type": "lunch",
            "calories": kcal,
            "protein": kcal / 20,
            "carbs": 0,
            "fat": 0,
        }
        made = client.post("/entries/quick", json=entry, headers=auth_headers)
        assert made.status_code == 201

    log(client, auth_headers, TODAY - timedelta(days=2), squat, [(5, 100)])
    eat(3, 5000)
    lean = character(client, auth_headers)
    eat(2, 2000)
    eat(1, 300)  # not a whole day

    fed = character(client, auth_headers)

    assert lean["fat"] == pytest.approx(3000 / 7700 / 6, abs=0.001)
    assert 0 < fed["fat"] < lean["fat"]
    assert fed["muscles"]["quads"]["points"] == 1.25
    assert (fed["days_logged"], fed["days_balanced"]) == (2, 1)
