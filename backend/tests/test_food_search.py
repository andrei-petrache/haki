from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.catalog_search import search_text, separated_search_text
from app.config import settings
from app.models import CatalogFood, CatalogSource, OffProduct
from tests.test_catalog import FETA, catalog, catalog_food_id  # noqa: F401
from tests.test_foods import create_food
from tests.test_last_logged import log

Headers = dict[str, str]


def search(client: TestClient, headers: Headers, **params: Any) -> list[dict[str, Any]]:
    response = client.get("/foods/search", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def rows(results: list[dict[str, Any]]) -> list[tuple[str, str]]:
    return [(result["origin"], result["name"]) for result in results]


def copy(client: TestClient, headers: Headers, item_id: int, language: str) -> Any:
    body = {"catalog_food_id": item_id, "language": language}
    response = client.post("/foods/from-catalog", json=body, headers=headers)
    assert response.status_code == 201
    return response.json()


def add_catalog_foods(session: Session, *names: tuple[str, str | None]) -> None:
    """Catalog foods (English name, Romanian name) of a test source, with
    search_text made as the import makes it."""
    source = CatalogSource(
        key="test-foods",
        name="Test",
        url="https://example.com",
        license="CC0-1.0",
        attribution="Test",
        attribution_required=False,
        share_alike=False,
        version="1",
    )
    session.add(source)
    session.flush()
    session.add_all(
        CatalogFood(
            source_id=source.id,
            source_ref=str(ref),
            name=name,
            name_ro=name_ro,
            search_text=search_text(name, name_ro),
            calories_per_100g=100,
            protein_per_100g=1,
            carbs_per_100g=1,
            fat_per_100g=1,
        )
        for ref, (name, name_ro) in enumerate(names)
    )
    session.commit()


# One food of each tier for "egg", a worse one first in the catalog's own
# order (by name): a limit used to cut the exact match off
EGGS = (
    ("Boiled egg", "Ou fiert"),
    ("Egg", "Ou"),
    ("Egg, whole", "Ou întreg"),
    ("Eggplant", "Vânătă"),
    ("Scrambled eggs", "Omletă"),
)


@pytest.mark.usefixtures("catalog")
def test_own_foods_come_first_then_the_catalog(
    client: TestClient, auth_headers: Headers
) -> None:
    create_food(client, auth_headers, name="Brânză de vaci a bunicii")

    results = search(client, auth_headers, q="branza", language="ro")

    assert results[0] == {
        "origin": "own",
        "id": results[0]["id"],
        "name": "Brânză de vaci a bunicii",
        "calories_per_100g": 389.0,
        "protein_per_100g": 16.9,
        "carbs_per_100g": 66.3,
        "fat_per_100g": 6.9,
        "favourite": False,
        "last_logged": None,
        "catalog_food_id": None,
        "catalog_name": None,
        "catalog_name_ro": None,
        "food_group": None,
        "estimated": False,
        "source": None,
        "portions": [],
    }
    catalog_rows = results[1:]
    assert catalog_rows and all(r["origin"] == "catalog" for r in catalog_rows)
    assert ("catalog", "Brânză feta") in rows(catalog_rows)
    feta = next(r for r in catalog_rows if r["name"] == "Brânză feta")
    assert feta["source_key"] == "usda-fdc-sr-legacy"


@pytest.mark.usefixtures("catalog")
def test_search_ignores_case_and_diacritics_for_both_kinds(
    client: TestClient, auth_headers: Headers
) -> None:
    create_food(client, auth_headers, name="Ciorbă de perișoare")

    own = search(client, auth_headers, q="CIORBA PERISOARE")
    catalog_hit = search(client, auth_headers, q="BRANZA feta", language="ro")

    assert rows(own)[:1] == [("own", "Ciorbă de perișoare")]
    assert ("catalog", "Brânză feta") in rows(catalog_hit)


@pytest.mark.usefixtures("catalog")
def test_catalog_names_follow_the_language(
    client: TestClient, auth_headers: Headers
) -> None:
    english = search(client, auth_headers, q="feta", language="en")
    romanian = search(client, auth_headers, q="feta", language="ro")

    assert ("catalog", "Feta cheese") in rows(english)
    assert ("catalog", "Brânză feta") in rows(romanian)


@pytest.mark.usefixtures("catalog")
def test_a_copied_catalog_food_is_listed_once_as_own(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    feta_id = catalog_food_id(session, FETA)
    mine = copy(client, auth_headers, feta_id, "ro")

    results = search(client, auth_headers, q="feta", language="ro")

    assert results[0]["origin"] == "own"
    assert results[0]["catalog_food_id"] == feta_id
    assert feta_id not in [r["id"] for r in results if r["origin"] == "catalog"]
    assert [r["id"] for r in results if r["origin"] == "own"] == [mine["id"]]


@pytest.mark.usefixtures("catalog")
def test_a_copy_is_found_by_the_catalogs_other_name(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    # Kept under its Romanian name, found by the English one too
    copy(client, auth_headers, catalog_food_id(session, FETA), "ro")

    results = search(client, auth_headers, q="feta cheese")

    assert rows(results)[0] == ("own", "Brânză feta")


def searched_by(item: CatalogFood, *synonyms: str) -> str:
    """The search_text the import gives a food with these synonyms."""
    names = search_text(item.name, item.name_ro)
    return names.rstrip() + separated_search_text(*synonyms)


def test_a_food_is_found_by_its_synonyms_copied_or_not(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    add_catalog_foods(session, ("Corn flakes", "Fulgi de porumb"))
    item = session.scalars(select(CatalogFood)).one()
    item.search_text = searched_by(item, "cereale")
    session.commit()

    before = search(client, auth_headers, q="cereale", language="ro")
    copy(client, auth_headers, item.id, "ro")
    after = search(client, auth_headers, q="cereale", language="ro")

    assert rows(before) == [("catalog", "Fulgi de porumb")]
    assert rows(after) == [("own", "Fulgi de porumb")]


def test_own_foods_are_ordered_by_last_use_then_name(
    client: TestClient, auth_headers: Headers
) -> None:
    ids = {
        name: create_food(client, auth_headers, name=name)["id"]
        for name in ("Rice white", "Rice brown", "Rice wild", "Rice cakes")
    }
    log(client, auth_headers, ids["Rice wild"], 50)
    log(client, auth_headers, ids["Rice brown"], 80)

    results = search(client, auth_headers, q="rice")

    assert rows(results) == [
        ("own", "Rice brown"),
        ("own", "Rice wild"),
        ("own", "Rice cakes"),
        ("own", "Rice white"),
    ]
    assert results[0]["last_logged"]["grams"] == 80.0


def test_own_foods_that_start_with_the_query_come_first(
    client: TestClient, auth_headers: Headers
) -> None:
    ids = {
        name: create_food(client, auth_headers, name=name)["id"]
        for name in ("Boiled egg", "Eggplant", "Egg whites", "Egg salad", "EGG")
    }
    log(client, auth_headers, ids["Eggplant"], 100)
    log(client, auth_headers, ids["Egg salad"], 100)
    log(client, auth_headers, ids["Boiled egg"], 100)

    results = search(client, auth_headers, q="egg")

    # Exact, then the query's word, then its letters, then the rest; inside
    # a tier the logged one first, as before
    assert rows(results) == [
        ("own", "EGG"),
        ("own", "Egg salad"),
        ("own", "Egg whites"),
        ("own", "Eggplant"),
        ("own", "Boiled egg"),
    ]


def test_an_exact_match_ignores_diacritics_and_punctuation(
    client: TestClient, auth_headers: Headers
) -> None:
    for name in ("Brânzărie", "Brânză de vaci", "Brânză!"):
        create_food(client, auth_headers, name=name)

    results = search(client, auth_headers, q="BRANZA")

    assert rows(results) == [
        ("own", "Brânză!"),
        ("own", "Brânză de vaci"),
        ("own", "Brânzărie"),
    ]


@pytest.mark.usefixtures("catalog")
def test_a_copy_ranks_by_its_best_name(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    egg_id = session.scalars(
        select(CatalogFood.id).where(CatalogFood.name == "Egg, whole, raw")
    ).one()
    # "Ou întreg, crud" only contains "egg" in its catalog name, which
    # starts with it as a word: ahead of a logged "Eggplant"
    copy(client, auth_headers, egg_id, "ro")
    eggplant = create_food(client, auth_headers, name="Eggplant")
    log(client, auth_headers, eggplant["id"], 100)

    results = search(client, auth_headers, q="egg")

    own = [r for r in results if r["origin"] == "own"]
    assert rows(own) == [("own", "Ou întreg, crud"), ("own", "Eggplant")]


def test_catalog_foods_that_start_with_the_query_come_first(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    add_catalog_foods(session, *EGGS)

    results = search(client, auth_headers, q="egg")

    assert rows(results) == [
        ("catalog", "Egg"),
        ("catalog", "Egg, whole"),
        ("catalog", "Eggplant"),
        ("catalog", "Boiled egg"),
        ("catalog", "Scrambled eggs"),
    ]


@pytest.mark.parametrize(
    ("limit", "expected"),
    [
        (1, ["Egg"]),
        (3, ["Egg", "Egg, whole", "Eggplant"]),
        (4, ["Egg", "Egg, whole", "Eggplant", "Boiled egg"]),
    ],
)
def test_the_limit_applies_after_ranking_the_catalog(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    limit: int,
    expected: list[str],
) -> None:
    add_catalog_foods(session, *EGGS)

    results = search(client, auth_headers, q="egg", limit=limit)

    assert [r["name"] for r in results] == expected


@pytest.mark.parametrize(
    ("language", "q", "exact"), [("en", "egg", "Egg."), ("ro", "ou", "Ou.")]
)
def test_an_exact_match_past_the_cap_and_the_limit_is_found(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    language: str,
    q: str,
    exact: str,
) -> None:
    # "." sorts after ",": the exact match is last in the catalog's order,
    # past both the cap on ranked foods and the limit
    monkeypatch.setattr("app.food_search.MAX_RANKED", 2)
    add_catalog_foods(
        session,
        ("Boiled egg", "Ou fiert, de găină"),
        ("Egg, a", "Ou, a"),
        ("Egg, b", "Ou, b"),
        ("Egg, c", "Ou, c"),
        ("Egg.", "Ou."),
    )

    results = search(client, auth_headers, q=q, language=language, limit=1)

    assert rows(results) == [("catalog", exact)]


# Romanian names that start with a short query only once their diacritics
# are folded, capitals included (SQLite's lower() keeps "Ț" as it is)
DIACRITIC_STARTS = [
    ("pa", "Pâine albă"),
    ("pa", "Pădure, fructe de"),
    ("ta", "Tăiței cu ou"),
    ("te", "Țelină rădăcină"),
    ("te", "Ţelină, cu sedilă"),
    ("sn", "Șnițel de pui"),
    ("in", "Înghețată de vanilie"),
]
# Readable test ids: pytest escapes the diacritics
DIACRITIC_IDS = [search_text(name_ro).strip() for _, name_ro in DIACRITIC_STARTS]


@pytest.mark.parametrize(("q", "name_ro"), DIACRITIC_STARTS, ids=DIACRITIC_IDS)
def test_a_romanian_name_with_diacritics_is_ranked_within_the_cap(
    client: TestClient,
    auth_headers: Headers,
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
    q: str,
    name_ro: str,
) -> None:
    # Two names that only contain the query come first in the catalog's
    # order and fill the cap, unless the one that starts with it is read
    # before them
    monkeypatch.setattr("app.food_search.MAX_RANKED", 2)
    add_catalog_foods(
        session,
        ("Filler a", f"Amestec {q}"),
        ("Filler b", f"Bol de {q}"),
        ("Target", name_ro),
    )

    results = search(client, auth_headers, q=q, language="ro", limit=1)

    assert rows(results) == [("catalog", name_ro)]


def test_catalog_ranks_by_the_name_in_the_language(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    add_catalog_foods(
        session,
        ("Apple pie with egg", "Plăcintă cu mere și ou"),
        ("Stuffed eggs", "Ouă umplute"),
        ("Egg", "Ou"),
    )

    romanian = search(client, auth_headers, q="ou", language="ro")
    english = search(client, auth_headers, q="egg", language="en")

    assert [r["name"] for r in romanian] == [
        "Ou",
        "Ouă umplute",
        "Plăcintă cu mere și ou",
    ]
    assert [r["name"] for r in english] == [
        "Egg",
        "Apple pie with egg",
        "Stuffed eggs",
    ]


def test_a_copied_food_leaves_the_catalogs_tiers(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    add_catalog_foods(session, *EGGS)
    egg_id = session.scalars(
        select(CatalogFood.id).where(CatalogFood.name == "Egg")
    ).one()
    copy(client, auth_headers, egg_id, "en")

    results = search(client, auth_headers, q="egg", limit=2)

    assert rows(results) == [
        ("own", "Egg"),
        ("catalog", "Egg, whole"),
        ("catalog", "Eggplant"),
    ]


@pytest.mark.usefixtures("catalog")
def test_the_limit_caps_each_origin_on_its_own(
    client: TestClient, auth_headers: Headers
) -> None:
    for i in range(5):
        create_food(client, auth_headers, name=f"Cheese of mine {i}")

    results = search(client, auth_headers, q="cheese", limit=3)

    origins = [r["origin"] for r in results]
    assert origins.count("own") == 3
    assert origins.count("catalog") == 3


def test_every_word_must_match(client: TestClient, auth_headers: Headers) -> None:
    create_food(client, auth_headers, name="Chicken soup")
    create_food(client, auth_headers, name="Chicken breast")

    assert rows(search(client, auth_headers, q="chicken soup")) == [
        ("own", "Chicken soup")
    ]


def test_search_shows_only_the_users_own_foods(
    client: TestClient, auth_headers: Headers, other_auth_headers: Headers
) -> None:
    create_food(client, other_auth_headers, name="Secret sauce")

    assert search(client, auth_headers, q="secret") == []


def test_a_query_of_punctuation_matches_nothing(
    client: TestClient, auth_headers: Headers
) -> None:
    create_food(client, auth_headers, name="Oats")

    assert search(client, auth_headers, q="%_ -") == []


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"q": ""},
        {"q": "x" * 101},
        {"q": "a", "limit": 0},
        {"q": "a", "limit": 51},
        {"q": "a", "language": "de"},
    ],
)
def test_search_rejects_invalid_parameters(
    client: TestClient, auth_headers: Headers, params: dict[str, Any]
) -> None:
    response = client.get("/foods/search", params=params, headers=auth_headers)

    assert response.status_code == 422


def test_search_requires_login(client: TestClient) -> None:
    assert client.get("/foods/search", params={"q": "oats"}).status_code == 401


def test_the_food_itself_comes_before_names_that_go_on(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    # "Milk, whole" is milk; "Milk chocolate" only starts with the word
    add_catalog_foods(
        session,
        ("Milk chocolate", None),
        ("Milk, whole", None),
        ("Milkshake", None),
    )

    results = search(client, auth_headers, q="milk")

    assert [r["name"] for r in results] == [
        "Milk, whole",
        "Milk chocolate",
        "Milkshake",
    ]


@pytest.mark.parametrize("name_ro", ["Mere", None])
def test_synonyms_rank_like_the_food_itself(
    client: TestClient, auth_headers: Headers, session: Session, name_ro: str | None
) -> None:
    # "Mărar" and "Margarină" start with "măr", which is one of the apple's
    # synonyms
    add_catalog_foods(
        session, ("Dill", "Mărar"), ("Margarine", "Margarină"), ("Fruit", name_ro)
    )
    apple = session.scalars(select(CatalogFood).filter_by(name="Fruit")).one()
    apple.search_text = searched_by(apple, "măr", "apple")
    session.commit()
    apple_name = name_ro or "Fruit"

    before = search(client, auth_headers, q="măr", language="ro")
    copy(client, auth_headers, apple.id, "ro")
    create_food(client, auth_headers, name="Mărar")
    after = search(client, auth_headers, q="măr", language="ro")

    assert rows(before)[0] == ("catalog", apple_name)
    assert rows(after)[:2] == [("own", apple_name), ("own", "Mărar")]


def test_only_a_whole_synonym_is_the_food_itself(
    client: TestClient, auth_headers: Headers, session: Session
) -> None:
    add_catalog_foods(session, ("Cereal", "Fulgi"), ("Whey", "Lapte bătut"))
    cereal = session.scalars(select(CatalogFood).filter_by(name="Cereal")).one()
    cereal.search_text = searched_by(cereal, "cereale cu lapte")
    session.commit()

    results = search(client, auth_headers, q="lapte", language="ro")

    assert [r["name"] for r in results] == ["Lapte bătut", "Fulgi"]


def test_products_are_found_by_name_and_brand(
    client: TestClient,
    auth_headers: dict[str, str],
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def product(code: str, name: str, brand: str, fat: float | None) -> OffProduct:
        return OffProduct(
            gtin=code.zfill(14),
            name=name,
            brand=brand,
            calories_per_100g=60,
            protein_per_100g=3,
            carbs_per_100g=5,
            fat_per_100g=fat,
            fetched_at=datetime.now(UTC),
        )

    session.add(product("5941355006550", "Brânză proaspătă", "Zuzu", 3))
    session.add(product("5941355000671", "Lapte", "Zuzu", None))  # fat unknown
    session.commit()

    def names(q: str) -> list[str]:
        found = client.get("/foods/products", params={"q": q}, headers=auth_headers)
        return [item["name"] for item in found.json()]

    off = client.get("/foods/products", params={"q": "zuzu"}, headers=auth_headers)
    monkeypatch.setattr(settings, "barcode_enabled", True)

    assert off.status_code == 404
    assert names("zuzu branza") == ["Brânză proaspătă"]
    assert names("zuzu") == ["Brânză proaspătă"]
    assert names("cola") == []
