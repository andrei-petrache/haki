"""The weekly training goal, its pause and the streak of weeks
(app/training.py)."""

from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.training import Pause, Plan, monday_of, streak
from tests.conftest import register_and_login
from tests.test_workouts import count_queries

GOAL = "/auth/me/training-goal"
PAUSE = "/auth/me/training-pause"
MONDAY = date(2026, 11, 9)
DAY = timedelta(days=1)
WEEK = timedelta(days=7)

Freeze = Callable[[date], None]


class Trainee:
    """One user on a day the test chooses; the server's clock moves along."""

    def __init__(self, client: TestClient, headers: dict[str, str], freeze: Freeze):
        self.client, self.headers, self.freeze = client, headers, freeze
        self.today = MONDAY

    def on(self, day: date) -> Trainee:
        self.today = day
        self.freeze(day)
        return self

    def call(self, method: str, path: str, **kwargs: Any) -> Any:
        response = self.client.request(
            method,
            path,
            params={"date": str(self.today)},
            headers=self.headers,
            **kwargs,
        )
        assert response.status_code == 200, response.text
        return response.json()

    def state(self) -> Any:
        return self.call("GET", GOAL)

    def aim(self, weekly_goal: int | None) -> Any:
        return self.call("PUT", GOAL, json={"weekly_goal": weekly_goal})

    def pause(self) -> Any:
        return self.call("PUT", PAUSE)

    def resume(self) -> Any:
        return self.call("DELETE", PAUSE)

    def train(self, *days: date) -> list[int]:
        """Log an empty workout on each day; a day may come twice."""
        ids = []
        for day in days:
            response = self.client.post(
                "/workouts",
                json={"performed_on": str(day), "exercises": []},
                headers=self.headers,
            )
            assert response.status_code == 201, response.text
            ids.append(response.json()["id"])
        return ids


@pytest.fixture
def me(
    client: TestClient, auth_headers: dict[str, str], freeze_today: Freeze
) -> Trainee:
    return Trainee(client, auth_headers, freeze_today).on(MONDAY)


def test_a_new_account_has_no_goal_and_no_streak(me: Trainee) -> None:
    assert me.state() == {
        "weekly_goal": None,
        "streak_weeks": 0,
        "paused_since": None,
        "week": {
            "start": "2026-11-09",
            "goal": None,
            "workouts": 0,
            "met": False,
            "paused": False,
        },
    }


def test_a_goal_without_any_workout_has_no_streak(me: Trainee) -> None:
    me.aim(3)

    state = me.on(MONDAY + 5 * WEEK).state()

    assert (state["weekly_goal"], state["streak_weeks"]) == (3, 0)


def test_this_week_counts_once_it_is_met_and_never_ends_the_streak(
    me: Trainee,
) -> None:
    me.aim(2)
    me.train(MONDAY, MONDAY + DAY)
    me.on(MONDAY + WEEK)

    before = me.state()
    me.train(MONDAY + WEEK)
    half = me.state()
    me.train(MONDAY + WEEK)  # twice on one day: two workouts, as on the dashboard
    met = me.state()

    assert [s["streak_weeks"] for s in (before, half, met)] == [1, 1, 2]
    assert [s["week"]["workouts"] for s in (before, half, met)] == [0, 1, 2]
    assert [s["week"]["met"] for s in (before, half, met)] == [False, False, True]


def test_a_missed_week_ends_the_streak(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + 2 * WEEK).train(MONDAY + 2 * WEEK)

    assert me.state()["streak_weeks"] == 1


def test_weeks_before_the_first_goal_do_not_count(me: Trainee) -> None:
    me.train(MONDAY - 2 * WEEK, MONDAY - WEEK, MONDAY)

    assert me.aim(1)["streak_weeks"] == 1


def test_deleting_or_moving_a_workout_changes_the_streak(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + WEEK)
    first, second = me.train(MONDAY + WEEK, MONDAY + WEEK)
    both = me.state()["streak_weeks"]

    me.client.delete(f"/workouts/{first}", headers=me.headers)
    after_delete = me.state()["streak_weeks"]
    me.client.put(
        f"/workouts/{second}",
        json={"performed_on": str(MONDAY + 3 * DAY), "exercises": []},
        headers=me.headers,
    )
    after_move = me.state()["streak_weeks"]

    assert (both, after_delete, after_move) == (2, 2, 1)


def test_the_streak_crosses_the_year_end(me: Trainee) -> None:
    # Monday 28 December 2026 to Sunday 3 January 2027 is one week
    december = date(2026, 12, 28)
    me.on(december - WEEK).aim(2)
    me.on(december - DAY).train(december - WEEK, december - DAY)
    me.on(date(2027, 1, 1)).train(date(2026, 12, 31), date(2027, 1, 1))
    in_january = me.state()
    me.on(date(2027, 1, 4)).train(date(2027, 1, 4), date(2027, 1, 4))

    assert in_january["week"]["start"] == "2026-12-28"
    assert in_january["week"]["workouts"] == 2
    assert in_january["streak_weeks"] == 2
    assert me.state()["streak_weeks"] == 3


@pytest.mark.parametrize("sunday", [date(2026, 3, 29), date(2026, 10, 25)])
def test_the_weeks_around_a_clock_change_are_ordinary_weeks(
    me: Trainee, sunday: date
) -> None:
    monday = sunday - 6 * DAY
    me.on(monday).aim(2)
    me.train(monday)
    # The Sunday of 23 or 25 hours belongs to its week, Monday to the next
    me.on(sunday).train(sunday)
    on_sunday = me.state()
    on_monday = me.on(sunday + DAY).state()

    assert (on_sunday["week"]["start"], on_sunday["streak_weeks"]) == (str(monday), 1)
    assert on_monday["week"]["start"] == str(sunday + DAY)
    assert (on_monday["week"]["workouts"], on_monday["streak_weeks"]) == (0, 1)


def test_today_is_the_clients_not_the_servers(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    # Already Monday for the client, still Sunday for the server
    me.freeze(MONDAY + WEEK - DAY)
    me.today = MONDAY + WEEK
    ahead = me.state()
    # And the other way round
    me.freeze(MONDAY + WEEK)
    me.today = MONDAY + WEEK - DAY
    behind = me.state()

    assert ahead["week"]["start"] == str(MONDAY + WEEK)
    assert behind["week"]["start"] == str(MONDAY)
    assert (ahead["streak_weeks"], behind["streak_weeks"]) == (1, 1)


# Changing the goal


def test_a_higher_goal_starts_next_monday_and_keeps_the_past(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + WEEK).train(MONDAY + WEEK)

    raised = me.aim(4)
    me.on(MONDAY + 2 * WEEK)
    next_week = me.state()

    # This week was already met; raising the goal does not undo it
    assert (raised["weekly_goal"], raised["week"]["goal"]) == (4, 1)
    assert (raised["week"]["met"], raised["streak_weeks"]) == (True, 2)
    assert (next_week["week"]["goal"], next_week["streak_weeks"]) == (4, 2)


def test_a_lower_goal_applies_this_week_and_not_to_the_past(me: Trainee) -> None:
    me.aim(3)
    me.train(MONDAY)  # 1 of 3: missed
    me.on(MONDAY + WEEK).train(MONDAY + WEEK)

    lowered = me.aim(1)

    assert (lowered["week"]["goal"], lowered["week"]["met"]) == (1, True)
    # Last week asked for 3 and stays missed
    assert lowered["streak_weeks"] == 1


def test_the_last_change_before_monday_wins(me: Trainee) -> None:
    me.aim(3)
    me.aim(5)
    me.aim(4)
    raised = me.state()
    back = me.aim(3)

    assert (raised["weekly_goal"], raised["week"]["goal"]) == (4, 3)
    assert (back["weekly_goal"], back["week"]["goal"]) == (3, 3)
    assert me.on(MONDAY + WEEK).state()["week"]["goal"] == 3


def test_no_goal_ends_the_streak_and_a_new_one_starts_afresh(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + WEEK).train(MONDAY + WEEK)

    cleared = me.aim(None)
    me.on(MONDAY + 2 * WEEK).train(MONDAY + 2 * WEEK)
    again = me.aim(1)

    assert (cleared["weekly_goal"], cleared["week"]["goal"]) == (None, None)
    assert (cleared["week"]["met"], cleared["streak_weeks"]) == (False, 0)
    assert again["streak_weeks"] == 1


def test_clearing_the_goal_by_mistake_is_undone_the_same_week(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + WEEK)

    me.aim(None)

    assert me.aim(1)["streak_weeks"] == 1


# Pauses


def test_a_pause_freezes_the_streak_for_as_long_as_it_lasts(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)

    paused = me.on(MONDAY + WEEK + 2 * DAY).pause()
    later = me.on(MONDAY + 6 * WEEK).state()

    assert paused["paused_since"] == "2026-11-18"
    assert paused["week"]["paused"] is True
    assert (later["streak_weeks"], later["week"]["paused"]) == (1, True)


def test_after_a_pause_the_weeks_it_touched_stay_frozen(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + WEEK).pause()

    # Back on a Tuesday: that week had a paused day, so it is still safe
    resumed = me.on(MONDAY + 2 * WEEK + DAY).resume()
    me.on(MONDAY + 3 * WEEK).train(MONDAY + 3 * WEEK)
    trained = me.state()
    missed = me.on(MONDAY + 5 * WEEK).state()

    assert (resumed["paused_since"], resumed["week"]["paused"]) == (None, True)
    assert (trained["week"]["paused"], trained["streak_weeks"]) == (False, 2)
    # An ordinary week missed after the pause ends the streak as usual
    assert missed["streak_weeks"] == 0


def test_a_pause_ended_on_monday_leaves_that_week_out(me: Trainee) -> None:
    me.pause()

    assert me.on(MONDAY + WEEK).resume()["week"]["paused"] is False


def test_a_week_met_before_the_pause_still_counts(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)

    paused = me.on(MONDAY + 3 * DAY).pause()

    assert (paused["week"]["met"], paused["streak_weeks"]) == (True, 1)


def test_a_pause_ended_the_same_day_never_was(me: Trainee) -> None:
    me.pause()

    resumed = me.resume()

    assert (resumed["paused_since"], resumed["week"]["paused"]) == (None, False)


def test_pausing_and_resuming_twice_is_harmless(me: Trainee) -> None:
    me.pause()
    again = me.on(MONDAY + DAY).pause()
    me.resume()
    ended = me.resume()

    assert again["paused_since"] == str(MONDAY)
    assert ended["paused_since"] is None


def test_pausing_right_after_a_pause_continues_it(me: Trainee) -> None:
    me.pause()
    me.on(MONDAY + 2 * DAY).resume()
    continued = me.pause()
    me.on(MONDAY + 4 * DAY).resume()
    # After a day without a pause it is a new one
    new = me.on(MONDAY + 5 * DAY).pause()

    assert continued["paused_since"] == str(MONDAY)
    assert new["paused_since"] == str(MONDAY + 5 * DAY)


def test_a_pause_by_a_client_a_day_behind_does_not_fail(me: Trainee) -> None:
    me.on(MONDAY + DAY).pause()
    me.on(MONDAY + 2 * DAY).resume()

    # The other device is still on the day before
    me.today = MONDAY + DAY
    paused = me.pause()

    assert paused["paused_since"] == str(MONDAY + DAY)


# The endpoints


@pytest.mark.parametrize("weekly_goal", [0, 8, -1, 2.5, "three"])
def test_a_goal_outside_1_to_7_is_refused(me: Trainee, weekly_goal: Any) -> None:
    response = me.client.put(
        GOAL,
        params={"date": str(MONDAY)},
        json={"weekly_goal": weekly_goal},
        headers=me.headers,
    )

    assert response.status_code == 422
    assert me.state()["weekly_goal"] is None


def test_the_goal_and_the_date_are_required(me: Trainee) -> None:
    no_goal = me.client.put(
        GOAL, params={"date": str(MONDAY)}, json={}, headers=me.headers
    )
    no_date = me.client.get(GOAL, headers=me.headers)

    assert (no_goal.status_code, no_date.status_code) == (422, 422)


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", GOAL), ("PUT", GOAL), ("PUT", PAUSE), ("DELETE", PAUSE)],
)
def test_every_endpoint_checks_the_login_and_the_date(
    me: Trainee, method: str, path: str
) -> None:
    body = {"weekly_goal": 3} if (method, path) == ("PUT", GOAL) else None

    anonymous = me.client.request(method, path, params={"date": str(MONDAY)}, json=body)
    far = me.client.request(
        method, path, params={"date": "2026-11-11"}, json=body, headers=me.headers
    )

    assert anonymous.status_code == 401
    assert (far.status_code, far.json()["code"]) == (422, "date_out_of_range")


def test_another_users_goal_pause_and_workouts_stay_apart(me: Trainee) -> None:
    me.aim(1)
    me.train(MONDAY)
    me.on(MONDAY + 2 * DAY).pause()
    headers = register_and_login(me.client, "mallory@example.com")
    other = Trainee(me.client, headers, me.freeze).on(me.today)

    assert other.state()["weekly_goal"] is None
    assert other.aim(2)["week"]["workouts"] == 0
    other.resume()

    mine = me.state()
    assert (mine["weekly_goal"], mine["streak_weeks"]) == (1, 1)
    assert mine["paused_since"] == str(MONDAY + 2 * DAY)


def test_the_state_takes_the_same_queries_however_long_the_history(
    me: Trainee,
) -> None:
    def queries() -> int:
        with count_queries() as statements:
            me.state()
        return len(statements)

    me.aim(1)
    first = queries()
    for n in range(20):
        me.on(MONDAY + n * WEEK).train(me.today)
        me.aim(1 + n % 2)

    # The user of the token, the goals with the pauses, the workouts
    assert (first, queries()) == (3, 3)


def test_a_streak_of_ten_years_is_counted_whole() -> None:
    start = monday_of(date(2016, 11, 9))
    weeks = [start + n * WEEK for n in range(520)]
    plan = Plan(goals=[(start, 2)], pauses=[Pause(weeks[100], weeks[101] - DAY)])
    workouts = {week: 2 for week in weeks if week != weeks[100]}

    assert streak(plan, workouts, weeks[-1]) == 519
