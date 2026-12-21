"""The weekly training goal, and the streak of weeks that met it.

GET and PUT /auth/me/training-goal; PUT and DELETE /auth/me/training-pause.
All four take the client's today (?date=) and answer the same state.

Weeks run Monday to Sunday, as on the dashboard, and a workout counts on its
own local date, so no time zone or clock change moves one. The streak is
never stored: it is counted from the workouts at each read, so deleting or
moving a workout changes it, and nothing can drift.

What must not change is what each week was asked for. So the goal is kept as
history (TrainingGoal: from which week, how many), and pauses as ranges of
days (TrainingPause). A change writes this week or the next, never a past one:

- a lower goal, no goal, or a first goal applies from this week;
- a higher goal applies from next Monday, so raising it never undoes a week
  already met, nor makes the one under way harder.

A pause freezes: a week with a paused day in it does not end the streak when
its goal was missed. If the goal was met anyway, the week counts. A week
without a goal ends the streak; to stop for a while there is the pause.
"""

from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated, NamedTuple

from fastapi import APIRouter, Query
from sqlalchemy import Date, Integer, cast, delete, func, null, select, union_all
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.body import check_near_today
from app.locks import lock_account
from app.models import TrainingGoal, TrainingPause, User, Workout
from app.schemas import TrainingGoalIn, TrainingGoalResponse, TrainingWeek

DAY = timedelta(days=1)
WEEK = timedelta(days=7)

router = APIRouter(prefix="/auth/me", tags=["training"])

# The client's own today: its day may differ from the server's by one
TodayQuery = Annotated[date, Query(alias="date")]


class Pause(NamedTuple):
    starts_on: date
    ends_on: date | None  # the last day paused; None while it goes on


class Plan(NamedTuple):
    """What the user asked of each week, oldest first."""

    goals: list[tuple[date, int | None]]  # (from which Monday, how many)
    pauses: list[Pause]

    def goal_in(self, monday: date) -> int | None:
        """The goal of that week: the last one set for it or before it."""
        goal = None
        for from_week, weekly_goal in self.goals:
            if from_week > monday:
                break
            goal = weekly_goal
        return goal

    def is_paused(self, monday: date) -> bool:
        """Whether a pause covers any day of that week."""
        return any(
            pause.starts_on < monday + WEEK
            and (pause.ends_on is None or pause.ends_on >= monday)
            for pause in self.pauses
        )


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def read_plan(session: Session, user: User) -> Plan:
    """The user's goals and pauses, in one query."""
    goals = select(
        TrainingGoal.from_week.label("day"),
        cast(null(), Date).label("ends_on"),
        TrainingGoal.weekly_goal.label("weekly_goal"),
        cast(null(), Integer).label("pause_id"),
    ).where(TrainingGoal.user_id == user.id)
    pauses = select(
        TrainingPause.starts_on,
        TrainingPause.ends_on,
        cast(null(), Integer),
        TrainingPause.id,
    ).where(TrainingPause.user_id == user.id)
    plan = Plan(goals=[], pauses=[])
    for day, ends_on, weekly_goal, pause_id in session.execute(
        union_all(goals, pauses).order_by("day")
    ):
        if pause_id is None:
            plan.goals.append((day, weekly_goal))
        else:
            plan.pauses.append(Pause(day, ends_on))
    return plan


def workouts_by_week(
    session: Session, user: User, start: date, end: date
) -> dict[date, int]:
    """Workouts per week, by its Monday, from `start` to `end`. One range of
    the (user_id, performed_on) index, grouped by day in the database."""
    weeks: dict[date, int] = defaultdict(int)
    for day, count in session.execute(
        select(Workout.performed_on, func.count())
        .where(Workout.user_id == user.id, Workout.performed_on.between(start, end))
        .group_by(Workout.performed_on)
    ):
        weeks[monday_of(day)] += count
    return weeks


def streak(plan: Plan, workouts: dict[date, int], this_week: date) -> int:
    """Weeks in a row that met their goal, back from `this_week`, which counts
    once it is met and never ends the streak while it can still be."""
    weeks = 0
    week = this_week
    while (goal := plan.goal_in(week)) is not None:
        if workouts.get(week, 0) >= goal:
            weeks += 1
        elif week != this_week and not plan.is_paused(week):
            break
        week -= WEEK
    return weeks


def state_on(session: Session, user: User, today: date) -> TrainingGoalResponse:
    """The goal, the pause, this week and the streak, in two queries."""
    plan = read_plan(session, user)
    monday = monday_of(today)
    # No week before the first goal can count
    first = min([monday, *(from_week for from_week, _ in plan.goals)])
    workouts = workouts_by_week(session, user, first, monday + WEEK - DAY)
    goal, done = plan.goal_in(monday), workouts.get(monday, 0)
    last_pause = plan.pauses[-1] if plan.pauses else None
    return TrainingGoalResponse(
        weekly_goal=plan.goals[-1][1] if plan.goals else None,
        streak_weeks=streak(plan, workouts, monday),
        paused_since=(
            last_pause.starts_on if last_pause and last_pause.ends_on is None else None
        ),
        week=TrainingWeek(
            start=monday,
            goal=goal,
            workouts=done,
            met=goal is not None and done >= goal,
            paused=plan.is_paused(monday),
        ),
    )


def newest_pause(session: Session, user: User) -> TrainingPause | None:
    query = (
        select(TrainingPause)
        .where(TrainingPause.user_id == user.id)
        .order_by(TrainingPause.starts_on.desc())
        .limit(1)
    )
    return session.scalar(query)


@router.get("/training-goal", response_model=TrainingGoalResponse)
def read_training_goal(
    today: TodayQuery, current_user: CurrentUser, session: SessionDep
) -> TrainingGoalResponse:
    """The weekly goal, this week's progress and the streak of weeks."""
    check_near_today(today)
    return state_on(session, current_user, today)


@router.put("/training-goal", response_model=TrainingGoalResponse)
def set_training_goal(
    data: TrainingGoalIn,
    today: TodayQuery,
    current_user: CurrentUser,
    session: SessionDep,
) -> TrainingGoalResponse:
    """Aim for 1 to 7 workouts a week, or none with null. A higher goal than
    this week's starts next Monday, anything else this week; past weeks keep
    the goal they had."""
    check_near_today(today)
    # Two changes at once would both insert the same week
    lock_account(session, current_user)
    monday = monday_of(today)
    current, wanted = read_plan(session, current_user).goal_in(monday), data.weekly_goal
    raised = current is not None and wanted is not None and wanted > current
    from_week = monday + WEEK if raised else monday
    session.execute(
        delete(TrainingGoal).where(
            TrainingGoal.user_id == current_user.id,
            TrainingGoal.from_week >= from_week,
        )
    )
    session.add(
        TrainingGoal(user_id=current_user.id, from_week=from_week, weekly_goal=wanted)
    )
    session.commit()
    return state_on(session, current_user, today)


@router.put("/training-pause", response_model=TrainingGoalResponse)
def pause_training(
    today: TodayQuery, current_user: CurrentUser, session: SessionDep
) -> TrainingGoalResponse:
    """Freeze the streak from today until DELETE. Idempotent; pausing again
    right after a pause continues it, so pauses never overlap."""
    check_near_today(today)
    lock_account(session, current_user)
    pause = newest_pause(session, current_user)
    if pause is None or (pause.ends_on is not None and pause.ends_on < today - DAY):
        session.add(TrainingPause(user_id=current_user.id, starts_on=today))
    else:
        pause.ends_on = None
    session.commit()
    return state_on(session, current_user, today)


@router.delete("/training-pause", response_model=TrainingGoalResponse)
def resume_training(
    today: TodayQuery, current_user: CurrentUser, session: SessionDep
) -> TrainingGoalResponse:
    """End the pause: yesterday was its last day. One that began today is
    removed, as if never set. Idempotent."""
    check_near_today(today)
    lock_account(session, current_user)
    pause = newest_pause(session, current_user)
    if pause is not None and pause.ends_on is None:
        if pause.starts_on >= today:
            session.delete(pause)
        else:
            pause.ends_on = today - DAY
    session.commit()
    return state_on(session, current_user, today)
