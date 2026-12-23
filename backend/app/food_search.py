"""One search over the user's own foods and the catalog: GET /foods/search.

Own foods come first, then catalog foods, in one list; each result says
where it comes from ("own" or "catalog"). Both are matched by the
catalog's rules: every word of the query, in either name, case and
diacritics ignored ("branza" finds "Brânză").

Inside each origin, names that start with the query come first (see
name_tier): "egg" lists "Egg" and "Egg, fried" before "Egg noodles" and
"Eggplant", and those before "Boiled egg". Within a tier each origin keeps
its own order.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import (
    ColumnElement,
    SQLColumnExpression,
    String,
    and_,
    case,
    func,
    or_,
    select,
    true,
)
from sqlalchemy.orm import Session, joinedload

from app.auth import CurrentUser, SessionDep
from app.barcode import BarcodeResponse, require_enabled, to_response
from app.catalog import (
    MAX_QUERY_WORDS,
    search_conditions,
    search_order,
    search_query,
)
from app.catalog_search import normalize, query_words, search_text, whole_name
from app.foods import (
    catalog_portions,
    credit_for,
    group_of,
    is_estimated,
    newest_entries,
    own_portions,
    to_last_logged,
)
from app.models import CatalogFood, Food, OffProduct, User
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

# How well a name matches the query, best first: it is the query; it has the
# query as a synonym, which the catalog gives to the plain foods people mean
# by it ("Egg, whole, hard-boiled" for "egg"); it is that food, of some kind
# ("Egg, fried"); it starts with the query's words ("Egg noodles"); it starts
# with its letters ("Eggplant"); it only contains the words somewhere
# ("Boiled egg")
EXACT, SYNONYM, THE_FOOD, STARTS_WITH_WORDS, STARTS_WITH, OTHER = range(6)


def name_tier(query: str, *names: str | None, searched: str = "") -> int:
    """The best tier of any of `names` for a normalized query, both
    compared the way search_text is (case and diacritics ignored).

    Synonyms are read from `searched`, the catalog row's search_text: "măr"
    finds "Mere cu coajă" before "Mărar", which starts with it. A name is
    "the food, of some kind" when the query is all it says before its first
    comma.
    """
    best = SYNONYM if whole_name(query) in searched else OTHER
    for name in names:
        text = normalize(name) if name else ""
        if text == query:
            return EXACT
        if name and normalize(name.partition(",")[0]) == query:
            best = min(best, THE_FOOD)
        elif text.startswith(f"{query} "):
            best = min(best, STARTS_WITH_WORDS)
        elif text.startswith(query):
            best = min(best, STARTS_WITH)
    return best


def catalog_name(name: str, name_ro: str | None, language: CatalogLanguage) -> str:
    """The name a catalog food is listed under: Romanian when asked for
    and known, else English."""
    return name_ro if language == "ro" and name_ro else name


# Romanian letters with diacritics, in both cases, and the plain letter each
# folds to; capitals too, because SQLite's lower() only lowers ASCII letters
ROMANIAN_FOLDS = {
    "ă": "a",
    "â": "a",
    "î": "i",
    "ș": "s",
    "ş": "s",
    "ț": "t",
    "ţ": "t",
    "Ă": "a",
    "Â": "a",
    "Î": "i",
    "Ș": "s",
    "Ş": "s",
    "Ț": "t",
    "Ţ": "t",
}


def fold_romanian(name: SQLColumnExpression[str | None]) -> ColumnElement[str]:
    """`name` in lower case without Romanian diacritics, in SQL that runs
    on PostgreSQL and SQLite alike: what normalize() makes of a Romanian
    name's start, but for punctuation and other diacritics."""
    folded: SQLColumnExpression[str | None] = name
    for letter, plain in ROMANIAN_FOLDS.items():
        folded = func.replace(folded, letter, plain, type_=String)
    return func.lower(folded, type_=String)


# The most catalog foods read for ranking (see ranked_ids)
MAX_RANKED = 500
# How much longer than the query a name may be and still likely be the
# query itself, e.g. with punctuation: "Egg." for "egg"
MAX_EXTRA_CHARACTERS = 3


def ranked_ids(
    session: Session,
    words: list[str],
    language: CatalogLanguage,
    *conditions: ColumnElement[bool],
) -> list[int]:
    """Ids of the catalog foods matching `words` whose name in `language`
    starts with the query, by name_tier, then in the catalog's order.

    Such a food can sit anywhere in the catalog's order, past the limit, so
    these are read before the limit applies. The tier needs normalize(),
    which SQL cannot run on both databases: SQL picks the candidates, Python
    ranks them.

    search_text is " <English name> <Romanian name> ", normalized, then the
    synonyms, set apart (separated_search_text). A name
    that starts with the query puts " <query>" at the start of search_text
    when it is the English name (always for "en", and for "ro" when there
    is no Romanian name), a prefix the trigram index serves. A Romanian name
    starts after the English one, at a length SQL does not know, so those
    rows are read wherever " <query>" starts a word. A row with the query as
    a synonym is read in both languages.

    At most MAX_RANKED are read, those likely of a better tier first: names
    hardly longer than the query, shortest first (an exact match, whatever
    its punctuation); then names that start with the query's words, then
    with its letters; then the catalog's order. For a Romanian name SQL
    can only guess its start, from the name in lower case without Romanian
    diacritics (fold_romanian), so "pa" finds "Pâine" among the first.
    A food past that cap is not ranked: it can only show among the
    rest, in the catalog's order. That happens only when more than
    MAX_RANKED names start with the query (e.g. one letter), and costs the
    last of them in that order their tier.
    """
    query = " ".join(words)
    text = CatalogFood.search_text
    is_synonym = text.contains(whole_name(query))
    if language == "ro":
        english_first = CatalogFood.name_ro.is_(None)
        romanian_first = fold_romanian(CatalogFood.name_ro).startswith(query)
        rankable = or_(
            and_(english_first, text.startswith(f" {query}")),
            and_(~english_first, text.contains(f" {query}")),
        )
        starts_with_words = or_(
            and_(english_first, text.startswith(f" {query} ")),
            and_(~english_first, romanian_first, text.contains(f" {query} ")),
        )
        starts_with = or_(english_first, romanian_first)
        shown = func.coalesce(CatalogFood.name_ro, CatalogFood.name)
    else:
        rankable = text.startswith(f" {query}")
        starts_with_words = text.startswith(f" {query} ")
        starts_with = true()
        shown = CatalogFood.name
    hardly_longer = len(query) + MAX_EXTRA_CHARACTERS
    position = func.row_number().over(
        order_by=search_order(CatalogFood, words, language)
    )
    rows = session.execute(
        select(CatalogFood.id, CatalogFood.name, CatalogFood.name_ro, text, position)
        .where(
            *search_conditions(CatalogFood, words),
            *conditions,
            or_(rankable, is_synonym),
        )
        .order_by(
            case(
                (func.length(shown) <= hardly_longer, func.length(shown)),
                else_=hardly_longer + 1,
            ),
            case((or_(starts_with_words, is_synonym), 0), (starts_with, 1), else_=2),
            position,
        )
        .limit(MAX_RANKED)
    ).all()
    ranked = sorted(
        (
            name_tier(query, catalog_name(name, name_ro, language), searched=searched),
            place,
            item_id,
        )
        for item_id, name, name_ro, searched, place in rows
    )
    return [item_id for tier, _, item_id in ranked if tier != OTHER]


def own_matches(
    session: Session, user: User, words: list[str], limit: int
) -> list[OwnFoodResult]:
    """The user's foods matching every word, by name_tier, then last used
    first, then by name.

    A copy of a catalog food also matches by all the catalog finds it by, so
    an English word finds a food the user keeps under its Romanian name; its
    tier is the best of the three names and the synonyms. The user's foods
    are filtered and ranked here, not in SQL: they have no search_text
    column, and one user's list is small.
    """
    query = " ".join(words)
    rows = session.execute(
        select(Food, CatalogFood)
        .outerjoin(CatalogFood, Food.catalog_food_id == CatalogFood.id)
        .where(Food.user_id == user.id)
    )
    names: dict[int, tuple[str | None, str | None]] = {}
    items: dict[int, CatalogFood | None] = {}
    matched = []
    for food, item in rows:
        catalog_names = (item.name, item.name_ro) if item else (None, None)
        searched = search_text(food.name) + (item.search_text if item else "")
        if all(word in searched for word in words):
            matched.append(food)
            names[food.id] = catalog_names
            items[food.id] = item
    newest = newest_entries(session, user, [food.id for food in matched])

    def rank(food: Food) -> tuple[int, bool, int, str, int]:
        entry = newest.get(food.id)
        item = items[food.id]
        tier = name_tier(
            query,
            food.name,
            *names[food.id],
            searched=item.search_text if item else "",
        )
        # Then logged ones first, the newest use first; then by name
        return (
            tier,
            entry is None,
            -(entry.id if entry else 0),
            food.name.lower(),
            food.id,
        )

    shown = sorted(matched, key=rank)[:limit]
    own = own_portions(session, shown)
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
            food_group=group_of(items[food.id]),
            estimated=is_estimated(food, items[food.id]),
            source=credit_for(food),
            portions=[*own[food.id], *catalog_portions(items[food.id])],
        )
        for food in shown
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
    not_copied = CatalogFood.id.not_in(copied)
    leading_ids = ranked_ids(session, words, language, not_copied)[:limit]
    by_id = {
        item.id: item
        for item in session.scalars(
            select(CatalogFood)
            .options(joinedload(CatalogFood.source))
            .where(CatalogFood.id.in_(leading_ids))
        )
    }
    leading = [by_id[item_id] for item_id in leading_ids]
    rest: list[CatalogFood] = []
    if len(leading) < limit:
        matches = search_query(CatalogFood, query, language).where(not_copied)
        if leading_ids:
            matches = matches.where(CatalogFood.id.not_in(leading_ids))
        rest = list(session.scalars(matches.limit(limit - len(leading))))
    return [
        CatalogFoodResult(
            id=item.id,
            name=catalog_name(item.name, item.name_ro, language),
            calories_per_100g=item.calories_per_100g,
            protein_per_100g=item.protein_per_100g,
            carbs_per_100g=item.carbs_per_100g,
            fat_per_100g=item.fat_per_100g,
            food_group=item.food_group,
            source_key=item.source.key,
            estimated=item.source.estimated,
            portions=catalog_portions(item),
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


@router.get(
    "/products",
    response_model=list[BarcodeResponse],
    dependencies=[Depends(require_enabled)],
)
def search_products(
    current_user: CurrentUser,
    session: SessionDep,
    q: SearchQuery,
    limit: SearchLimit = 10,
) -> list[BarcodeResponse]:
    """Packaged products from our copy of Open Food Facts, by name and brand.

    A list of its own, each product with its credit: that data is never mixed
    with the catalog. Only products with all four values, and not the ones
    the user already made a food from (POST /foods with `barcode`)."""
    words = query_words(q)[:MAX_QUERY_WORDS]
    if not words:
        return []
    name, name_ro, brand = (
        func.coalesce(column, "", type_=String)
        for column in (OffProduct.name, OffProduct.name_ro, OffProduct.brand)
    )
    text = fold_romanian(name + " " + name_ro + " " + brand)
    own = select(Food.off_gtin).where(
        Food.user_id == current_user.id, Food.off_gtin.is_not(None)
    )
    rows = session.scalars(
        select(OffProduct)
        .where(
            *(text.contains(word) for word in words),
            OffProduct.name.is_not(None),
            OffProduct.calories_per_100g.is_not(None),
            OffProduct.protein_per_100g.is_not(None),
            OffProduct.carbs_per_100g.is_not(None),
            OffProduct.fat_per_100g.is_not(None),
            OffProduct.gtin.not_in(own),
        )
        # What starts with the query, then the shortest name: the plainest
        .order_by(
            case((text.startswith(words[0]), 0), else_=1),
            func.length(OffProduct.name),
            OffProduct.gtin,
        )
        # A few more, for those whose values turn out unusable
        .limit(limit * 2)
    )
    products = [to_response(row, stale=False) for row in rows]
    return [product for product in products if product.complete][:limit]
