"""Saved meals: a named group of foods with amounts, logged in one request.

Three rules decide what a saved meal does when something around it changes:

- Logging copies it into the diary. Changing or deleting the saved meal
  never changes a logged entry.
- Its foods are the user's own foods, by reference: editing a food changes
  what the saved meal shows and logs next. A food in a saved meal cannot be
  deleted (409 food_in_saved_meal), so a meal never shrinks silently. A
  catalog food goes in as the user's own copy, as in the diary.
- Quick entries are saved with it, as amounts: "save this breakfast" keeps
  everything the breakfast had.
"""

import uuid

from fastapi import APIRouter, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.auth import CurrentUser, SessionDep
from app.entries import (
    IdempotencyKey,
    add_to_meal,
    food_entries_for,
    nutrients_for,
    parse_key,
    quick_entries_for,
    to_responses,
)
from app.errors import ApiError, ErrorCode
from app.foods import commit_or_conflict, credit_for, is_estimated, stored_portion
from app.locks import lock_account
from app.models import (
    Food,
    MealEntry,
    QuickEntry,
    SavedMeal,
    SavedMealFood,
    SavedMealLog,
    SavedMealQuickItem,
    User,
)
from app.schemas import (
    IdPath,
    MealEntryResponse,
    Nutrients,
    SavedMealFromMealIn,
    SavedMealIn,
    SavedMealItemResponse,
    SavedMealLogIn,
    SavedMealResponse,
)

router = APIRouter(prefix="/saved-meals", tags=["saved meals"])

# Far above what anyone picks from; it bounds GET /saved-meals, which
# returns every saved meal whole
MAX_SAVED_MEALS = 50

# A saved meal's items, their foods and those foods' catalog names, in a
# fixed number of queries
WITH_ITEMS = (
    selectinload(SavedMeal.foods)
    .joinedload(SavedMealFood.food)
    .joinedload(Food.catalog_food),
    selectinload(SavedMeal.quick_items),
)


def get_own_saved_meal(session: Session, user: User, meal_id: int) -> SavedMeal:
    """Load one of the user's saved meals with its items, or reject with 404
    (another user's too, see get_own_food).

    To change or log it, call lock_account first: two edits at once would
    each delete the old items and add their own.
    """
    query = (
        select(SavedMeal)
        .options(*WITH_ITEMS)
        .where(SavedMeal.id == meal_id, SavedMeal.user_id == user.id)
    )
    meal = session.scalar(query)
    if meal is None:
        raise ApiError(ErrorCode.SAVED_MEAL_NOT_FOUND)
    return meal


def food_rows(session: Session, user: User, data: SavedMealIn) -> list[SavedMealFood]:
    """The foods sent, as rows. All are loaded in one query; any that is
    missing or another user's makes the whole request a 404."""
    ids = {item.food_id for item in data.foods}
    query = (
        select(Food)
        .options(joinedload(Food.catalog_food))
        .where(Food.id.in_(ids), Food.user_id == user.id)
    )
    own = {food.id: food for food in session.scalars(query)}
    if len(own) != len(ids):
        raise ApiError(ErrorCode.FOOD_NOT_FOUND)
    return [
        SavedMealFood(
            food=own[item.food_id],
            grams=item.grams,
            portion=item.portion and item.portion.model_dump(),
        )
        for item in data.foods
    ]


def quick_rows(data: SavedMealIn) -> list[SavedMealQuickItem]:
    return [SavedMealQuickItem(**item.model_dump()) for item in data.quick_items]


def check_count(session: Session, user: User) -> None:
    """409 at MAX_SAVED_MEALS. Count under lock_account, as in check_room."""
    query = select(func.count()).where(SavedMeal.user_id == user.id)
    if (session.scalar(query) or 0) >= MAX_SAVED_MEALS:
        raise ApiError(
            ErrorCode.TOO_MANY_SAVED_MEALS,
            detail=f"At most {MAX_SAVED_MEALS} saved meals",
        )


def commit_saved_meal(session: Session) -> None:
    """Commit a new or changed saved meal: 409 if its name is taken (the
    unique index, checked at the flush), 404 if one of its foods was deleted
    meanwhile (the foreign key, checked at the commit)."""
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise ApiError(ErrorCode.SAVED_MEAL_NAME_TAKEN) from None
    commit_or_conflict(session, ErrorCode.FOOD_NOT_FOUND)


def food_item_response(item: SavedMealFood) -> SavedMealItemResponse:
    catalog = item.food.catalog_food
    return SavedMealItemResponse(
        food_id=item.food_id,
        food_name=item.food.name,
        grams=item.grams,
        portion=stored_portion(item),
        catalog_name=catalog.name if catalog else None,
        catalog_name_ro=catalog.name_ro if catalog else None,
        estimated=is_estimated(item.food, catalog),
        source=credit_for(item.food),
        **nutrients_for(item.food, item.grams).model_dump(),
    )


def quick_item_response(item: SavedMealQuickItem) -> SavedMealItemResponse:
    return SavedMealItemResponse(
        food_id=None,
        food_name=item.name,
        grams=None,
        quick=True,
        calories=item.calories,
        protein=item.protein,
        carbs=item.carbs,
        fat=item.fat,
    )


def to_response(meal: SavedMeal) -> SavedMealResponse:
    items = [food_item_response(item) for item in meal.foods] + [
        quick_item_response(item) for item in meal.quick_items
    ]
    return SavedMealResponse(
        id=meal.id, name=meal.name, items=items, totals=sum(items, Nutrients())
    )


@router.get("", response_model=list[SavedMealResponse])
def list_saved_meals(
    current_user: CurrentUser, session: SessionDep
) -> list[SavedMealResponse]:
    """Return the current user's saved meals by name, each with its items."""
    query = (
        select(SavedMeal)
        .options(*WITH_ITEMS)
        .where(SavedMeal.user_id == current_user.id)
        .order_by(func.lower(SavedMeal.name), SavedMeal.id)
    )
    return [to_response(meal) for meal in session.scalars(query)]


@router.get("/{meal_id}", response_model=SavedMealResponse)
def read_saved_meal(
    meal_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> SavedMealResponse:
    """Return one of the current user's saved meals."""
    return to_response(get_own_saved_meal(session, current_user, meal_id))


@router.post("", status_code=status.HTTP_201_CREATED, response_model=SavedMealResponse)
def create_saved_meal(
    data: SavedMealIn, current_user: CurrentUser, session: SessionDep
) -> SavedMealResponse:
    """Save a meal from a list of the user's foods and quick items. Sent
    twice, the second is a 409: the name is unique per user."""
    lock_account(session, current_user)
    check_count(session, current_user)
    meal = SavedMeal(
        user_id=current_user.id,
        name=data.name,
        foods=food_rows(session, current_user, data),
        quick_items=quick_rows(data),
    )
    session.add(meal)
    commit_saved_meal(session)
    return to_response(meal)


@router.post(
    "/from-meal", status_code=status.HTTP_201_CREATED, response_model=SavedMealResponse
)
def save_logged_meal(
    data: SavedMealFromMealIn, current_user: CurrentUser, session: SessionDep
) -> SavedMealResponse:
    """Save what one of the user's logged meals holds, quick entries
    included; 409 meal_empty if it holds nothing."""
    lock_account(session, current_user)
    check_count(session, current_user)
    logged = (session, current_user, data.from_day, data.from_meal)
    meal = SavedMeal(
        user_id=current_user.id,
        name=data.name,
        foods=[
            SavedMealFood(food=entry.food, grams=entry.grams, portion=entry.portion)
            for entry in food_entries_for(*logged)
        ],
        quick_items=[
            SavedMealQuickItem(
                name=entry.name,
                calories=entry.calories,
                protein=entry.protein,
                carbs=entry.carbs,
                fat=entry.fat,
            )
            for entry in quick_entries_for(*logged)
        ],
    )
    if not meal.foods and not meal.quick_items:
        raise ApiError(ErrorCode.MEAL_EMPTY)
    session.add(meal)
    commit_saved_meal(session)
    return to_response(meal)


@router.put("/{meal_id}", response_model=SavedMealResponse)
def replace_saved_meal(
    meal_id: IdPath, data: SavedMealIn, current_user: CurrentUser, session: SessionDep
) -> SavedMealResponse:
    """Replace the name and every item of one of the user's saved meals.
    What was logged from it stays as it is."""
    lock_account(session, current_user)
    meal = get_own_saved_meal(session, current_user, meal_id)
    foods = food_rows(session, current_user, data)
    meal.name = data.name
    meal.foods = foods
    meal.quick_items = quick_rows(data)
    commit_saved_meal(session)
    return to_response(meal)


@router.delete("/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_meal(
    meal_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> Response:
    """Delete one of the user's saved meals. What was logged from it stays."""
    lock_account(session, current_user)
    session.delete(get_own_saved_meal(session, current_user, meal_id))
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def find_replayed(
    session: Session,
    user: User,
    key: uuid.UUID | None,
    meal_id: int,
    data: SavedMealLogIn,
) -> list[MealEntryResponse] | None:
    """The entries that this request made the first time, as they are now
    and without those deleted since; None if it is new; 409 if the key was
    used for another request (a client bug)."""
    if key is None:
        return None
    log = session.scalar(
        select(SavedMealLog).where(
            SavedMealLog.user_id == user.id, SavedMealLog.client_key == key
        )
    )
    if log is None:
        return None
    asked = (meal_id, data.eaten_on, data.meal_type)
    if (log.saved_meal_id, log.eaten_on, log.meal_type) != asked:
        raise ApiError(ErrorCode.IDEMPOTENCY_KEY_REUSED)
    foods = session.scalars(
        select(MealEntry)
        .options(joinedload(MealEntry.food).joinedload(Food.catalog_food))
        .where(MealEntry.user_id == user.id, MealEntry.id.in_(log.entry_ids))
        .order_by(MealEntry.id)
    )
    quick = session.scalars(
        select(QuickEntry)
        .where(QuickEntry.user_id == user.id, QuickEntry.id.in_(log.quick_entry_ids))
        .order_by(QuickEntry.id)
    )
    return to_responses(list(foods), list(quick))


@router.post(
    "/{meal_id}/log",
    status_code=status.HTTP_201_CREATED,
    response_model=list[MealEntryResponse],
)
def log_saved_meal(
    meal_id: IdPath,
    data: SavedMealLogIn,
    response: Response,
    current_user: CurrentUser,
    session: SessionDep,
    idempotency_key: IdempotencyKey = None,
) -> list[MealEntryResponse]:
    """Log everything in a saved meal into one meal of one day, all of it or
    nothing: 201 and the new entries, as copying a meal returns them.

    With an Idempotency-Key already used for the same request: 200 and the
    entries it made; for another request: 409 idempotency_key_reused.
    """
    key = parse_key(idempotency_key)
    # The same request sent twice at once: the second waits here, then finds
    # what the first one made
    lock_account(session, current_user)
    # Before the saved meal, which may have been deleted since
    replayed = find_replayed(session, current_user, key, meal_id, data)
    if replayed is not None:
        response.status_code = status.HTTP_200_OK
        return replayed
    meal = get_own_saved_meal(session, current_user, meal_id)
    foods, quick = add_to_meal(
        session,
        current_user,
        data.eaten_on,
        data.meal_type,
        meal.foods,
        meal.quick_items,
    )
    if key is None:
        session.commit()
        return to_responses(foods, quick)
    session.flush()  # gives the entries their ids
    session.add(
        SavedMealLog(
            user_id=current_user.id,
            client_key=key,
            saved_meal_id=meal_id,
            eaten_on=data.eaten_on,
            meal_type=data.meal_type,
            entry_ids=[entry.id for entry in foods],
            quick_entry_ids=[entry.id for entry in quick],
        )
    )
    # The lock leaves nothing to conflict; the unique index is the last word
    commit_or_conflict(session, ErrorCode.IDEMPOTENCY_KEY_REUSED)
    return to_responses(foods, quick)
