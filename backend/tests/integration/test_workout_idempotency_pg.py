"""Idempotency-Key on workouts under two requests at once, on PostgreSQL."""

import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import get_session
from app.main import app
from app.models import User, Workout, WorkoutExercise, WorkoutSet
from tests.conftest import register_and_login
from tests.test_programs import program

pytestmark = [
    pytest.mark.integration,
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

EMAIL = "workout-idempotency-race@example.com"
DAY = "2026-11-14"
ROUNDS = 20


@pytest.fixture
def committing_client(pg_engine: Engine) -> Iterator[TestClient]:
    """A session per request that commits, as in production; the user is
    deleted afterwards, and their workouts with them."""
    sessions = sessionmaker(bind=pg_engine, expire_on_commit=False)

    def get_committing_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = get_committing_session
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))


def at_once(client: TestClient, headers: dict[str, str], *sent: tuple[str, Any]) -> Any:
    """The answers to these (path, body) requests, sent together."""
    barrier = Barrier(len(sent))

    def send(path: str, body: Any) -> Any:
        barrier.wait()
        return client.post(path, json=body, headers=headers)

    with ThreadPoolExecutor(max_workers=len(sent)) as pool:
        futures = [pool.submit(send, path, body) for path, body in sent]
        return [future.result() for future in futures]


def rows(engine: Engine) -> tuple[int, int]:
    """How many workouts and sets the user has."""
    mine = select(User.id).where(User.email == EMAIL).scalar_subquery()
    with Session(engine) as session:
        workouts = select(func.count()).select_from(Workout)
        sets = (
            select(func.count())
            .select_from(WorkoutSet)
            .join(WorkoutExercise)
            .join(Workout)
        )
        return (
            session.scalar(workouts.where(Workout.user_id == mine)) or 0,
            session.scalar(sets.where(Workout.user_id == mine)) or 0,
        )


@pytest.mark.parametrize("kind", ["by hand", "from a program"])
def test_the_same_key_twice_at_once_saves_one_workout(
    committing_client: TestClient, pg_engine: Engine, kind: str
) -> None:
    client = committing_client
    headers = register_and_login(client, EMAIL)
    squat = client.post("/exercises", json={"name": "Squat"}, headers=headers)
    squat_id = squat.json()["id"]
    sets = [{"reps": 5, "weight_kg": 60}, {"reps": 5, "weight_kg": 65}]
    path, body = (
        "/workouts",
        {
            "performed_on": DAY,
            "exercises": [{"exercise_id": squat_id, "sets": sets}],
        },
    )
    if kind == "from a program":
        plan = client.post("/programs", json=program(squat_id), headers=headers).json()
        day_id = plan["days"][0]["id"]
        path = f"/programs/{plan['id']}/days/{day_id}/workouts"
        body = {"performed_on": DAY}

    for _ in range(ROUNDS):
        key = {"Idempotency-Key": str(uuid.uuid4())}
        first, second = at_once(client, headers | key, (path, body), (path, body))

        assert sorted([first.status_code, second.status_code]) == [200, 201]
        assert first.json() == second.json()

    set_count = sum(len(item["sets"]) for item in first.json()["exercises"])
    assert rows(pg_engine) == (ROUNDS, ROUNDS * set_count)


def test_the_same_key_for_two_workouts_at_once_saves_one_and_refuses_the_other(
    committing_client: TestClient, pg_engine: Engine
) -> None:
    client = committing_client
    headers = register_and_login(client, EMAIL)
    one = {"performed_on": DAY, "exercises": []}

    for _ in range(ROUNDS):
        key = {"Idempotency-Key": str(uuid.uuid4())}
        answers = at_once(
            client,
            headers | key,
            ("/workouts", one),
            ("/workouts", one | {"note": "Another one"}),
        )

        assert sorted(answer.status_code for answer in answers) == [201, 409]

    assert rows(pg_engine) == (ROUNDS, 0)
