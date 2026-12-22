"""The portions users name on their own foods: "1 slice" = 32 g.

They come back in `portions` of every food answer, before the catalog's.
Changing or deleting one never changes an entry: an entry stores its grams
and a copy of the portion's name.
"""

from fastapi import APIRouter, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm.exc import StaleDataError

from app.auth import CurrentUser, SessionDep
from app.errors import ApiError, ErrorCode
from app.foods import commit_or_conflict, get_own_food
from app.models import Food, FoodPortion
from app.schemas import IdPath, PortionIn, PortionResponse

# More than anyone names on one food; keeps every food answer small
MAX_PORTIONS_PER_FOOD = 20
TOO_MANY = f"A food can have at most {MAX_PORTIONS_PER_FOOD} portions of your own"

router = APIRouter(prefix="/foods/{food_id}/portions", tags=["foods"])


def get_own_portion(
    session: SessionDep, user: CurrentUser, food_id: int, portion_id: int
) -> FoodPortion:
    """Load a portion of one of the user's foods, or reject with 404: the
    food's for another user's food (see get_own_food), the portion's for one
    that is not this food's."""
    food = get_own_food(session, user, food_id)
    portion = session.get(FoodPortion, portion_id)
    if portion is None or portion.food_id != food.id:
        raise ApiError(ErrorCode.PORTION_NOT_FOUND)
    return portion


@router.post("", status_code=status.HTTP_201_CREATED, response_model=PortionResponse)
def add_portion(
    food_id: IdPath, data: PortionIn, current_user: CurrentUser, session: SessionDep
) -> FoodPortion:
    """Name a portion of one of the current user's foods. 409 for a name the
    user already gave on this food, or past MAX_PORTIONS_PER_FOOD. A name the
    catalog uses is fine: their slice may weigh something else."""
    # Locks the food, so two requests at once cannot both take the last place,
    # and the food cannot be deleted meanwhile. Entries can still be logged.
    food = session.scalar(
        select(Food)
        .where(Food.id == food_id, Food.user_id == current_user.id)
        .with_for_update(key_share=True)
    )
    if food is None:
        raise ApiError(ErrorCode.FOOD_NOT_FOUND)
    count = session.scalar(
        select(func.count())
        .select_from(FoodPortion)
        .where(FoodPortion.food_id == food.id)
    )
    if (count or 0) >= MAX_PORTIONS_PER_FOOD:
        raise ApiError(ErrorCode.TOO_MANY_PORTIONS, detail=TOO_MANY)
    portion = FoodPortion(food_id=food.id, **data.model_dump())
    session.add(portion)
    commit_or_conflict(session, ErrorCode.PORTION_NAME_TAKEN)
    return portion


@router.put("/{portion_id}", response_model=PortionResponse)
def update_portion(
    food_id: IdPath,
    portion_id: IdPath,
    data: PortionIn,
    current_user: CurrentUser,
    session: SessionDep,
) -> FoodPortion:
    """Rename or reweigh a portion. Entries logged with it stay as they are."""
    portion = get_own_portion(session, current_user, food_id, portion_id)
    portion.name = data.name
    portion.grams = data.grams
    try:
        commit_or_conflict(session, ErrorCode.PORTION_NAME_TAKEN)
    except StaleDataError:
        # Deleted by another request since it was loaded
        session.rollback()
        raise ApiError(ErrorCode.PORTION_NOT_FOUND) from None
    return portion


@router.delete("/{portion_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_portion(
    food_id: IdPath,
    portion_id: IdPath,
    current_user: CurrentUser,
    session: SessionDep,
) -> Response:
    """Delete a portion. Entries logged with it stay as they are."""
    session.delete(get_own_portion(session, current_user, food_id, portion_id))
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
