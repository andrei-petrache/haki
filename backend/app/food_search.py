"""One search over the user's own foods and the catalog: GET /foods/search.

Own foods come first, then catalog foods, in one list; each result says
where it comes from ("own" or "catalog"). Both are matched by the
catalog's rules: every word of the query, in either name, case and
diacritics ignored ("branza" finds "Brânză").

Inside each origin, names that start with the query come first (see
name_tier): "egg" lists "Egg" and "Egg, whole" before "Eggplant", and
those before "Boiled egg". Within a tier each origin keeps its own order.
"""

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, SessionDep
from app.catalog import MAX_QUERY_WORDS, search_query
from app.catalog_search import normalize, query_words, search_text
from app.foods import newest_entries, to_last_logged
from app.models import CatalogFood, Food, User
from app.schemas import (
    CatalogFoodResult,
    CatalogLanguage,
    FoodSearchResult,
    OwnFoodResult,
)

router = APIRouter(prefix="/foods", tags=["foods"])

SearchQuery = Annotated[str, Query(min_length=1, max_length=100)]
# Each origin gets this many at most: many matching foods of the user's own
# never hide the catalog
SearchLimit = Annotated[int, Query(ge=1, le=50)]

# How well a name matches the query, best first: it is the query; it starts
# with the query's words ("Egg, whole"); it starts with its letters
# ("Eggplant"); it only contains the words somewhere ("Boiled egg")
EXACT, STARTS_WITH_WORDS, STARTS_WITH, OTHER = range(4)


def name_tier(query: str, *names: str | None) -> int:
    """The best tier of any of `names` for a normalized query, both
    compared the way search_text is (case and diacritics ignored)."""
    best = OTHER
    for name in names:
        text = normalize(name) if name else ""
        if text == query:
            return EXACT
        if text.startswith(f"{query} "):
            best = min(best, STARTS_WITH_WORDS)
        elif text.startswith(query):
            best = min(best, STARTS_WITH)
    return best


def catalog_name(item: CatalogFood, language: CatalogLanguage) -> str:
    """The name a catalog food is listed under: Romanian when asked for
    and known, else English."""
    return item.name_ro if language == "ro" and item.name_ro else item.name


def own_matches(
    session: Session, user: User, words: list[str], limit: int
) -> list[OwnFoodResult]:
    """The user's foods matching every word, by name_tier, then last used
    first, then by name.

    A copy of a catalog food also matches by the catalog's names, so an
    English word finds a food the user keeps under its Romanian name; its
    tier is the best of the three names. The user's foods are filtered and
    ranked here, not in SQL: they have no search_text column, and one
    user's list is small.
    """
    query = " ".join(words)
    rows = session.execute(
        select(Food, CatalogFood.name, CatalogFood.name_ro)
        .outerjoin(CatalogFood, Food.catalog_food_id == CatalogFood.id)
        .where(Food.user_id == user.id)
    )
    names: dict[int, tuple[str | None, str | None]] = {}
    matched = []
    for food, catalog_name, catalog_name_ro in rows:
        if all(
            word in search_text(food.name, catalog_name, catalog_name_ro)
            for word in words
        ):
            matched.append(food)
            names[food.id] = (catalog_name, catalog_name_ro)
    newest = newest_entries(session, user, [food.id for food in matched])

    def rank(food: Food) -> tuple[int, bool, int, str, int]:
        entry = newest.get(food.id)
        tier = name_tier(query, food.name, *names[food.id])
        # Then logged ones first, the newest use first; then by name
        return (
            tier,
            entry is None,
            -(entry.id if entry else 0),
            food.name.lower(),
            food.id,
        )

    return [
        OwnFoodResult(
            id=food.id,
            name=food.name,
            calories_per_100g=food.calories_per_100g,
            protein_per_100g=food.protein_per_100g,
            carbs_per_100g=food.carbs_per_100g,
            fat_per_100g=food.fat_per_100g,
            favourite=food.favourite,
            last_logged=to_last_logged(newest.get(food.id)),
            catalog_food_id=food.catalog_food_id,
            catalog_name=names[food.id][0],
            catalog_name_ro=names[food.id][1],
        )
        for food in sorted(matched, key=rank)[:limit]
    ]


def catalog_matches(
    session: Session,
    user: User,
    words: list[str],
    language: CatalogLanguage,
    limit: int,
) -> list[CatalogFoodResult]:
    """Catalog foods matching every word, by name_tier of the name in
    `language`, then in the catalog's order (search_query), leaving out the
    ones the user already copied: their own copy is listed instead."""
    query = " ".join(words)
    copied = select(Food.catalog_food_id).where(
        Food.user_id == user.id, Food.catalog_food_id.is_not(None)
    )
    matches = search_query(CatalogFood, query, language).where(
        CatalogFood.id.not_in(copied)
    )
    # A name that starts with the query can sit anywhere in the catalog's
    # order, past the limit, so all of those are read and ranked before the
    # limit applies. Each has a word that starts with the query, so only
    # such foods are read, not every food that contains its letters. The
    # tier needs normalize(), which SQL cannot run on both databases.
    starts_a_word = session.scalars(
        matches.where(CatalogFood.search_text.contains(f" {query}"))
    ).all()
    tiers = {
        item.id: name_tier(query, catalog_name(item, language))
        for item in starts_a_word
    }
    # sorted() is stable: within a tier, the catalog's order stays
    leading = sorted(
        (item for item in starts_a_word if tiers[item.id] != OTHER),
        key=lambda item: tiers[item.id],
    )[:limit]
    rest: list[CatalogFood] = []
    if len(leading) < limit:
        # Not cut above, so `leading` holds every food of a better tier
        if leading:
            matches = matches.where(CatalogFood.id.not_in([i.id for i in leading]))
        rest = list(session.scalars(matches.limit(limit - len(leading))))
    return [
        CatalogFoodResult(
            id=item.id,
            name=catalog_name(item, language),
            calories_per_100g=item.calories_per_100g,
            protein_per_100g=item.protein_per_100g,
            carbs_per_100g=item.carbs_per_100g,
            fat_per_100g=item.fat_per_100g,
            source_key=item.source.key,
        )
        for item in [*leading, *rest]
    ]


@router.get("/search", response_model=list[FoodSearchResult])
def search_foods(
    current_user: CurrentUser,
    session: SessionDep,
    q: SearchQuery,
    language: CatalogLanguage = "en",
    limit: SearchLimit = 20,
) -> list[OwnFoodResult | CatalogFoodResult]:
    """The user's matching foods, then the catalog's: at most `limit` of
    each. A query of only punctuation matches nothing."""
    words = query_words(q)[:MAX_QUERY_WORDS]
    if not words:
        return []
    return [
        *own_matches(session, current_user, words, limit),
        *catalog_matches(session, current_user, words, language, limit),
    ]
