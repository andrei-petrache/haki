"""Saved meals on PostgreSQL: the tables the migration makes, and requests
that race (each commits on its own connection, as in production)."""

import uuid
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.db import get_session
from app.main import app
from app.models import (
    MealEntry,
    QuickEntry,
    SavedMeal,
    SavedMealFood,
    SavedMealQuickItem,
    User,
)
from tests.conftest import register_and_login

pytestmark = [
    pytest.mark.integration,
    # Two edits working from the same rows show up as "expected to delete N
    # rows; 0 were matched": a lost update, so fail
    pytest.mark.filterwarnings("error::sqlalchemy.exc.SAWarning"),
]

EMAIL = "saved-meals-race@example.com"
ROUNDS = 15
FOOD = {
    "name": "Oats",
    "calories_per_100g": 389,
    "protein_per_100g": 17,
    "carbs_per_100g": 66,
    "fat_per_100g": 7,
}
COFFEE = {"name": "Coffee", "calories": 40}

Headers = dict[str, str]
Send = Callable[[], Any]


@pytest.fixture
def client(pg_engine: Engine) -> Iterator[TestClient]:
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
        # The deferred foreign keys are checked at this commit: a user with
        # saved meals can be deleted
        with sessions.begin() as session:
            session.execute(delete(User).where(User.email == EMAIL))


@pytest.fixture
def headers(client: TestClient) -> Headers:
    return register_and_login(client, EMAIL)


@pytest.fixture
def food_id(client: TestClient, headers: Headers) -> int:
    return client.post("/foods", json=FOOD, headers=headers).json()["id"]


def at_once(*sends: Send) -> list[Any]:
    """The answers to these requests, sent together."""
    barrier = Barrier(len(sends))

    def run(send: Send) -> Any:
        barrier.wait()
        return send()

    with ThreadPoolExecutor(max_workers=len(sends)) as pool:
        return list(pool.map(run, sends))


def body(food_id: int, foods: int = 1, **overrides: Any) -> dict[str, Any]:
    return {
        "name": "My breakfast",
        "foods": [{"food_id": food_id, "grams": 80}] * foods,
        "quick_items": [COFFEE],
        **overrides,
    }


def save(client: TestClient, headers: Headers, data: dict[str, Any]) -> int:
    response = client.post("/saved-meals", json=data, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def logging(
    client: TestClient, headers: Headers, meal_id: int, day: str, key: str
) -> Send:
    return lambda: client.post(
        f"/saved-meals/{meal_id}/log",
        json={"eaten_on": day, "meal_type": "breakfast"},
        headers=headers | {"Idempotency-Key": key},
    )


def count(engine: Engine, model: type) -> int:
    with Session(engine) as session:
        query = select(func.count()).select_from(model)
        return session.scalar(query) or 0


def day(number: int) -> str:
    return f"2026-11-{number + 1:02}"


def test_the_same_key_twice_at_once_logs_the_meal_once(
    client: TestClient, headers: Headers, food_id: int, pg_engine: Engine
) -> None:
    # 60 items: a second logging would not fit in the meal, so a request
    # that did not recognize its twin would also answer 409 meal_full
    meal_id = save(client, headers, body(food_id, foods=59))

    for number in range(ROUNDS):
        send = logging(client, headers, meal_id, day(number), str(uuid.uuid4()))
        first, second = at_once(send, send)

        assert sorted([first.status_code, second.status_code]) == [200, 201]
        assert first.json() == second.json()

    assert count(pg_engine, MealEntry) == ROUNDS * 59
    assert count(pg_engine, QuickEntry) == ROUNDS


def test_the_same_key_for_two_saved_meals_at_once_logs_one(
    client: TestClient, headers: Headers, food_id: int, pg_engine: Engine
) -> None:
    one = save(client, headers, body(food_id))
    other = save(client, headers, body(food_id, name="Other"))

    for number in range(ROUNDS):
        key = str(uuid.uuid4())
        answers = at_once(
            logging(client, headers, one, day(number), key),
            logging(client, headers, other, day(number), key),
        )

        assert sorted(answer.status_code for answer in answers) == [201, 409]

    # The refused one left nothing behind
    assert count(pg_engine, MealEntry) == ROUNDS
    assert count(pg_engine, QuickEntry) == ROUNDS


def test_two_edits_at_once_leave_one_of_the_two_lists(
    client: TestClient, headers: Headers, food_id: int, pg_engine: Engine
) -> None:
    meal_id = save(client, headers, body(food_id))
    path = f"/saved-meals/{meal_id}"

    for _ in range(ROUNDS):
        answers = at_once(
            *(
                lambda n=n: client.put(path, json=body(food_id, n), headers=headers)
                for n in (2, 3)
            )
        )

        assert [answer.status_code for answer in answers] == [200, 200]
        stored = client.get(path, headers=headers).json()
        assert stored in [answer.json() for answer in answers]

    assert count(pg_engine, SavedMealFood) in (2, 3)
    assert count(pg_engine, SavedMealQuickItem) == 1


def test_logging_during_an_edit_logs_the_old_list_or_the_new_one(
    client: TestClient, headers: Headers, food_id: int
) -> None:
    old, new = body(food_id, 2, quick_items=[]), body(food_id, 3)
    meal_id = save(client, headers, old)
    path = f"/saved-meals/{meal_id}"

    for number in range(ROUNDS):
        client.put(path, json=old, headers=headers)
        logged, edited = at_once(
            logging(client, headers, meal_id, day(number), str(uuid.uuid4())),
            lambda: client.put(path, json=new, headers=headers),
        )

        assert (logged.status_code, edited.status_code) == (201, 200)
        # 2 foods, or 3 foods and the coffee: never a mix
        assert len(logged.json()) in (2, 4)


def test_a_food_deleted_while_it_is_saved_is_kept_or_refused(
    client: TestClient, headers: Headers
) -> None:
    for number in range(ROUNDS):
        food = FOOD | {"name": f"Food {number}"}
        food_id = client.post("/foods", json=food, headers=headers).json()["id"]
        data = body(food_id, name=f"Meal {number}")

        saved, deleted = at_once(
            lambda data=data: client.post("/saved-meals", json=data, headers=headers),
            lambda food_id=food_id: client.delete(f"/foods/{food_id}", headers=headers),
        )

        # One of them wins, and the other says why it could not
        if saved.status_code == 201:
            assert deleted.json()["code"] == "food_in_saved_meal"
        else:
            assert saved.json()["code"] == "food_not_found"
            assert deleted.status_code == 204


def test_the_same_name_twice_at_once_is_saved_once(
    client: TestClient, headers: Headers, food_id: int, pg_engine: Engine
) -> None:
    for number in range(ROUNDS):
        names = (f"Meal {number}", f"MEAL {number}")
        answers = at_once(
            *(
                lambda name=name: client.post(
                    "/saved-meals", json=body(food_id, name=name), headers=headers
                )
                for name in names
            )
        )

        assert sorted(answer.status_code for answer in answers) == [201, 409]

    assert count(pg_engine, SavedMeal) == ROUNDS


def test_the_database_refuses_bad_items(
    db: Session, make_user: Callable[[str], User]
) -> None:
    user = make_user("saved-bad@example.com")
    meal = SavedMeal(user_id=user.id, name="Bad")
    db.add(meal)
    db.flush()
    nothing = {"protein": 0, "carbs": 0, "fat": 0}

    for item in (
        SavedMealFood(saved_meal_id=meal.id, food_id=1, grams=0),
        SavedMealQuickItem(saved_meal_id=meal.id, name="x", calories=-1, **nothing),
    ):
        with pytest.raises(IntegrityError, match="ck_saved_meal"), db.begin_nested():
            db.add(item)
            db.flush()
