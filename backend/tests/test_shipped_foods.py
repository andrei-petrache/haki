"""The foods the catalog ships with: their values, and how well common
searches find them."""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.catalog_import import DATA_DIR
from tests.test_catalog import catalog  # noqa: F401

# Energy from protein, carbohydrate and fat, kcal per gram
PROTEIN, CARBS, FAT = 4, 4, 9
# USDA counts less energy than 4-4-9 for these: fibre and organic acids
FIBRE_RICH = {
    "Baking powder",
    "Cocoa powder, unsweetened",
    "Dried yeast",
    "Lemon peel",
    "Oat bran",
    "Shiitake mushrooms, dried",
    "Spirulina, dried",
    "Sun-dried tomatoes",
    "Wheat bran",
    # Herbs and spices
    "Allspice, ground",
    "Anise seeds",
    "Basil, dried",
    "Bay leaf",
    "Black pepper",
    "Caraway seeds",
    "Cardamom, ground",
    "Cayenne pepper",
    "Cinnamon, ground",
    "Cloves, ground",
    "Coriander seeds",
    "Cumin seeds",
    "Curry powder",
    "Dill, dried",
    "Fennel seeds",
    "Marjoram, dried",
    "Oregano, dried",
    "Paprika",
    "Parsley, dried",
    "Rosemary, dried",
    "Saffron",
    "Sage, ground",
    "Tarragon, dried",
    "Thyme, dried",
    "Thyme, fresh",
}
# And more for these: alcohol has 7 kcal per gram
WITH_ALCOHOL = {
    "Beer",
    "Coffee cream liqueur",
    "Coffee liqueur",
    "Light beer",
    "Red wine",
    "Rosé wine",
    "Rum, 40% alcohol",
    "Spirits, 40% alcohol",
    "Sweet dessert wine",
    "Vanilla extract",
    "Vodka, 40% alcohol",
    "Whisky, 43% alcohol",
    "White wine",
}

# What people type, and the food that should come first
ROMANIAN_SEARCHES = {
    "ou": "Ou fiert tare",
    "ouă": "Ou fiert tare",
    "lapte": "Lapte integral, 3,25% grăsime",
    "iaurt": "Iaurt simplu, din lapte integral",
    "unt": "Unt nesărat",
    "smantana": "Smântână, circa 12% grăsime",
    "telemea": "Telemea de oaie, 21% grăsime",
    "cascaval": "Cașcaval, 27% grăsime",
    "paine": "Pâine albă",
    "pâine integrală": "Pâine integrală",
    "ulei": "Ulei de floarea-soarelui",
    "ton": "Ton în apă, conservă, scurs",
    "ovăz": "Fulgi de ovăz",
    "orez": "Orez alb cu bob lung, crud",
    "paste": "Paste făinoase, crude",
    "cartofi": "Cartofi cu coajă, cruzi",
    "cartofi prăjiți": "Cartofi prăjiți",
    "piept de pui": "Piept de pui fără piele, crud",
    "ficat de pui": "Ficat de pui, crud",
    "mici": "Mici",
    "mamaliga": "Mămăligă",
    "somon": "Somon afumat",
    "măr": "Mere cu coajă",
    "mere": "Mere cu coajă",
    "banană": "Banane",
    "portocală": "Portocale",
    "capsuni": "Căpșuni",
    "roșii": "Roșii, crude",
    "roșie": "Roșii, crude",
    "morcov": "Morcovi, cruzi",
    "ceapă": "Ceapă, crudă",
    "salată": "Salată verde, crudă",
    "nuci": "Nuci",
    "ulei de măsline": "Ulei de măsline",
    "cafea": "Cafea la filtru, fără zahăr",
    "bere": "Bere",
    "apa": "Apă",
    "pizza": "Pizza cu brânză",
}
ENGLISH_SEARCHES = {
    "egg": "Egg, whole, hard-boiled",
    "eggs": "Egg, whole, hard-boiled",
    "milk": "Milk, whole, 3.25% fat",
    "greek yogurt": "Greek yogurt, plain, low-fat",
    "butter": "Butter, unsalted",
    "cheese": "Cheddar",
    "bread": "Bread, white",
    "rice": "Rice, white, long-grain, cooked",
    "brown rice": "Rice, brown, long-grain, cooked",
    "oatmeal": "Oatmeal, cooked with water",
    "potato": "Potatoes, boiled, without skin",
    "potatoes": "Potatoes, boiled, without skin",
    "chicken breast": "Chicken breast, roasted",
    "ground beef": "Beef, ground, 80% lean, raw",
    "tuna": "Tuna, light, canned in water, drained",
    "apple": "Apples, with skin",
    "banana": "Bananas",
    "orange": "Oranges",
    "tomato": "Tomatoes, raw",
    "onion": "Onions, raw",
    "almonds": "Almonds",
    "peanut butter": "Peanut butter, smooth, unsalted",
    "olive oil": "Olive oil",
    "ice cream": "Chocolate ice cream",
    "coffee": "Coffee, brewed",
    "orange juice": "Orange juice",
    "burger": "Hamburger, plain",
}


def shipped_foods() -> list[dict[str, Any]]:
    files = ("foods.json", "ro_staples.json")
    return [
        food
        for name in files
        for food in json.loads((DATA_DIR / name).read_text(encoding="utf-8"))["foods"]
    ]


def test_calories_agree_with_the_macros() -> None:
    # A digit lost or a column swapped shows here; 15% (and 20 kcal, for
    # watery foods) is what fibre and USDA's own factors explain
    too_low, too_high = set(), set()
    for food in shipped_foods():
        calories = food["calories_per_100g"]
        expected = (
            PROTEIN * food["protein_per_100g"]
            + CARBS * food["carbs_per_100g"]
            + FAT * food["fat_per_100g"]
        )
        if abs(expected - calories) > max(20, 0.15 * calories):
            (too_low if calories < expected else too_high).add(food["name"])

    assert too_low == FIBRE_RICH
    assert too_high == WITH_ALCOHOL


def test_macros_fit_in_100_grams() -> None:
    # 101: each of the three is rounded
    heavier = [
        food["name"]
        for food in shipped_foods()
        if food["protein_per_100g"] + food["carbs_per_100g"] + food["fat_per_100g"]
        > 101
    ]

    assert heavier == []


@pytest.mark.usefixtures("catalog")
@pytest.mark.parametrize(
    ("language", "searches"), [("ro", ROMANIAN_SEARCHES), ("en", ENGLISH_SEARCHES)]
)
def test_a_common_search_finds_the_plain_food_first(
    client: TestClient,
    auth_headers: dict[str, str],
    language: str,
    searches: dict[str, str],
) -> None:
    first = {}
    for query in searches:
        params = {"q": query, "language": language, "limit": 1}
        response = client.get("/foods/search", params=params, headers=auth_headers)
        first[query] = next((food["name"] for food in response.json()), None)

    assert first == searches
