"""Requests of one user at the same moment: a double tap on Save, two
devices, a page left open in another tab.

Each request commits on its own connection, as in production; the fixture
`db`, one transaction for everything, cannot show two of them meeting. The
account is deleted afterwards, and its rows go with it.
"""

import uuid
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.body import server_today
from app.config import settings
from app.consent import CURRENT_VERSIONS
from app.db import get_session
from app.entries import MAX_ENTRIES_PER_MEAL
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

    def food(self, name: str) -> int:
        body = {
            "name": name,
            "calories_per_100g": 100,
            "protein_per_100g": 1,
            "carbs_per_100g": 1,
            "fat_per_100g": 1,
        }
        return self("POST", "/foods", body).json()["id"]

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


def quick(meal: str = "lunch") -> dict[str, Any]:
    return {"name": "Snack", "eaten_on": DAY, "meal_type": meal, "calories": 100}


def meal(food_id: int) -> dict[str, Any]:
    return {"food_id": food_id, "eaten_on": DAY, "meal_type": "lunch", "grams": 100}


def entries_in(api: Api, meal_type: str) -> int:
    listed = api("GET", f"/entries?date={DAY}").json()
    return sum(entry["meal_type"] == meal_type for entry in listed)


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


# Meals


def test_copies_at_once_never_overfill_a_meal(api: Api) -> None:
    for _ in range(40):
        api("POST", "/entries/quick", quick("breakfast"))
    copy = {"from_day": DAY, "from_meal": "breakfast", "to_day": DAY}

    for target in ("lunch", "dinner", "snack"):
        body = copy | {"to_meal": target}
        answers = at_once(*[lambda b=body: api("POST", "/entries/copy", b)] * 8)

        statuses = sorted(answer.status_code for answer in answers)
        assert statuses == [201] * 2 + [409] * 6
        assert entries_in(api, target) == 80


@pytest.mark.parametrize("keys", ["same key", "other keys"])
def test_the_last_place_of_a_meal_is_taken_once(api: Api, keys: str) -> None:
    food_id = api.food("Rice")
    for _ in range(MAX_ENTRIES_PER_MEAL - 1):
        api("POST", "/entries/quick", quick())

    for _ in range(ROUNDS):
        first, second = str(uuid.uuid4()), str(uuid.uuid4())
        if keys == "same key":
            second = first
        answers = at_once(
            *[
                lambda key=key: api(
                    "POST", "/entries", meal(food_id), **{"Idempotency-Key": key}
                )
                for key in (first, second)
            ]
        )

        # The same request sent twice is one entry, also in the last place
        expected = [200, 201] if keys == "same key" else [201, 409]
        assert sorted(answer.status_code for answer in answers) == expected
        assert entries_in(api, "lunch") == MAX_ENTRIES_PER_MEAL
        [made] = {a.json()["id"] for a in answers if a.status_code < 300}
        api("DELETE", f"/entries/{made}")


def test_entries_moved_at_once_never_overfill_a_meal(api: Api) -> None:
    food_id = api.food("Rice")
    for _ in range(MAX_ENTRIES_PER_MEAL - 1):
        api("POST", "/entries/quick", quick("dinner"))

    moved = {"grams": 100, "meal_type": "dinner"}

    for _ in range(ROUNDS):
        ids = [api("POST", "/entries", meal(food_id)).json()["id"] for _ in range(3)]
        answers = at_once(
            *[lambda i=i: api("PUT", f"/entries/{i}", moved) for i in ids]
        )

        assert sorted(answer.status_code for answer in answers) == [200, 409, 409]
        assert entries_in(api, "dinner") == MAX_ENTRIES_PER_MEAL
        for id_ in ids:
            api("DELETE", f"/entries/{id_}")


# Foods and exercises deleted while they are used


def test_logging_a_food_while_it_is_deleted(api: Api) -> None:
    foods = [api.food(f"Food {n}") for n in range(ROUNDS)]

    pairs = outcomes(
        lambda n: lambda: api("POST", "/entries", meal(foods[n])),
        lambda n: lambda: api("DELETE", f"/foods/{foods[n]}"),
    )

    # Logged and kept, or deleted and not found
    assert pairs <= {(201, 409), (404, 204)}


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


@pytest.mark.parametrize("change", ["food", "favourite", "exercise"])
def test_changing_something_while_it_is_deleted(api: Api, change: str) -> None:
    make = api.exercise if change == "exercise" else api.food
    kind = "exercises" if change == "exercise" else "foods"
    paths = [f"/{kind}/{make(f'Old {n}')}" for n in range(ROUNDS)]

    def changing(n: int) -> Send:
        if change == "favourite":
            return lambda: api("PUT", f"{paths[n]}/favourite")
        body = {
            "name": f"New {n}",
            "calories_per_100g": 1,
            "protein_per_100g": 1,
            "carbs_per_100g": 1,
            "fat_per_100g": 1,
        }
        return lambda: api("PUT", paths[n], body)

    pairs = outcomes(changing, lambda n: lambda: api("DELETE", paths[n]))

    assert pairs <= {(200, 204), (404, 204)}


def test_replacing_a_weigh_in_while_it_is_deleted(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "body_weight_enabled", True)
    consent = {"version": CURRENT_VERSIONS["health_data"], "locale": "en"}
    api("PUT", "/auth/me/consents/health_data", consent)
    path = f"/weights/{server_today()}"

    def replacing(n: int) -> Send:
        api("PUT", path, {"weight_kg": 80})
        return lambda: api("PUT", path, {"weight_kg": 81})

    pairs = outcomes(replacing, lambda n: lambda: api("DELETE", path))

    # Replaced then deleted, or deleted then recorded anew
    assert pairs <= {(200, 204), (201, 204)}


# The account deleted meanwhile, from another device


@pytest.mark.parametrize("write", ["workout", "saved workout", "program", "entry"])
@pytest.mark.parametrize("round_", range(4))
def test_writing_while_the_account_is_deleted(
    api: Api, write: str, round_: int
) -> None:
    squat, rice = api.exercise("Squat"), api.food("Rice")
    saved = api("POST", "/workouts", workout(squat)).json()["id"]

    def send(n: int) -> Response:
        if write == "workout":
            return api("POST", "/workouts", workout(squat))
        if write == "saved workout":
            return api("PUT", f"/workouts/{saved}", workout(squat))
        if write == "program":
            return api("POST", "/programs", program(f"Program {n}", squat))
        day = f"2026-{n // 28 % 12 + 1:02}-{n % 28 + 1:02}"
        return api("POST", "/entries", meal(rice) | {"eaten_on": day})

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
