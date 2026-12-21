"""Idempotency-Key on POST /workouts and on starting a program day
(app/workouts.py, app/programs.py)."""

import json
import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Workout
from app.schemas import WorkoutIn, WorkoutStartIn
from app.workouts import request_digest
from tests.test_delete_account import PASSWORD
from tests.test_exercises import create_exercise
from tests.test_programs import create_program, program
from tests.test_workouts import DAY, workout

Headers = dict[str, str]
Request = tuple[str, dict[str, Any]]


def send(client: TestClient, headers: Headers, request: Request, key: str | None):
    path, body = request
    extra = {} if key is None else {"Idempotency-Key": key}
    return client.post(path, json=body, headers=headers | extra)


def new_key() -> str:
    return str(uuid.uuid4())


def count(session: Session) -> int:
    return session.scalar(select(func.count()).select_from(Workout)) or 0


@pytest.fixture
def squat(client: TestClient, auth_headers: Headers) -> int:
    return create_exercise(client, auth_headers, "Squat")["id"]


@pytest.fixture
def plan(client: TestClient, auth_headers: Headers, squat: int) -> dict[str, Any]:
    return create_program(client, auth_headers, program(squat))


def start_request(plan: dict[str, Any], day: int = 0) -> Request:
    day_id = plan["days"][day]["id"]
    return f"/programs/{plan['id']}/days/{day_id}/workouts", {"performed_on": DAY}


@pytest.fixture(params=["by hand", "from a program"])
def request_(request: pytest.FixtureRequest, squat: int, plan: dict) -> Request:
    if request.param == "by hand":
        return "/workouts", workout(squat)
    return start_request(plan)


def test_the_same_request_sent_again_returns_the_first_workout(
    client: TestClient, auth_headers: Headers, session: Session, request_: Request
) -> None:
    key = new_key()

    first = send(client, auth_headers, request_, key)
    again = send(client, auth_headers, request_, key)

    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json() == first.json()
    assert count(session) == 1


def test_without_a_key_nothing_changes(
    client: TestClient, auth_headers: Headers, session: Session, request_: Request
) -> None:
    statuses = [
        send(client, auth_headers, request_, None).status_code for _ in range(2)
    ]

    assert statuses == [201, 201]
    assert count(session) == 2
    assert session.scalars(select(Workout.client_digest)).all() == [None, None]


@pytest.mark.parametrize(
    "change",
    [
        {"performed_on": "2026-11-05"},
        {"note": "Another note"},
        {"exercises": []},
    ],
)
def test_the_same_key_with_another_workout_is_a_conflict(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    squat: int,
    change: dict[str, Any],
) -> None:
    key = new_key()
    send(client, auth_headers, ("/workouts", workout(squat)), key)

    response = send(client, auth_headers, ("/workouts", workout(squat) | change), key)

    assert response.status_code == 409
    assert response.json()["code"] == "idempotency_key_reused"
    assert count(session) == 1


def test_the_same_key_for_another_start_is_a_conflict(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    squat: int,
    plan: dict[str, Any],
) -> None:
    key = new_key()
    path, body = start_request(plan)
    send(client, auth_headers, (path, body), key)
    others = [(path, {"performed_on": "2026-11-05"}), ("/workouts", workout(squat))]

    responses = [send(client, auth_headers, other, key) for other in others]

    assert [r.status_code for r in responses] == [409, 409]
    assert count(session) == 1


def test_a_replay_after_an_edit_returns_the_edited_workout(
    client: TestClient, auth_headers: Headers, squat: int, request_: Request
) -> None:
    # Its answer lost, edited after a refetch, then sent again by the queue
    key = new_key()
    first = send(client, auth_headers, request_, key).json()
    edit = {
        "performed_on": "2026-11-02",
        "note": "Edited",
        "exercises": [{"exercise_id": squat, "sets": [{"reps": 3, "weight_kg": 140}]}],
    }
    edited = client.put(f"/workouts/{first['id']}", json=edit, headers=auth_headers)

    again = send(client, auth_headers, request_, key)

    assert again.status_code == 200
    assert again.json() == edited.json()
    assert again.json()["note"] == "Edited"


def test_a_started_workout_is_returned_after_its_program_is_deleted(
    client: TestClient, auth_headers: Headers, plan: dict[str, Any]
) -> None:
    key = new_key()
    first = send(client, auth_headers, start_request(plan), key).json()
    client.delete(f"/programs/{plan['id']}", headers=auth_headers)

    again = send(client, auth_headers, start_request(plan), key)

    assert again.status_code == 200
    assert again.json() == first | {"program_day_id": None, "program_id": None}


@pytest.mark.parametrize("key", ["not-a-uuid", "", "1234"])
def test_a_key_that_is_not_a_uuid_is_refused(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    request_: Request,
    key: str,
) -> None:
    response = send(client, auth_headers, request_, key)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_idempotency_key"
    assert count(session) == 0


def test_keys_belong_to_their_user(
    client: TestClient,
    auth_headers: Headers,
    other_auth_headers: Headers,
    session: Session,
) -> None:
    key = new_key()
    request = "/workouts", workout()

    mine = send(client, auth_headers, request, key)
    theirs = send(client, other_auth_headers, request, key)

    assert (mine.status_code, theirs.status_code) == (201, 201)
    assert mine.json()["id"] != theirs.json()["id"]
    assert count(session) == 2


def test_a_refused_workout_does_not_use_up_its_key(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    key = new_key()
    theirs = create_exercise(client, other_auth_headers, "Bench press")["id"]

    refused = send(client, auth_headers, ("/workouts", workout(theirs)), key)
    fixed = send(client, auth_headers, ("/workouts", workout()), key)

    assert (refused.status_code, fixed.status_code) == (404, 201)


def test_a_deleted_workout_takes_its_key_with_it(
    client: TestClient, auth_headers: Headers, session: Session, request_: Request
) -> None:
    key = new_key()
    first = send(client, auth_headers, request_, key).json()
    client.delete(f"/workouts/{first['id']}", headers=auth_headers)

    again = send(client, auth_headers, request_, key)

    assert again.status_code == 201
    assert count(session) == 1


def test_the_digest_ignores_how_the_same_workout_is_written(
    client: TestClient, auth_headers: Headers, squat: int
) -> None:
    # Fields in another order, 60 as 60.0, no note as null: one workout
    key = new_key()
    one = {
        "performed_on": DAY,
        "exercises": [{"exercise_id": squat, "sets": [{"reps": 5, "weight_kg": 60}]}],
    }
    same = {
        "note": None,
        "exercises": [{"sets": [{"weight_kg": 60.0, "reps": 5}], "exercise_id": squat}],
        "performed_on": DAY,
    }

    first = send(client, auth_headers, ("/workouts", one), key)
    again = send(client, auth_headers, ("/workouts", same), key)

    assert (first.status_code, again.status_code) == (201, 200)


def test_the_digest_never_changes_between_versions() -> None:
    # A phone may send a workout again after an upgrade: another digest for
    # the same request would refuse it as a conflict
    by_hand = WorkoutIn.model_validate(
        {
            "performed_on": "2026-11-01",
            "exercises": [{"exercise_id": 7, "sets": [{"reps": 5, "weight_kg": 60}]}],
        }
    )
    start = WorkoutStartIn.model_validate({"performed_on": "2026-11-01"})

    digests = request_digest(by_hand), request_digest(start, program_id=1, day_id=2)

    assert digests == (
        "405a110f5fc5a6c0b6f1b79f5ec6ea4d1ade630518796f02902da9c8facebbee",
        "52dfbdcb2098d4383e0875164664ca2fa14dabc1851da60bfae56990329bf9dd",
    )


def test_the_export_shows_the_key_and_the_digest(
    client: TestClient, auth_headers: Headers, session: Session, request_: Request
) -> None:
    key = new_key()
    send(client, auth_headers, request_, key)

    response = client.post(
        "/auth/me/export", json={"password": PASSWORD}, headers=auth_headers
    )

    (exported,) = json.loads(response.text)["workouts"]
    assert exported["client_key"] == key
    assert exported["client_digest"] == session.scalar(select(Workout.client_digest))
