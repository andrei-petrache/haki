"""The training goal, its pause and the streak on the schema the migrations
create (app/training.py)."""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.body import server_today
from app.db import get_session
from app.main import app
from app.models import TrainingGoal, TrainingPause, User, Workout
from app.training import monday_of
from tests.conftest import register_and_login

pytestmark = [
    pytest.mark.integration,
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

TODAY = server_today()
MONDAY = monday_of(TODAY)
DAY = timedelta(days=1)
WEEK = timedelta(days=7)
RACE_EMAIL = "training-race@example.com"
GOAL = "/auth/me/training-goal"
PAUSE = "/auth/me/training-pause"
ON_TODAY = {"date": str(TODAY)}


@pytest.mark.parametrize(
    "sql",
    [
        "INSERT INTO training_goals (user_id, from_week, weekly_goal) "
        "SELECT id, '2026-11-09', 0 FROM users",
        "INSERT INTO training_goals (user_id, from_week, weekly_goal) "
        "SELECT id, '2026-11-09', 8 FROM users",
        "INSERT INTO training_goals (user_id, from_week, weekly_goal) "
        "SELECT id, '2026-11-09', n FROM users, generate_series(1, 2) n",
        "INSERT INTO training_pauses (user_id, starts_on, ends_on) "
        "SELECT id, '2026-11-09', '2026-11-08' FROM users",
        "INSERT INTO training_pauses (user_id, starts_on) "
        "SELECT id, '2026-11-09' FROM users, generate_series(1, 2) n",
    ],
)
def test_the_database_refuses_impossible_values(
    db: Session, make_user: Callable[[str], User], sql: str
) -> None:
    make_user("training-checks@example.com")

    with pytest.raises(IntegrityError), db.begin_nested():
        db.execute(text(sql))


def test_the_streak_over_goal_changes_and_a_pause(
    db: Session, pg_client: TestClient
) -> None:
    headers = register_and_login(pg_client, "streak-pg@example.com")
    user_id = pg_client.get("/auth/me", headers=headers).json()["id"]

    def week(back: int) -> date:
        return MONDAY - back * WEEK

    db.add_all(
        [
            TrainingGoal(user_id=user_id, from_week=week(9), weekly_goal=None),
            TrainingGoal(user_id=user_id, from_week=week(6), weekly_goal=2),
            TrainingGoal(user_id=user_id, from_week=week(2), weekly_goal=1),
            TrainingPause(
                user_id=user_id, starts_on=week(4) + DAY, ends_on=week(3) - DAY
            ),
        ]
    )
    # Two in weeks 7 (no goal yet), 6 and 5; none in the paused 4; two in 3;
    # one in 2 and in 1, which asked for one
    for back, times in ((7, 2), (6, 2), (5, 2), (3, 2), (2, 1), (1, 1)):
        for n in range(times):
            db.add(Workout(user_id=user_id, performed_on=week(back) + n * 6 * DAY))
    db.flush()

    state = pg_client.get(GOAL, params=ON_TODAY, headers=headers).json()

    assert state == {
        "weekly_goal": 1,
        "streak_weeks": 5,
        "paused_since": None,
        "week": {
            "start": str(MONDAY),
            "goal": 1,
            "workouts": 0,
            "met": False,
            "paused": False,
        },
    }


def test_goal_and_pause_are_set_and_cleared_on_postgresql(
    db: Session, pg_client: TestClient
) -> None:
    headers = register_and_login(pg_client, "training-pg@example.com")

    def call(method: str, path: str, **kwargs: Any) -> Any:
        response = pg_client.request(
            method, path, params=ON_TODAY, headers=headers, **kwargs
        )
        assert response.status_code == 200, response.text
        return response.json()

    call("PUT", GOAL, json={"weekly_goal": 2})
    raised = call("PUT", GOAL, json={"weekly_goal": 5})
    paused = call("PUT", PAUSE)
    resumed = call("DELETE", PAUSE)
    cleared = call("PUT", GOAL, json={"weekly_goal": None})

    assert (raised["weekly_goal"], raised["week"]["goal"]) == (5, 2)
    assert paused["paused_since"] == str(TODAY)
    assert resumed["paused_since"] is None
    assert (cleared["weekly_goal"], cleared["week"]["goal"]) == (None, None)


@pytest.fixture
def committing_client(pg_engine: Engine) -> Iterator[TestClient]:
    """The API with a session per request that commits, as in production;
    the user is deleted afterwards, and everything of theirs with them."""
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
            session.execute(delete(User).where(User.email == RACE_EMAIL))


@pytest.mark.parametrize(("path", "body"), [(GOAL, {"weekly_goal": 3}), (PAUSE, None)])
def test_the_same_change_twice_at_once_is_one_change(
    committing_client: TestClient, path: str, body: Any
) -> None:
    client = committing_client
    headers = register_and_login(client, RACE_EMAIL)
    barrier = Barrier(4)

    def put(_: int) -> Any:
        barrier.wait()
        return client.put(path, params=ON_TODAY, json=body, headers=headers)

    with ThreadPoolExecutor(max_workers=4) as pool:
        answers = list(pool.map(put, range(4)))

    assert [answer.status_code for answer in answers] == [200] * 4
    assert all(answer.json() == answers[0].json() for answer in answers)
