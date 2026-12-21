"""The shared catalog of foods and exercises: read-only, for every user.

Only the import (app/catalog_import.py) writes these tables. A user who
picks an item gets a copy in their own list: POST /foods/from-catalog and
POST /exercises/from-catalog.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Query
from sqlalchemy import (
    ColumnElement,
    Select,
    String,
    case,
    cast,
    func,
    select,
    type_coerce,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session, joinedload

from app.auth import CurrentUser, SessionDep
from app.catalog_search import NAME_SEPARATOR, query_words
from app.errors import ApiError, ErrorCode
from app.models import CatalogExercise, CatalogFood, CatalogSource
from app.schemas import (
    CatalogExerciseResponse,
    CatalogFoodResponse,
    CatalogLanguage,
    CatalogSourceResponse,
    IdPath,
)
from app.workouts import LimitQuery, OffsetQuery

router = APIRouter(prefix="/catalog", tags=["catalog"])

# Words beyond these are ignored: each one adds a LIKE to the query
MAX_QUERY_WORDS = 8
SearchQuery = Annotated[str, Query(max_length=100)]
# The source's muscle names: lower-case words, e.g. "chest", "lower back"
MuscleQuery = Annotated[str | None, Query(pattern=r"^[a-z]+( [a-z]+)*$", max_length=30)]
LanguageQuery = Annotated[CatalogLanguage, Query()]


def search_query[M: (CatalogFood, CatalogExercise)](
    model: type[M], q: str, language: CatalogLanguage
) -> Select[tuple[M]]:
    """Items whose names contain every word of `q`, best matches first.

    Words are matched without case or diacritics, anywhere in either name.
    Items where the first word starts a word come first; then by name in
    `language` (English where there is no Romanian name), then by id, so
    pages never overlap.
    """
    words = query_words(q)[:MAX_QUERY_WORDS]
    return (
        select(model)
        .options(joinedload(model.source))
        .where(*search_conditions(model, words))
        .order_by(*search_order(model, words, language))
    )


def search_conditions[M: (CatalogFood, CatalogExercise)](
    model: type[M], words: list[str]
) -> list[ColumnElement[bool]]:
    """search_query's filter: every word somewhere in the names."""
    # Normalized words hold only letters and digits: no LIKE wildcards
    return [model.search_text.contains(word) for word in words]


def search_order[M: (CatalogFood, CatalogExercise)](
    model: type[M], words: list[str], language: CatalogLanguage
) -> list[ColumnElement[Any]]:
    """search_query's order (see there)."""
    name = model.name
    if language == "ro":
        name = func.coalesce(model.name_ro, model.name)
    order: list[ColumnElement[Any]] = [func.lower(name), model.id]
    if words:
        starts_a_word = model.search_text.contains(f" {words[0]}")
        order.insert(0, case((starts_a_word, 0), else_=1))
    return order


def exercise_name_tier(words: list[str]) -> ColumnElement[int]:
    """How well an exercise's names match the query, best first: one of them
    is the query; one starts with its words; one starts with its letters;
    the words are only somewhere in them.

    Its names are the English and the Romanian one and its synonyms, set
    apart in search_text (see separated_search_text). A general word is a
    synonym of the exercise it should find first: "squat" finds "Barbell
    Squat" before the twenty others that hold the word.
    """
    start = f"{NAME_SEPARATOR} {' '.join(words)}"
    text = CatalogExercise.search_text
    return case(
        (text.contains(f"{start} {NAME_SEPARATOR}"), 0),
        (text.contains(f"{start} "), 1),
        (text.contains(start), 2),
        else_=3,
    )


def get_catalog_item[M: (CatalogFood, CatalogExercise)](
    session: Session, model: type[M], item_id: int, code: ErrorCode
) -> M:
    """One catalog item, with its source, or the 404 `code`."""
    query = select(model).options(joinedload(model.source)).where(model.id == item_id)
    item = session.scalar(query)
    if item is None:
        raise ApiError(code)
    return item


def works_muscle(session: Session, muscle: str) -> ColumnElement[bool]:
    """Exercises whose primary muscles include `muscle`.

    PostgreSQL: JSONB @>, served by ix_catalog_exercises_primary_muscles.
    SQLite (tests) has no @>: the JSON text holds the name in quotes, and
    the pattern on MuscleQuery keeps LIKE wildcards and quotes out of it.
    """
    if session.get_bind().dialect.name == "postgresql":
        return type_coerce(CatalogExercise.primary_muscles, JSONB).contains([muscle])
    return cast(CatalogExercise.primary_muscles, String).like(f'%"{muscle}"%')


@router.get("/sources", response_model=list[CatalogSourceResponse])
def list_sources(current_user: CurrentUser, session: SessionDep) -> list[CatalogSource]:
    """Every source of the catalog, with its licence and credit line."""
    return list(session.scalars(select(CatalogSource).order_by(CatalogSource.key)))


@router.get("/foods", response_model=list[CatalogFoodResponse])
def search_foods(
    current_user: CurrentUser,
    session: SessionDep,
    q: SearchQuery = "",
    language: LanguageQuery = "en",
    limit: LimitQuery = 20,
    offset: OffsetQuery = 0,
) -> list[CatalogFood]:
    """Search the catalog's foods by name; an empty query lists them all."""
    query = search_query(CatalogFood, q, language).limit(limit).offset(offset)
    return list(session.scalars(query))


@router.get("/foods/{food_id}", response_model=CatalogFoodResponse)
def read_food(
    food_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> CatalogFood:
    """One catalog food."""
    return get_catalog_item(
        session, CatalogFood, food_id, ErrorCode.CATALOG_FOOD_NOT_FOUND
    )


@router.get("/exercises", response_model=list[CatalogExerciseResponse])
def search_exercises(
    current_user: CurrentUser,
    session: SessionDep,
    q: SearchQuery = "",
    language: LanguageQuery = "en",
    muscle: MuscleQuery = None,
    limit: LimitQuery = 20,
    offset: OffsetQuery = 0,
) -> list[CatalogExercise]:
    """Search the catalog's exercises by name or synonym, and by primary
    muscle if given: the best matching names first (exercise_name_tier).

    An empty query lists them all.
    """
    query = search_query(CatalogExercise, q, language)
    if words := query_words(q)[:MAX_QUERY_WORDS]:
        order = search_order(CatalogExercise, words, language)
        query = query.order_by(None).order_by(exercise_name_tier(words), *order)
    if muscle is not None:
        query = query.where(works_muscle(session, muscle))
    return list(session.scalars(query.limit(limit).offset(offset)))


@router.get("/exercises/{exercise_id}", response_model=CatalogExerciseResponse)
def read_exercise(
    exercise_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> CatalogExercise:
    """One catalog exercise."""
    return get_catalog_item(
        session, CatalogExercise, exercise_id, ErrorCode.CATALOG_EXERCISE_NOT_FOUND
    )
