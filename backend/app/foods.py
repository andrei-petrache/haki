from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Query, Response, status
from fastapi.exceptions import RequestValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.barcode import credit, find_product, normalize, off_code
from app.body import server_today
from app.config import settings
from app.errors import ApiError, ErrorCode
from app.locks import lock_account
from app.models import CatalogFood, Food, FoodPortion, MealEntry, SavedMealFood, User
from app.schemas import (
    CatalogFoodCopyIn,
    EntryPortion,
    FoodIn,
    FoodResponse,
    IdPath,
    LastLogged,
    PortionResponse,
    RecentFoodResponse,
    SourceCredit,
    known_group,
)

router = APIRouter(prefix="/foods", tags=["foods"])

# How far back a food's usual meal looks: habits change
USUAL_MEAL_DAYS = 60


def get_own_food(session: Session, user: User, food_id: int) -> Food:
    """Load one of the user's foods, or reject with 404.

    Another user's food also gets 404 (not 403), so clients cannot
    probe which ids exist.
    """
    food = session.get(Food, food_id)
    if food is None or food.user_id != user.id:
        raise ApiError(ErrorCode.FOOD_NOT_FOUND)
    return food


def newest_entries(
    session: Session, user: User, food_ids: list[int]
) -> dict[int, MealEntry]:
    """The user's newest entry of each food, by entry id, in one query."""
    if not food_ids:
        return {}
    newest = (
        select(func.max(MealEntry.id))
        .where(MealEntry.user_id == user.id, MealEntry.food_id.in_(food_ids))
        .group_by(MealEntry.food_id)
    )
    entries = session.scalars(select(MealEntry).where(MealEntry.id.in_(newest)))
    return {entry.food_id: entry for entry in entries}


def stored_portion(entry: MealEntry | SavedMealFood) -> EntryPortion | None:
    """How the grams were counted, or None when typed as grams."""
    return EntryPortion.model_validate(entry.portion) if entry.portion else None


def to_last_logged(entry: MealEntry | None) -> LastLogged | None:
    """How an entry logged its food, or None without an entry."""
    if entry is None:
        return None
    return LastLogged(
        grams=entry.grams,
        portion=stored_portion(entry),
        meal_type=entry.meal_type,
        eaten_on=entry.eaten_on,
    )


def last_logged(
    session: Session, user: User, food_ids: list[int]
) -> dict[int, LastLogged | None]:
    """How the user last logged each food that they ever logged."""
    return {
        food_id: to_last_logged(entry)
        for food_id, entry in newest_entries(session, user, food_ids).items()
    }


def usual_meals(session: Session, user: User, food_ids: list[int]) -> dict[int, str]:
    """The meal each food was logged at most often in the last USUAL_MEAL_DAYS
    days, in one query; a tie goes to the meal logged last. Foods not logged
    in those days are absent.

    The days are the server's: one more or less at the far end of the window
    changes nothing that matters, so the client sends no date.
    """
    if not food_ids:
        return {}
    today = server_today()
    since = today - timedelta(days=USUAL_MEAL_DAYS)
    times, newest = func.count(), func.max(MealEntry.id)
    query = (
        select(MealEntry.food_id, MealEntry.meal_type)
        .where(
            MealEntry.user_id == user.id,
            MealEntry.eaten_on > since,
            # Meals planned ahead are not habits; a day more, for time zones
            MealEntry.eaten_on <= today + timedelta(days=1),
            MealEntry.food_id.in_(food_ids),
        )
        .group_by(MealEntry.food_id, MealEntry.meal_type)
        .order_by(times, newest)
    )
    # The most frequent comes last, and overwrites the others
    return {food_id: meal for food_id, meal in session.execute(query)}


def catalog_items(session: Session, foods: list[Food]) -> dict[int, CatalogFood]:
    """The catalog food, with its source, of each food copied from it, by the
    catalog's id, in one query."""
    ids = {food.catalog_food_id for food in foods if food.catalog_food_id}
    if not ids:
        return {}
    items = session.scalars(select(CatalogFood).where(CatalogFood.id.in_(ids)))
    return {item.id: item for item in items}


NUTRIENT_FIELDS = (
    "calories_per_100g",
    "protein_per_100g",
    "carbs_per_100g",
    "fat_per_100g",
)


def is_estimated(food: Food, item: CatalogFood | None) -> bool:
    """Whether a food's values are Haki's own estimates; `item` is the
    catalog food it was copied from, if any.

    An edited copy keeps its catalog_food_id, so the link alone does not say
    whose numbers it holds: they are still the estimate only while all four
    equal the catalog's. Any other number is the user's own. A new name
    changes nothing.
    """
    return (
        item is not None
        and item.source.estimated
        and all(getattr(food, f) == getattr(item, f) for f in NUTRIENT_FIELDS)
    )


def credit_for(food: Food) -> SourceCredit | None:
    """The credit to show with a food made from an Open Food Facts product.

    Unlike is_estimated, it does not compare values: the credit outlives every
    edit, until the user says it is not that product. off_products is a cache
    that a later lookup refreshes or empties, so a difference would not say
    who changed the number; and with one value corrected, the others and the
    name still come from there. A credit too many costs nothing, a missing
    one breaks the ODbL.
    """
    return credit(food.off_gtin) if food.off_gtin else None


def gtin_to_keep(
    session: Session, user: User, data: FoodIn, current: str | None = None
) -> str | None:
    """The off_gtin of a food saved with `data`, which has `current` now.

    Left out, `barcode` changes nothing; null removes it. A new one goes
    through the same lookup as GET /barcode, under the same limits: a client
    cannot credit Open Food Facts for a product it does not have, and the
    cache alone would tell what others scanned. An invalid or unknown code is
    refused, but a lookup that fails (Open Food Facts down, a limit reached)
    must not cost the user their food: it is saved as if `barcode` was left
    out, and the response shows which one it has. With lookups off, the field
    does not exist, except to send back the food's own.

    Call it before changing anything: the lookup may end the transaction.
    """
    if "barcode" not in data.model_fields_set:
        return current
    if data.barcode is None:
        return None
    gtin = normalize(data.barcode)
    if gtin == current:  # no new claim; the product may have left the cache
        return current
    if not settings.barcode_enabled:
        # What pydantic answers for a field a model forbids
        problem = {
            "type": "extra_forbidden",
            "loc": ("body", "barcode"),
            "msg": "Extra inputs are not permitted",
            "input": data.barcode,
        }
        raise RequestValidationError([problem])
    try:
        find_product(session, user.id, gtin)
    except ApiError as error:
        if error.code in (
            ErrorCode.BARCODE_UNAVAILABLE,
            ErrorCode.BARCODE_RATE_LIMITED,
        ):
            return current
        raise
    return gtin


def own_portions(
    session: Session, foods: list[Food]
) -> dict[int, list[PortionResponse]]:
    """The portions users named on these foods, oldest first, by food. One
    query for the whole list."""
    portions: dict[int, list[PortionResponse]] = {food.id: [] for food in foods}
    if not foods:
        return portions
    query = (
        select(FoodPortion)
        .where(FoodPortion.food_id.in_(portions))
        .order_by(FoodPortion.id)
    )
    for portion in session.scalars(query):
        portions[portion.food_id].append(PortionResponse.model_validate(portion))
    return portions


def group_of(item: CatalogFood | None) -> str | None:
    """The group of the catalog food a food was copied from, if any."""
    return known_group(item.food_group) if item else None


def catalog_portions(item: CatalogFood | None) -> list[PortionResponse]:
    """The portions of the catalog food a food was copied from, if any. Read
    from the catalog, not copied, so a copy made before the catalog had them
    has them too."""
    return [PortionResponse.model_validate(p) for p in item.portions] if item else []


def language_for(asked: str | None, user: User) -> str:
    """The language to name a copy in: the one asked for, else the account's,
    else English."""
    return asked or user.language or "en"


def food_responses(
    session: Session, user: User, foods: list[Food]
) -> list[FoodResponse]:
    """The foods as responses, each with how it was last logged and, for the
    ones copied from the catalog, its names and portions there and whether
    its values are estimates. The user's own portions come first: they were
    named because the catalog's did not fit."""
    last = last_logged(session, user, [food.id for food in foods])
    items = catalog_items(session, foods)
    own = own_portions(session, foods)
    responses = []
    for food in foods:
        item = items.get(food.catalog_food_id or 0)
        responses.append(
            FoodResponse.model_validate(food).model_copy(
                update={
                    "last_logged": last.get(food.id),
                    "catalog_name": item.name if item else None,
                    "catalog_name_ro": item.name_ro if item else None,
                    "food_group": group_of(item),
                    "estimated": is_estimated(food, item),
                    "barcode": off_code(food.off_gtin) if food.off_gtin else None,
                    "source": credit_for(food),
                    "portions": [*own[food.id], *catalog_portions(item)],
                }
            )
        )
    return responses


def food_response(session: Session, user: User, food: Food) -> FoodResponse:
    return food_responses(session, user, [food])[0]


def commit_or_conflict(session: Session, code: ErrorCode) -> None:
    """Commit, turning a database constraint violation into the 409 `code`."""
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise ApiError(code) from None


@router.get("", response_model=list[FoodResponse])
def list_foods(
    current_user: CurrentUser,
    session: SessionDep,
    favourite: Annotated[bool | None, Query()] = None,
) -> list[FoodResponse]:
    """Return the current user's foods, sorted by name; with favourite=true
    only their favourites, with favourite=false only the others."""
    query = select(Food).where(Food.user_id == current_user.id).order_by(Food.name)
    if favourite is True:
        query = query.where(Food.favourited_at.is_not(None))
    elif favourite is False:
        query = query.where(Food.favourited_at.is_(None))
    return food_responses(session, current_user, list(session.scalars(query)))


@router.get("/recent", response_model=list[RecentFoodResponse])
def list_recent_foods(
    current_user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> list[RecentFoodResponse]:
    """Return the current user's foods by when they were last logged, newest
    first, each once. Foods never logged are left out.

    "Last logged" is the newest entry's id, not its day: a meal logged today
    for yesterday counts as used today, and ids never tie, unlike times.

    Each says the meal it is usually logged at, for the client to put the
    morning's foods first in the morning; the order here stays by last use.
    """
    last_use = (
        select(MealEntry.food_id, func.max(MealEntry.id).label("last_entry_id"))
        .where(MealEntry.user_id == current_user.id)
        .group_by(MealEntry.food_id)
        .subquery()
    )
    query = (
        select(Food)
        .join(last_use, last_use.c.food_id == Food.id)
        # Entries can only point at their owner's foods; checked again anyway
        .where(Food.user_id == current_user.id)
        .order_by(last_use.c.last_entry_id.desc())
        .limit(limit)
    )
    foods = food_responses(session, current_user, list(session.scalars(query)))
    usual = usual_meals(session, current_user, [food.id for food in foods])
    responses = []
    for food in foods:
        # Not logged lately: the meal of its last time is the best guess
        last = food.last_logged.meal_type if food.last_logged else None
        responses.append(
            RecentFoodResponse(**food.model_dump(), usual_meal=usual.get(food.id, last))
        )
    return responses


@router.post("", status_code=status.HTTP_201_CREATED, response_model=FoodResponse)
def create_food(
    data: FoodIn, current_user: CurrentUser, session: SessionDep
) -> FoodResponse:
    """Add a food to the current user's list.

    With `barcode`, it is made from that Open Food Facts product and keeps the
    credit: 422 for an invalid code, 404 for one Open Food Facts lacks. If it
    cannot be asked now, the food is saved without (gtin_to_keep).
    """
    off_gtin = gtin_to_keep(session, current_user, data)
    food = Food(
        user_id=current_user.id,
        off_gtin=off_gtin,
        **data.model_dump(exclude={"barcode"}),
    )
    session.add(food)
    commit_or_conflict(session, ErrorCode.FOOD_NAME_TAKEN)
    session.refresh(food)
    return food_response(session, current_user, food)


def find_own_copy(session: Session, user: User, catalog_food_id: int) -> Food | None:
    """The user's copy of a catalog food, if they have one; never another's."""
    query = select(Food).where(
        Food.user_id == user.id, Food.catalog_food_id == catalog_food_id
    )
    return session.scalar(query)


@router.post(
    "/from-catalog", status_code=status.HTTP_201_CREATED, response_model=FoodResponse
)
def copy_catalog_food(
    data: CatalogFoodCopyIn,
    response: Response,
    current_user: CurrentUser,
    session: SessionDep,
) -> FoodResponse:
    """Add a catalog food to the current user's list, as their own copy.

    201 with the new copy; 200 with the existing one if the user already
    has it (asking twice is harmless); 404 for an unknown catalog food;
    409 if one of the user's own foods already has the name.
    """
    item = session.get(CatalogFood, data.catalog_food_id)
    if item is None:
        raise ApiError(ErrorCode.CATALOG_FOOD_NOT_FOUND)
    existing = find_own_copy(session, current_user, item.id)
    if existing is not None:
        response.status_code = status.HTTP_200_OK
        return food_response(session, current_user, existing)
    food = Food(
        user_id=current_user.id,
        name=item.name_ro
        if language_for(data.language, current_user) == "ro" and item.name_ro
        else item.name,
        calories_per_100g=item.calories_per_100g,
        protein_per_100g=item.protein_per_100g,
        carbs_per_100g=item.carbs_per_100g,
        fat_per_100g=item.fat_per_100g,
        catalog_food_id=item.id,
    )
    session.add(food)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        # A second request for the same copy can win the race: return its copy
        existing = find_own_copy(session, current_user, item.id)
        if existing is not None:
            response.status_code = status.HTTP_200_OK
            return food_response(session, current_user, existing)
        raise ApiError(ErrorCode.FOOD_NAME_TAKEN) from None
    session.refresh(food)
    return food_response(session, current_user, food)


@router.put("/{food_id}", response_model=FoodResponse)
def update_food(
    food_id: IdPath, data: FoodIn, current_user: CurrentUser, session: SessionDep
) -> FoodResponse:
    """Replace all fields of one of the current user's foods. A `barcode`
    left out stays as it is, null removes it (gtin_to_keep)."""
    food = get_own_food(session, current_user, food_id)
    off_gtin = gtin_to_keep(session, current_user, data, food.off_gtin)
    # Only now: a barcode lookup may take seconds, and nobody waits for it
    lock_account(session, current_user)
    # Again, from the database: it may have been deleted since
    session.expire(food)
    food = get_own_food(session, current_user, food_id)
    food.off_gtin = off_gtin
    for field, value in data.model_dump(exclude={"barcode"}).items():
        setattr(food, field, value)
    # No refresh after it: the row may be deleted as soon as it is committed
    commit_or_conflict(session, ErrorCode.FOOD_NAME_TAKEN)
    return food_response(session, current_user, food)


@router.delete("/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_food(
    food_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> Response:
    """Delete one of the current user's foods, unless meal entries or saved
    meals use it: a saved meal never loses a food on its own."""
    # An entry being logged with it either commits first (409 here), or finds
    # it gone (404 there)
    lock_account(session, current_user)
    food = get_own_food(session, current_user, food_id)
    session.delete(food)
    # meal_entries.food_id is ON DELETE RESTRICT, saved_meal_foods.food_id is
    # checked at commit: either way the database refuses. Only a food that no
    # entry uses can be deleted by changing the saved meals, so say which.
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        logged = newest_entries(session, current_user, [food_id])
        raise ApiError(
            ErrorCode.FOOD_IN_USE if logged else ErrorCode.FOOD_IN_SAVED_MEAL
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{food_id}/favourite", response_model=FoodResponse)
def mark_favourite(
    food_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> FoodResponse:
    """Mark one of the current user's foods as a favourite. Idempotent: a
    favourite stays one, with the time it was first marked."""
    lock_account(session, current_user)
    food = get_own_food(session, current_user, food_id)
    if food.favourited_at is None:
        food.favourited_at = datetime.now(UTC)
        session.commit()
    return food_response(session, current_user, food)


@router.delete("/{food_id}/favourite", status_code=status.HTTP_204_NO_CONTENT)
def unmark_favourite(
    food_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> Response:
    """Stop one of the current user's foods being a favourite. Idempotent."""
    lock_account(session, current_user)
    food = get_own_food(session, current_user, food_id)
    if food.favourited_at is not None:
        food.favourited_at = None
        session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
