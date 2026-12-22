from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.body import server_today
from app.config import settings
from app.consent import CURRENT_VERSIONS
from app.export import user_tables
from tests.conftest import register_and_login

EMAIL = "andrei@example.com"
# The password register_and_login signs up with
PASSWORD = "correct-horse-battery"
DAY = "2026-11-12"

__all__ = ["user_tables"]


def row_counts(session: Session) -> dict[str, int]:
    return {
        table.name: session.scalar(select(func.count()).select_from(table)) or 0
        for table in user_tables()
    }


def fill_account(client: TestClient, headers: dict[str, str]) -> None:
    """Something in every table a user's data lives in."""

    def post(path: str, body: dict[str, Any]) -> dict[str, Any]:
        response = client.post(path, json=body, headers=headers)
        assert response.status_code == 201, (path, response.text)
        return response.json()

    food = post(
        "/foods",
        {
            "name": "Rice",
            "calories_per_100g": 130,
            "protein_per_100g": 2.6,
            "carbs_per_100g": 28,
            "fat_per_100g": 0.3,
        },
    )
    client.put(f"/foods/{food['id']}/favourite", headers=headers)
    post(f"/foods/{food['id']}/portions", {"name": "bowl", "grams": 210})
    post(
        "/entries",
        {"food_id": food["id"], "eaten_on": DAY, "meal_type": "lunch", "grams": 150},
    )
    # With an Idempotency-Key, so the export also meets a stored UUID
    quick = client.post(
        "/entries/quick",
        json={"eaten_on": DAY, "meal_type": "snack", "calories": 200},
        headers=headers | {"Idempotency-Key": "8f14e45f-ceea-467f-a0e6-ab2e1b2a9c3d"},
    )
    assert quick.status_code == 201, quick.text
    saved = post(
        "/saved-meals",
        {
            "name": "My lunch",
            "foods": [{"food_id": food["id"], "grams": 150}],
            "quick_items": [{"name": "Coffee", "calories": 40}],
        },
    )
    logged = client.post(
        f"/saved-meals/{saved['id']}/log",
        json={"eaten_on": DAY, "meal_type": "dinner"},
        headers=headers | {"Idempotency-Key": "8f14e45f-ceea-467f-a0e6-ab2e1b2a9c3d"},
    )
    assert logged.status_code == 201, logged.text
    squat = post("/exercises", {"name": "Squat"})
    post(
        "/workouts",
        {
            "performed_on": DAY,
            "note": "Legs",
            "exercises": [
                {"exercise_id": squat["id"], "sets": [{"reps": 5, "weight_kg": 100}]}
            ],
        },
    )
    post(
        "/programs",
        {
            "name": "Legs",
            "days": [
                {
                    "position": 1,
                    "name": "Legs",
                    "exercises": [
                        {
                            "exercise_id": squat["id"],
                            "sets": 3,
                            "reps": 5,
                            "weight_kg": 100,
                        }
                    ],
                }
            ],
        },
    )
    today = server_today().isoformat()
    goal = client.put(
        "/auth/me/training-goal",
        params={"date": today},
        json={"weekly_goal": 3},
        headers=headers,
    )
    assert goal.status_code == 200, goal.text
    pause = client.put(
        "/auth/me/training-pause", params={"date": today}, headers=headers
    )
    assert pause.status_code == 200, pause.text
    # Body weight sits behind a flag, off by default: on for this part only
    enabled = settings.body_weight_enabled
    settings.body_weight_enabled = True
    try:
        # Weight needs the health-data consent first
        consent = {"version": CURRENT_VERSIONS["health_data"], "locale": "en"}
        given = client.put(
            "/auth/me/consents/health_data", json=consent, headers=headers
        )
        assert given.status_code == 200, given.text
        weighed = client.put(
            f"/weights/{today}", json={"weight_kg": 80}, headers=headers
        )
        assert weighed.status_code == 201, weighed.text
        goal = {"target_mode": "adaptive", "goal_kg_per_week": -0.5}
        assert (
            client.put("/auth/me/goal", json=goal, headers=headers).status_code == 200
        )
        # The first read of the week stores the week's estimate
        target = client.get("/targets/current", params={"date": today}, headers=headers)
        assert target.status_code == 200, target.text
    finally:
        settings.body_weight_enabled = enabled
    # The reset too (the log backend: no e-mail leaves the test)
    enabled = settings.password_reset_enabled
    settings.password_reset_enabled = True
    try:
        email = client.get("/auth/me", headers=headers).json()["email"]
        asked = client.post("/auth/password-reset", json={"email": email})
        assert asked.status_code == 202, asked.text
    finally:
        settings.password_reset_enabled = enabled
    # And a verification link, for an account that never confirmed one
    enabled = settings.email_verification_enabled
    settings.email_verification_enabled = True
    try:
        sent = client.post("/auth/email-verification", headers=headers)
        assert sent.status_code == 202, sent.text
    finally:
        settings.email_verification_enabled = enabled
    # And an open invitation
    enabled = settings.invitations_enabled
    inviters = settings.invitation_user_ids
    settings.invitations_enabled = True
    settings.invitation_user_ids = frozenset(
        {client.get("/auth/me", headers=headers).json()["id"]}
    )
    try:
        post("/auth/me/invitations", {})
    finally:
        settings.invitations_enabled = enabled
        settings.invitation_user_ids = inviters


def delete_account(
    client: TestClient, headers: dict[str, str], password: str = PASSWORD
) -> Any:
    return client.request(
        "DELETE", "/auth/me", json={"password": password}, headers=headers
    )


def test_delete_account_leaves_no_row_in_any_table(
    client: TestClient, session: Session
) -> None:
    headers = register_and_login(client, EMAIL)
    fill_account(client, headers)
    # Each table has something to delete; a new table that fill_account
    # does not reach fails here, until it does
    assert [name for name, n in row_counts(session).items() if n == 0] == []

    response = delete_account(client, headers)

    assert response.status_code == 204
    assert row_counts(session) == {table.name: 0 for table in user_tables()}


def test_delete_account_keeps_everyone_elses_data(
    client: TestClient, session: Session
) -> None:
    mine = register_and_login(client, EMAIL)
    theirs = register_and_login(client, "mallory@example.com")
    fill_account(client, mine)
    fill_account(client, theirs)
    before = row_counts(session)

    delete_account(client, mine)

    after = row_counts(session)
    # Exactly half of every table is left: the other user's half
    assert after == {name: n // 2 for name, n in before.items()}
    assert client.get("/foods", headers=theirs).json()[0]["name"] == "Rice"


def test_after_deleting_the_token_is_refused_and_the_email_is_free(
    client: TestClient,
) -> None:
    headers = register_and_login(client, EMAIL)

    delete_account(client, headers)

    assert client.get("/auth/me", headers=headers).status_code == 401
    login = client.post("/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert login.status_code == 401
    signup = client.post("/auth/signup", json={"email": EMAIL, "password": PASSWORD})
    assert signup.status_code == 201


def test_wrong_password_is_403_and_deletes_nothing(
    client: TestClient, session: Session
) -> None:
    headers = register_and_login(client, EMAIL)
    fill_account(client, headers)
    before = row_counts(session)

    response = delete_account(client, headers, password="not-my-password")

    # Not 401: the token is valid, and clients sign out on a 401
    assert response.status_code == 403
    assert row_counts(session) == before
    assert client.get("/auth/me", headers=headers).status_code == 200


@pytest.mark.parametrize("body", [None, {}, {"password": "x" * 129}])
def test_delete_account_rejects_a_missing_or_invalid_password(
    client: TestClient, session: Session, body: Any
) -> None:
    headers = register_and_login(client, EMAIL)

    response = client.request("DELETE", "/auth/me", json=body, headers=headers)

    assert response.status_code == 422
    assert client.get("/auth/me", headers=headers).status_code == 200


def test_delete_account_requires_login(client: TestClient) -> None:
    response = client.request("DELETE", "/auth/me", json={"password": PASSWORD})

    assert response.status_code == 401
