"""The character: a body that follows the user's training and food, as a real
one would.

GET /progress/muscles?today=<the user's day>. The rules, day by day from the
first workout:

- an exercise logged in a workout gives 1 point to the muscles it works first
  and half to the ones that help; on a day eaten in balance, a quarter more;
- a few days of rest cost nothing. From the fourth day without a workout
  every muscle loses 1% a day, and so does one left alone for over ten days;
- food above the target turns into fat, days in balance slowly take it off,
  days below the target take it off faster. A day with nothing logged, or too
  little to be a whole day, is unknown and changes nothing. Today is not over,
  so its food does not count yet.

Nothing is stored: all is counted from the logs at each read, so correcting
or deleting one corrects the character too.

The catalog says which muscles an exercise works, but only knows "chest" and
"shoulders" whole; which part is read from the exercise's English name.
"""

from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated, Literal, get_args

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.body import server_today
from app.dashboard import EARLIEST_DAY, intake, week_target
from app.errors import ApiError, ErrorCode
from app.models import (
    CatalogExercise,
    Exercise,
    User,
    Workout,
    WorkoutExercise,
    WorkoutSet,
)

router = APIRouter(prefix="/progress", tags=["progress"])

MuscleId = Literal[
    "chest_upper",
    "chest_mid",
    "chest_lower",
    "delt_front",
    "delt_side",
    "delt_rear",
    "biceps",
    "triceps",
    "forearms",
    "neck",
    "traps",
    "mid_back",
    "lats",
    "lower_back",
    "abs",
    "obliques",
    "glutes",
    "abductors",
    "adductors",
    "quads",
    "hamstrings",
    "calves",
]

WHOLE: dict[str, MuscleId] = {
    "biceps": "biceps",
    "triceps": "triceps",
    "forearms": "forearms",
    "neck": "neck",
    "traps": "traps",
    "middle back": "mid_back",
    "lats": "lats",
    "lower back": "lower_back",
    "glutes": "glutes",
    "abductors": "abductors",
    "adductors": "adductors",
    "quadriceps": "quads",
    "hamstrings": "hamstrings",
    "calves": "calves",
}
BACK = {"lats", "middle back", "traps"}
SIDEWAYS = (
    "twist",
    "oblique",
    "side ",
    "wood",
    "pallof",
    "rotation",
    "windmill",
    "bicycle",
    "cross-body",
    "heel touch",
)
DAY = timedelta(days=1)
RECENT_DAYS = 7
REST_DAYS = 3  # without any workout, and nothing is lost
ALONE_DAYS = 10  # without work for one muscle, while others train
KEPT = 0.99  # of a muscle, each day after that
FED = 1.25
# Food against the target: in balance, above, below, and too little to be all
ABOVE, BELOW, PARTIAL = 1.1, 0.85, 0.6
PROTEIN_SHARE = 0.15  # of the energy, for a day in balance
KCAL_PER_KG = 7700
FAT_DAYS = 365
FULL_KG = 6  # of surplus, where the figure stops getting rounder


class MusclePoints(BaseModel):
    id: MuscleId
    # Now, after what rest took away
    points: float
    # Everything ever gained
    earned: float
    # Gained in the last seven days, today included, and today alone
    recent: float
    today: float
    # Losing: too long without work
    fading: bool


class MusclesResponse(BaseModel):
    # Every muscle, also those without a point yet
    muscles: list[MusclePoints]
    # Logged exercises that are not from the catalog: their muscles are unknown
    unknown: list[str]
    # Since the last workout; null before the first
    rest_days: int | None
    # How round the figure is, 0 to 1, and how that moved in seven days
    fat: float
    fat_change: float
    # Of the last seven full days: with a full day of food, and in balance
    days_logged: int
    days_balanced: int


def has(name: str, *words: str) -> bool:
    return any(word in name for word in words)


def part_of(muscle: str, name: str, primary: list[str]) -> MuscleId | None:
    """The part of the body a catalog muscle means in this exercise."""
    name = name.lower()
    if muscle == "chest":
        # Hands up on a bench works the lower part, feet up the upper one
        push_up = has(name, "push-up", "pushup", "push up")
        if has(name, "incline", "low-to-high", "low cable"):
            return "chest_lower" if push_up else "chest_upper"
        if has(name, "decline", "feet elevated", "feet-elevated"):
            return "chest_upper" if push_up else "chest_lower"
        return "chest_lower" if has(name, "dip", "high-to-low") else "chest_mid"
    if muscle == "shoulders":
        if muscle not in primary:
            return "delt_rear" if BACK & set(primary) else "delt_front"
        if has(name, "rear", "reverse", "face pull", "pull-apart", "external"):
            return "delt_rear"
        return "delt_side" if has(name, "lateral", "upright") else "delt_front"
    if muscle == "abdominals":
        return "obliques" if has(name, *SIDEWAYS) else "abs"
    return WHOLE.get(muscle)


def points_of(
    name: str, primary: list[str], secondary: list[str]
) -> dict[MuscleId, float]:
    """What logging an exercise once gives: 1 to its main muscles, half to
    those that help."""
    points: dict[MuscleId, float] = {}
    for muscles, value in ((secondary, 0.5), (primary, 1.0)):
        for muscle in muscles:
            part = part_of(muscle, name, primary)
            if part is not None:
                points[part] = value
    return points


class Diet(BaseModel):
    """The days of food before today, against the target."""

    balanced: set[date] = set()
    full: set[date] = set()
    # At the end of each of the last days, 0 to 1
    fat: float = 0
    fat_before: float = 0


def read_diet(session: Session, user: User, today: date) -> Diet:
    """Today's target stands for all the days: old ones are not kept."""
    diet = Diet()
    target = week_target(session, user, today - today.weekday() * DAY)
    if not target:
        return diet
    surplus = 0.0
    eaten = intake(session, user, today - FAT_DAYS * DAY, today - DAY)
    for n in range(FAT_DAYS, 0, -1):
        day = today - n * DAY
        if n == RECENT_DAYS:
            diet.fat_before = min(surplus / FULL_KG, 1)
        food = eaten.get(day)
        if food is None or food["kcal"] < PARTIAL * target:
            continue
        diet.full.add(day)
        share = food["kcal"] / target
        if BELOW <= share <= ABOVE:
            surplus *= 0.97
            if food["protein"] * 4 >= PROTEIN_SHARE * food["kcal"]:
                diet.balanced.add(day)
        else:
            surplus += (food["kcal"] - target) / KCAL_PER_KG
        surplus = min(max(surplus, 0), FULL_KG)
    diet.fat = min(surplus / FULL_KG, 1)
    return diet


def read_gains(
    session: Session, user: User, today: date
) -> tuple[dict[date, dict[MuscleId, float]], set[str]]:
    """The points each day of training gave, and the exercises whose muscles
    are not known."""
    logged = session.execute(
        select(Exercise.name, Exercise.catalog_exercise_id, Workout.performed_on)
        .join(WorkoutExercise, WorkoutExercise.exercise_id == Exercise.id)
        .join(Workout, Workout.id == WorkoutExercise.workout_id)
        .where(
            Workout.user_id == user.id,
            Workout.performed_on <= today,
            select(WorkoutSet.id)
            .where(
                WorkoutSet.workout_exercise_id == WorkoutExercise.id,
                WorkoutSet.warmup.is_(False),
            )
            .exists(),
        )
    ).all()

    # From the catalog, or typed by hand with a catalog name
    ids = {row.catalog_exercise_id for row in logged if row.catalog_exercise_id}
    names = {row.name.lower() for row in logged if not row.catalog_exercise_id}
    by_id: dict[int, dict[MuscleId, float]] = {}
    by_name: dict[str, dict[MuscleId, float]] = {}
    for item in session.scalars(
        select(CatalogExercise).where(
            or_(
                CatalogExercise.id.in_(ids),
                func.lower(CatalogExercise.name).in_(names),
                func.lower(CatalogExercise.name_ro).in_(names),
            )
        )
    ):
        worth = points_of(item.name, item.primary_muscles, item.secondary_muscles)
        by_id[item.id] = worth
        for name in (item.name, item.name_ro):
            if name:
                by_name[name.lower()] = worth

    days: dict[date, dict[MuscleId, float]] = {}
    unknown: set[str] = set()
    for row in logged:
        day = days.setdefault(row.performed_on, defaultdict(float))
        if row.catalog_exercise_id:
            worth = by_id.get(row.catalog_exercise_id)
        else:
            worth = by_name.get(row.name.lower())
        if not worth:
            unknown.add(row.name)
            continue
        for muscle, value in worth.items():
            day[muscle] += value
    return days, unknown


def read_character(session: Session, user: User, today: date) -> MusclesResponse:
    """Live the days again, from the first workout to `today`."""
    diet = read_diet(session, user, today)
    gains, unknown = read_gains(session, user, today)
    size: dict[MuscleId, float] = defaultdict(float)
    earned: dict[MuscleId, float] = defaultdict(float)
    recent: dict[MuscleId, float] = defaultdict(float)
    worked: dict[MuscleId, date] = {}
    fading: set[MuscleId] = set()
    trained = None
    day = min(gains, default=today)
    while day <= today:
        if day in gains:
            trained = day
        for muscle, points in gains.get(day, {}).items():
            points *= FED if day in diet.balanced else 1
            size[muscle] += points
            earned[muscle] += points
            worked[muscle] = day
            if day > today - RECENT_DAYS * DAY:
                recent[muscle] += points
        resting = trained is not None and day - trained > REST_DAYS * DAY
        fading = {
            muscle
            for muscle, last in worked.items()
            if resting or day - last > ALONE_DAYS * DAY
        }
        # Today is not over: a workout may still come
        if day < today:
            for muscle in fading:
                size[muscle] *= KEPT
        day += DAY
    now = gains.get(today, {})
    week = {today - n * DAY for n in range(1, RECENT_DAYS + 1)}
    return MusclesResponse(
        muscles=[
            MusclePoints(
                id=muscle,
                points=round(size[muscle], 2),
                earned=round(earned[muscle], 2),
                recent=round(recent[muscle], 2),
                today=now.get(muscle, 0),
                fading=muscle in fading,
            )
            for muscle in get_args(MuscleId)
        ],
        unknown=sorted(unknown, key=str.lower),
        rest_days=None if trained is None else (today - trained).days,
        fat=round(diet.fat, 3),
        fat_change=round(diet.fat - diet.fat_before, 3),
        days_logged=len(diet.full & week),
        days_balanced=len(diet.balanced & week),
    )


@router.get("/muscles", response_model=MusclesResponse)
def read_muscles(
    today: Annotated[date, Query()],
    current_user: CurrentUser,
    session: SessionDep,
) -> MusclesResponse:
    """The character on the user's `today`."""
    if not EARLIEST_DAY <= today <= server_today() + timedelta(days=1):
        raise ApiError(ErrorCode.DATE_OUT_OF_RANGE)
    return read_character(session, current_user, today)
