"""Requests of one user at the same moment: a double tap on Save, two
devices, a page left open in another tab.

Each request commits on its own connection, as in production; the fixture
`db`, one transaction for everything, cannot show two of them meeting. The
account is deleted afterwards, and its rows go with it.
"""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import get_session
from app.main import app
from app.models import User, WorkoutExercise, WorkoutSet
from tests.conftest import register_and_login

pytestmark = [
    pytest.mark.integration,
    # "expected to delete N rows; 0 were matched": a request worked from rows
    # that another one had already changed
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

EMAIL = "simultaneous@example.com"
PASSWORD = "correct-horse-battery"
DAY = "2026-11-20"
ROUNDS = 10

Send = Callable[[], Response]


class Api:
    """The API as one logged-in user."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.headers = register_and_login(client, EMAIL)

    def __call__(
        self, method: str, path: str, body: Any = None, **headers: str
    ) -> Response:
        return self.client.request(
            method, path, json=body, headers=self.headers | headers
        )

    def exercise(self, name: str) -> int:
        return self("POST", "/exercises", {"name": name}).json()["id"]


@pytest.fixture
def api(pg_engine: Engine) -> Iterator[Api]:
    sessions = sessionmaker(bind=pg_engine, expire_on_commit=False)

    def get_committing_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = get_committing_session
    try:
        # A failure is the 500 a client would get, not an exception here
        with TestClient(app, raise_server_exceptions=False) as client:
            yield Api(client)
    finally:
        app.dependency_overrides.clear()
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))


def at_once(*sends: Send) -> list[Response]:
    """The answers to these requests, sent together."""
    barrier = Barrier(len(sends))

    def run(send: Send) -> Response:
        barrier.wait()
        return send()

    with ThreadPoolExecutor(max_workers=len(sends)) as pool:
        return list(pool.map(run, sends))


def outcomes(first: Callable[[int], Send], second: Callable[[int], Send]) -> Any:
    """The pairs of statuses that ROUNDS meetings of two requests ended in."""
    pairs = set()
    for round_ in range(ROUNDS):
        answers = at_once(first(round_), second(round_))
        pairs.add(tuple(answer.status_code for answer in answers))
    return pairs


def workout(*exercise_ids: int, note: str | None = None) -> dict[str, Any]:
    sets = [{"reps": 5, "weight_kg": 60}, {"reps": 5, "weight_kg": 65}]
    return {
        "performed_on": DAY,
        "note": note,
        "exercises": [{"exercise_id": id_, "sets": sets} for id_ in exercise_ids],
    }


def program(name: str, *exercise_ids: int) -> dict[str, Any]:
    planned = [
        {"exercise_id": id_, "sets": 3, "reps": 5, "weight_kg": 60}
        for id_ in exercise_ids
    ]
    return {"name": name, "days": [{"position": 1, "name": "A", "exercises": planned}]}


# Workouts


def test_saving_one_workout_several_times_at_once_stores_it_once(
    api: Api, pg_engine: Engine
) -> None:
    ids = [api.exercise(f"Exercise {n}") for n in range(5)]
    workout_id = api("POST", "/workouts", workout()).json()["id"]
    path, body = f"/workouts/{workout_id}", workout(*ids)

    for _ in range(ROUNDS):
        answers = at_once(*[lambda: api("PUT", path, body)] * 4)

        assert [answer.status_code for answer in answers] == [200] * 4
        stored = api("GET", path).json()
        assert [item["exercise_id"] for item in stored["exercises"]] == ids
        assert api("PUT", path, body).status_code == 200

    # Nothing left behind either, seen or not
    with Session(pg_engine) as session:
        exercises = session.scalar(
            select(func.count())
            .select_from(WorkoutExercise)
            .where(WorkoutExercise.workout_id == workout_id)
        )
        sets = session.scalar(
            select(func.count())
            .select_from(WorkoutSet)
            .join(WorkoutExercise)
            .where(WorkoutExercise.workout_id == workout_id)
        )
    assert (exercises, sets) == (5, 10)


def test_two_different_saves_at_once_store_one_of_them_whole(api: Api) -> None:
    squat, bench = api.exercise("Squat"), api.exercise("Bench press")
    path = f"/workouts/{api('POST', '/workouts', workout()).json()['id']}"
    bodies = [workout(squat, note="Phone"), workout(bench, squat, note="Laptop")]

    for _ in range(ROUNDS):
        answers = at_once(*[lambda b=b: api("PUT", path, b) for b in bodies])

        assert [answer.status_code for answer in answers] == [200, 200]
        # Never the note of one with the exercises of the other
        assert api("GET", path).json() in [answer.json() for answer in answers]


def test_saving_a_workout_while_it_is_deleted(api: Api) -> None:
    squat = api.exercise("Squat")
    paths = [
        f"/workouts/{api('POST', '/workouts', workout(squat)).json()['id']}"
        for _ in range(ROUNDS)
    ]

    pairs = outcomes(
        lambda n: lambda: api("PUT", paths[n], workout(squat, note="Edited")),
        lambda n: lambda: api("DELETE", paths[n]),
    )

    assert pairs <= {(200, 204), (404, 204)}
    assert api("GET", "/workouts").json() == []


# Exercises deleted while they are used


@pytest.mark.parametrize(
    "use", ["new workout", "saved workout", "new program", "saved program"]
)
def test_using_an_exercise_while_it_is_deleted(api: Api, use: str) -> None:
    squat = api.exercise("Squat")
    ids = [api.exercise(f"Exercise {n}") for n in range(ROUNDS)]
    saved_workout = api("POST", "/workouts", workout()).json()["id"]
    saved_program = api("POST", "/programs", program("Saved", squat)).json()["id"]
    created = use.startswith("new")

    def using(n: int) -> Send:
        if use == "new workout":
            return lambda: api("POST", "/workouts", workout(squat, ids[n]))
        if use == "saved workout":
            body = workout(squat, ids[n])
            return lambda: api("PUT", f"/workouts/{saved_workout}", body)
        if use == "new program":
            return lambda: api("POST", "/programs", program(f"P{n}", squat, ids[n]))
        body = program("Saved", squat, ids[n])
        return lambda: api("PUT", f"/programs/{saved_program}", body)

    pairs = outcomes(using, lambda n: lambda: api("DELETE", f"/exercises/{ids[n]}"))

    assert pairs <= {(201 if created else 200, 409), (404, 204)}


# The account deleted meanwhile, from another device


@pytest.mark.parametrize("write", ["workout", "saved workout", "program"])
@pytest.mark.parametrize("round_", range(4))
def test_writing_while_the_account_is_deleted(
    api: Api, write: str, round_: int
) -> None:
    squat = api.exercise("Squat")
    saved = api("POST", "/workouts", workout(squat)).json()["id"]

    def send(n: int) -> Response:
        if write == "workout":
            return api("POST", "/workouts", workout(squat))
        if write == "saved workout":
            return api("PUT", f"/workouts/{saved}", workout(squat))
        return api("POST", "/programs", program(f"Program {n}", squat))

    done = Event()

    def write_until_refused() -> Response:
        n = 0
        while (answer := send(n)).status_code in (200, 201) and not done.is_set():
            n += 1
        # Once more if the deletion ended between two writes
        return send(n + 1) if answer.is_success else answer

    def delete_account() -> Response:
        answer = api("DELETE", "/auth/me", {"password": PASSWORD})
        done.set()
        return answer

    refused, deleted = at_once(write_until_refused, delete_account)

    # Signed out, which is what the other device now is
    assert (refused.status_code, deleted.status_code) == (401, 204)
    assert refused.json()["code"] == "invalid_token"
