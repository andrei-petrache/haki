"""The hunter: a level, four stats, today's quests and the badges, all read
from what the user really logged.

GET /progress/hunter?today=<the user's day>. The rules:

- a day with a workout gives 100 XP and 5 for each set, up to 20 sets; beating
  the best weight of an exercise gives 50, up to three times a day;
- a day with three meals logged gives 30 XP, and 20 more when at least a fifth
  of its energy is protein;
- a week with three days of training gives 100 XP.

Nothing here rewards eating less, a lower body weight or training without
rest: the week's quest is met with three days. XP does not depend on the
calorie target, so changing it moves no level. Nothing is stored: all is
counted from the logs at each read, as the character is (app/muscles.py).
"""

from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.body import server_today
from app.dashboard import EARLIEST_DAY, intake
from app.errors import ApiError, ErrorCode
from app.models import (
    MealEntry,
    QuickEntry,
    User,
    Workout,
    WorkoutExercise,
    WorkoutSet,
)
from app.muscles import read_character

router = APIRouter(prefix="/progress", tags=["progress"])

DAY = timedelta(days=1)
WORKOUT_XP, SET_XP, MAX_SETS = 100, 5, 20
RECORD_XP, MAX_RECORDS = 50, 3
MEALS_XP, MEALS = 30, 3
PROTEIN_XP, PROTEIN_SHARE = 20, 0.2
WEEK_XP, WEEK_DAYS = 100, 3
RANK_WEEKS = 12
MONTH = 28
# Where a stat reads 100, or half of it for strength
FULL_SETS_A_WEEK = 60
HALF_STRENGTH = 150

QuestId = Literal["workout", "meals", "protein", "week"]
BadgeId = Literal["workouts", "volume", "records", "streak", "weeks", "meals"]

# Each badge in steps; the numbers are workouts, tonnes lifted, records,
# days in a row, weeks trained and days with three meals
BADGES: dict[BadgeId, tuple[int, ...]] = {
    "workouts": (1, 10, 50, 100, 250),
    "volume": (10, 50, 100, 500, 1000),
    "records": (1, 10, 25, 50, 100),
    "streak": (3, 7, 14, 30, 100),
    "weeks": (1, 4, 12, 26, 52),
    "meals": (1, 7, 30, 100, 365),
}


class Stats(BaseModel):
    """0 to 100 each."""

    strength: int
    endurance: int
    consistency: int
    discipline: int


class Quest(BaseModel):
    id: QuestId
    value: int
    goal: int
    xp: int
    done: bool


class Badge(BaseModel):
    id: BadgeId
    value: int
    # How many of its steps are reached, and what the next one takes; null
    # when all are
    step: int
    reached: int | None
    next: int | None


class HunterResponse(BaseModel):
    level: int
    xp: int
    # Inside this level: gained so far, and what the whole of it takes
    level_xp: int
    level_goal: int
    today_xp: int
    streak: int
    # Of the last twelve, this one included: the rank stands on it
    weeks_trained: int
    stats: Stats
    quests: list[Quest]
    badges: list[Badge]


def level_of(xp: int) -> tuple[int, int, int]:
    """The level, the XP inside it, and what it takes: 200, 300, 400..."""
    level, goal = 1, 200
    while xp >= goal:
        xp -= goal
        level += 1
        goal += 100
    return level, xp, goal


def monday(day: date) -> date:
    return day - day.weekday() * DAY


class Training:
    """Workouts, sets, kilograms and records, day by day."""

    def __init__(self, session: Session, user: User, today: date) -> None:
        self.workouts = 0
        self.volume = 0.0
        self.sets: dict[date, int] = defaultdict(int)
        self.records: dict[date, int] = defaultdict(int)
        rows = session.execute(
            select(
                Workout.performed_on,
                WorkoutExercise.exercise_id,
                func.count(WorkoutSet.id),
                func.sum(WorkoutSet.reps * WorkoutSet.weight_kg),
                func.max(WorkoutSet.weight_kg),
            )
            .join(WorkoutExercise, WorkoutExercise.workout_id == Workout.id)
            .join(WorkoutSet, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
            .where(
                Workout.user_id == user.id,
                Workout.performed_on <= today,
                WorkoutSet.warmup.is_(False),
            )
            .group_by(Workout.performed_on, WorkoutExercise.exercise_id)
            .order_by(Workout.performed_on)
        )
        best: dict[int, float] = {}
        for day, exercise, sets, volume, top in rows:
            self.sets[day] += sets
            self.volume += float(volume or 0)
            # The first time is where records start from, not one
            if exercise in best and top > best[exercise]:
                self.records[day] += 1
            best[exercise] = max(top, best.get(exercise, 0))
        self.workouts = (
            session.scalar(
                select(func.count(func.distinct(Workout.id)))
                .join(WorkoutExercise, WorkoutExercise.workout_id == Workout.id)
                .join(WorkoutSet, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
                .where(
                    Workout.user_id == user.id,
                    Workout.performed_on <= today,
                    WorkoutSet.warmup.is_(False),
                )
            )
            or 0
        )
        self.weeks: dict[date, int] = defaultdict(int)
        for day in self.sets:
            self.weeks[monday(day)] += 1


def meals_by_day(session: Session, user: User, today: date) -> dict[date, int]:
    """How many of the four meals have something logged, for each day."""
    meals: dict[date, set[str]] = defaultdict(set)
    for entry in (MealEntry, QuickEntry):
        rows = session.execute(
            select(entry.eaten_on, entry.meal_type)
            .where(entry.user_id == user.id, entry.eaten_on <= today)
            .distinct()
        )
        for day, meal in rows:
            meals[day].add(meal)
    return {day: len(found) for day, found in meals.items()}


def streaks(days: set[date], today: date) -> tuple[int, int]:
    """Days in a row with something logged: now, and the longest ever. Today
    is not over, so it cannot break one."""
    longest = run = 0
    before: date | None = None
    for day in sorted(days):
        run = run + 1 if before is not None and day - before == DAY else 1
        longest = max(longest, run)
        before = day
    return (run if before in (today, today - DAY) else 0), longest


def protein_share(food: dict[str, float] | None) -> float:
    if not food or food["kcal"] <= 0:
        return 0
    return food["protein"] * 4 / food["kcal"]


def badge(name: BadgeId, value: int) -> Badge:
    steps = BADGES[name]
    step = sum(value >= needed for needed in steps)
    return Badge(
        id=name,
        value=value,
        step=step,
        reached=steps[step - 1] if step else None,
        next=steps[step] if step < len(steps) else None,
    )


def percent(share: float) -> int:
    return round(100 * min(max(share, 0), 1))


def read_hunter(session: Session, user: User, today: date) -> HunterResponse:
    training = Training(session, user, today)
    meals = meals_by_day(session, user, today)
    whole = {day for day, count in meals.items() if count >= MEALS}
    eaten = intake(session, user, min(meals), today) if meals else {}

    def xp_of(day: date) -> int:
        xp = 0
        if sets := training.sets.get(day):
            xp += WORKOUT_XP + SET_XP * min(sets, MAX_SETS)
            xp += RECORD_XP * min(training.records.get(day, 0), MAX_RECORDS)
        if day in whole:
            xp += MEALS_XP
            if protein_share(eaten.get(day)) >= PROTEIN_SHARE:
                xp += PROTEIN_XP
        return xp

    xp = sum(xp_of(day) for day in training.sets.keys() | whole)
    full_weeks = [week for week, days in training.weeks.items() if days >= WEEK_DAYS]
    xp += WEEK_XP * len(full_weeks)
    level, level_xp, level_goal = level_of(xp)

    this_week = monday(today)
    since = this_week - (RANK_WEEKS - 1) * 7 * DAY
    weeks_trained = sum(week >= since for week in training.weeks)
    month = today - (MONTH - 1) * DAY
    streak, longest = streaks(training.sets.keys() | meals.keys(), today)
    points = sum(m.points for m in read_character(session, user, today).muscles)
    month_sets = sum(n for day, n in training.sets.items() if day >= month)

    share = protein_share(eaten.get(today))
    protein = min(round(100 * share), 100)
    trained_today = today in training.sets
    week_days = training.weeks.get(this_week, 0)
    goal = round(100 * PROTEIN_SHARE)
    return HunterResponse(
        level=level,
        xp=xp,
        level_xp=level_xp,
        level_goal=level_goal,
        today_xp=xp_of(today),
        streak=streak,
        weeks_trained=weeks_trained,
        stats=Stats(
            strength=percent(points / (points + HALF_STRENGTH)),
            endurance=percent(month_sets / 4 / FULL_SETS_A_WEEK),
            consistency=percent(weeks_trained / RANK_WEEKS),
            discipline=percent(sum(day >= month for day in whole) / MONTH),
        ),
        quests=[
            Quest(
                id="workout",
                value=int(trained_today),
                goal=1,
                xp=WORKOUT_XP,
                done=trained_today,
            ),
            Quest(
                id="meals",
                value=min(meals.get(today, 0), MEALS),
                goal=MEALS,
                xp=MEALS_XP,
                done=today in whole,
            ),
            Quest(
                id="protein",
                value=protein,
                goal=goal,
                xp=PROTEIN_XP,
                # Counts once the day has its three meals
                done=today in whole and share >= PROTEIN_SHARE,
            ),
            Quest(
                id="week",
                value=min(week_days, WEEK_DAYS),
                goal=WEEK_DAYS,
                xp=WEEK_XP,
                done=week_days >= WEEK_DAYS,
            ),
        ],
        badges=[
            badge("workouts", training.workouts),
            badge("volume", int(training.volume // 1000)),
            badge("records", sum(training.records.values())),
            badge("streak", longest),
            badge("weeks", len(training.weeks)),
            badge("meals", len(whole)),
        ],
    )


@router.get("/hunter", response_model=HunterResponse)
def read_status(
    today: Annotated[date, Query()],
    current_user: CurrentUser,
    session: SessionDep,
) -> HunterResponse:
    """The user's level, stats, quests and badges on their `today`."""
    if not EARLIEST_DAY <= today <= server_today() + timedelta(days=1):
        raise ApiError(ErrorCode.DATE_OUT_OF_RANGE)
    return read_hunter(session, current_user, today)
