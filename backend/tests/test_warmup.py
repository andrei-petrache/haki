"""Warm-up sets are kept but count for nothing; each exercise has its own rest."""

from datetime import date

from tests.conftest import register_and_login


def test_warmups_are_kept_but_in_no_record_or_total(client, auth_headers):
    today = date.today().isoformat()
    exercise = client.post(
        "/exercises", json={"name": "Bench press"}, headers=auth_headers
    ).json()["id"]
    sets = [
        {"reps": 3, "weight_kg": 90, "warmup": True},
        {"reps": 5, "weight_kg": 80},
    ]

    created = client.post(
        "/workouts",
        json={
            "performed_on": today,
            "exercises": [{"exercise_id": exercise, "sets": sets}],
        },
        headers=auth_headers,
    )

    assert created.status_code == 201
    assert [s["warmup"] for s in created.json()["exercises"][0]["sets"]] == [
        True,
        False,
    ]

    def get(path, **params):
        return client.get(path, params=params, headers=auth_headers).json()

    assert get("/workouts")[0]["set_count"] == 1
    assert get(f"/exercises/{exercise}/best")["weight_kg"] == 80
    assert [s["weight_kg"] for s in get(f"/exercises/{exercise}/last")["sets"]] == [80]
    progress = get("/progress", today=today)
    assert progress["weeks"][-1]["sets"] == 1
    assert progress["weeks"][-1]["volume_kg"] == 400
    assert progress["exercises"][0]["best"]["weight_kg"] == 80


def test_a_rest_belongs_to_the_users_own_exercise(client, auth_headers):
    other = register_and_login(client, "other-rest@example.com")
    exercise = client.post(
        "/exercises", json={"name": "Squat"}, headers=auth_headers
    ).json()["id"]
    url = f"/exercises/{exercise}/rest"

    assert client.put(url, json={"rest_seconds": 180}, headers=other).status_code == 404
    assert (
        client.put(url, json={"rest_seconds": 5}, headers=auth_headers).status_code
        == 422
    )
    saved = client.put(url, json={"rest_seconds": 180}, headers=auth_headers)

    assert saved.json()["rest_seconds"] == 180
    listed = client.get("/exercises", headers=auth_headers).json()
    assert [e["rest_seconds"] for e in listed] == [180]
