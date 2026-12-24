"""Training over time: the last twelve weeks, this month beside the one
before, and how each exercise's top set moved, in one request.

GET /progress?today=<the user's day>. Read-only, from logged workouts only:
nothing is estimated (no projected one-rep max).
"""

from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.body import server_today
from app.dashboard import EARLIEST_DAY, Training
from app.errors import ApiError, ErrorCode
from app.models import Exercise, User, Workout, WorkoutExercise, WorkoutSet

router = APIRouter(prefix="/progress", tags=["progress"])

# Long enough to hold this month and the whole one before it
WEEKS = 12
MAX_EXERCISES = 12


class TrainingTotals(BaseModel):
    workouts: int
    sets: int
    volume_kg: float


class WeekTraining(TrainingTotals):
    week_start: date


class MonthTraining(TrainingTotals):
    month_start: date


class TopSet(BaseModel):
    performed_on: date
    reps: int
    weight_kg: float


class ExerciseProgress(BaseModel):
    exercise_id: int
    name: str
    # Days with it in these weeks
    sessions: int
    # The best set ever: the heaviest, then the most reps, then the earliest
    best: TopSet
    # The best set of each day in these weeks, oldest first
    points: list[TopSet]


class ProgressResponse(BaseModel):
    # Oldest first, the current week last; weeks without training included
    weeks: list[WeekTraining]
    month: MonthTraining
    previous_month: MonthTraining
    # The most trained in these weeks first
    exercises: list[ExerciseProgress]


def totals(training: Training, start: date, end: date) -> TrainingTotals:
    """The training from `start` to `end`, both included."""
    days = [start + timedelta(days=n) for n in range((end - start).days + 1)]
    return TrainingTotals(
        workouts=sum(training.workouts.get(day, 0) for day in days),
        sets=sum(training.sets.get(day, 0) for day in days),
        volume_kg=round(sum(training.volume.get(day, 0.0) for day in days), 1),
    )


def exercise_progress(
    session: Session, user: User, start: date, end: date
) -> list[ExerciseProgress]:
    """The top set per day of the exercises trained most from `start` to
    `end`, with the best set of each, whenever it was."""
    rows = session.execute(
        select(
            Exercise.id,
            Exercise.name,
            Workout.performed_on,
            WorkoutSet.reps,
            WorkoutSet.weight_kg,
        )
        .join(WorkoutExercise, WorkoutExercise.id == WorkoutSet.workout_exercise_id)
        .join(Workout, Workout.id == WorkoutExercise.workout_id)
        .join(Exercise, Exercise.id == WorkoutExercise.exercise_id)
        .where(
            Workout.user_id == user.id,
            Workout.performed_on.between(start, end),
            WorkoutSet.warmup.is_(False),
        )
    )
    names: dict[int, str] = {}
    top: dict[int, dict[date, tuple[float, int]]] = defaultdict(dict)
    for exercise_id, name, day, reps, weight in rows:
        names[exercise_id] = name
        top[exercise_id][day] = max(
            top[exercise_id].get(day, (weight, reps)), (weight, reps)
        )
    shown = sorted(top, key=lambda i: (-len(top[i]), names[i].lower()))[:MAX_EXERCISES]

    place = (
        func.row_number()
        .over(
            partition_by=WorkoutExercise.exercise_id,
            order_by=(
                WorkoutSet.weight_kg.desc(),
                WorkoutSet.reps.desc(),
                Workout.performed_on,
            ),
        )
        .label("place")
    )
    ranked = (
        select(
            WorkoutExercise.exercise_id,
            Workout.performed_on,
            WorkoutSet.reps,
            WorkoutSet.weight_kg,
            place,
        )
        .join(WorkoutExercise, WorkoutExercise.id == WorkoutSet.workout_exercise_id)
        .join(Workout, Workout.id == WorkoutExercise.workout_id)
        # Not after `end`: a workout dated ahead is no record yet
        .where(
            Workout.user_id == user.id,
            Workout.performed_on <= end,
            WorkoutExercise.exercise_id.in_(shown),
            WorkoutSet.warmup.is_(False),
        )
        .subquery()
    )
    best = {
        row.exercise_id: TopSet(
            performed_on=row.performed_on, reps=row.reps, weight_kg=row.weight_kg
        )
        for row in session.execute(select(ranked).where(ranked.c.place == 1))
    }
    return [
        ExerciseProgress(
            exercise_id=i,
            name=names[i],
            sessions=len(top[i]),
            best=best[i],
            points=[
                TopSet(performed_on=day, reps=reps, weight_kg=weight)
                for day, (weight, reps) in sorted(top[i].items())
            ],
        )
        for i in shown
    ]


@router.get("", response_model=ProgressResponse)
def read_progress(
    today: Annotated[date, Query()],
    current_user: CurrentUser,
    session: SessionDep,
) -> ProgressResponse:
    """Training up to the user's `today`, by week, by month and by exercise."""
    if not EARLIEST_DAY <= today <= server_today() + timedelta(days=1):
        raise ApiError(ErrorCode.DATE_OUT_OF_RANGE)
    monday = today - timedelta(days=today.weekday())
    first = monday - timedelta(weeks=WEEKS - 1)
    month = today.replace(day=1)
    month_before = (month - timedelta(days=1)).replace(day=1)
    training = Training(session, current_user, first, today)
    mondays = [first + timedelta(weeks=n) for n in range(WEEKS)]
    return ProgressResponse(
        weeks=[
            WeekTraining(
                week_start=start,
                **totals(training, start, start + timedelta(days=6)).model_dump(),
            )
            for start in mondays
        ],
        month=MonthTraining(
            month_start=month, **totals(training, month, today).model_dump()
        ),
        previous_month=MonthTraining(
            month_start=month_before,
            **totals(training, month_before, month - timedelta(days=1)).model_dump(),
        ),
        exercises=exercise_progress(session, current_user, first, today),
    )
