from fastapi.testclient import TestClient

from tests.test_exercises import create_exercise
from tests.test_programs import create_program, program
from tests.test_workouts import DAY, count_queries, create_workout, workout

Headers = dict[str, str]


def start(client: TestClient, headers: Headers, created: dict) -> dict:
    day_id = created["days"][0]["id"]
    response = client.post(
        f"/programs/{created['id']}/days/{day_id}/workouts",
        json={"performed_on": DAY},
        headers=headers,
    )
    assert response.status_code == 201
    return response.json()


def test_a_workout_logged_by_hand_has_no_program_day(
    client: TestClient, auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]

    created = create_workout(client, auth_headers, workout(squat))

    assert created["program_day_id"] is None
    assert created["program_id"] is None


def test_a_started_workout_remembers_its_day(
    client: TestClient, auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plan = create_program(client, auth_headers, program(squat))

    started = start(client, auth_headers, plan)

    assert started["program_day_id"] == plan["days"][0]["id"]
    assert started["program_id"] == plan["id"]
    stored = client.get(f"/workouts/{started['id']}", headers=auth_headers).json()
    assert stored["program_day_id"] == plan["days"][0]["id"]
    assert stored["program_id"] == plan["id"]


def test_editing_a_started_workout_keeps_its_day(
    client: TestClient, auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plan = create_program(client, auth_headers, program(squat))
    started = start(client, auth_headers, plan)

    response = client.put(
        f"/workouts/{started['id']}",
        json=workout(squat, note="Heavier today"),
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["program_day_id"] == plan["days"][0]["id"]
    assert response.json()["program_id"] == plan["id"]


def list_links(client: TestClient, headers: Headers) -> dict[int, tuple]:
    """Each listed workout's id with its program day and program."""
    response = client.get("/workouts?limit=100", headers=headers)
    assert response.status_code == 200
    return {
        item["id"]: (item["program_day_id"], item["program_id"])
        for item in response.json()
    }


def test_the_list_links_only_workouts_started_from_a_program(
    client: TestClient, auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plan = create_program(client, auth_headers, program(squat))
    started = start(client, auth_headers, plan)
    by_hand = create_workout(client, auth_headers, workout(squat))

    links = list_links(client, auth_headers)

    assert links == {
        started["id"]: (plan["days"][0]["id"], plan["id"]),
        by_hand["id"]: (None, None),
    }


def test_the_list_unlinks_a_workout_whose_program_day_was_deleted(
    client: TestClient, auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plan = create_program(client, auth_headers, program(squat))
    started = start(client, auth_headers, plan)
    # Without its id, the day in the body replaces the stored one
    replaced = client.put(
        f"/programs/{plan['id']}", json=program(squat), headers=auth_headers
    )
    assert replaced.status_code == 200

    links = list_links(client, auth_headers)

    assert links == {started["id"]: (None, None)}


def test_the_list_never_shows_another_users_started_workout(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plan = create_program(client, auth_headers, program(squat))
    own = start(client, auth_headers, plan)
    other_squat = create_exercise(client, other_auth_headers, "Squat")["id"]
    other_plan = create_program(client, other_auth_headers, program(other_squat))
    other = start(client, other_auth_headers, other_plan)

    own_links = list_links(client, auth_headers)
    other_links = list_links(client, other_auth_headers)

    assert own_links == {own["id"]: (plan["days"][0]["id"], plan["id"])}
    assert other_links == {other["id"]: (other_plan["days"][0]["id"], other_plan["id"])}


def test_the_list_takes_the_same_queries_however_many_workouts(
    client: TestClient, auth_headers: Headers
) -> None:
    # Each from its own program: a day shared by all would be loaded only once
    # and hide a query per workout
    squat = create_exercise(client, auth_headers, "Squat")["id"]
    plans = [
        create_program(client, auth_headers, program(squat, name=f"Plan {n}"))
        for n in range(10)
    ]
    start(client, auth_headers, plans[0])
    with count_queries() as one:
        one_link = list_links(client, auth_headers)
    for plan in plans[1:]:
        start(client, auth_headers, plan)

    with count_queries() as many:
        many_links = list_links(client, auth_headers)

    assert (len(one_link), len(many_links)) == (1, 10)
    assert {program_id for _, program_id in many_links.values()} == {
        plan["id"] for plan in plans
    }
    # The signed-in user, then the list
    assert (len(one), len(many)) == (2, 2)
