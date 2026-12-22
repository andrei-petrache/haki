"""The table of USDA foods (scripts/usda_foods.txt) and how it is read."""

import json

import pytest

from app.catalog_import import DATA_DIR
from scripts.build_catalog_data import FOODS_FILE, FoodLine, read_foods


def test_a_line_is_a_food_with_its_names_and_portions() -> None:
    text = (
        "# Eggs\n\n"
        "171287 | Egg, raw | Ou crud | egg = large; small egg\n"
        "174648 | Corn flakes | Fulgi de porumb | | cornflakes; cereale\n"
        "167902 | Pork, ground, raw | Carne tocată de porc, crudă\n"
    )

    assert read_foods(text) == [
        FoodLine("171287", "Egg, raw", "Ou crud", ("egg = large", "small egg")),
        FoodLine(
            "174648", "Corn flakes", "Fulgi de porumb", (), ("cornflakes", "cereale")
        ),
        FoodLine("167902", "Pork, ground, raw", "Carne tocată de porc, crudă", ()),
    ]


@pytest.mark.parametrize(
    "line", ["1 | a", "1 | a | ", "1 | a | b |", "1 | a | b | c | d | e"]
)
def test_a_line_with_missing_or_extra_cells_is_an_error(line: str) -> None:
    with pytest.raises(ValueError, match="bad line"):
        read_foods(line)


def test_the_shipped_file_is_built_from_the_table() -> None:
    # Whoever edits the table runs scripts/build_catalog_data.py too
    lines = read_foods(FOODS_FILE.read_text(encoding="utf-8"))
    shipped = json.loads((DATA_DIR / "foods.json").read_text(encoding="utf-8"))

    assert [
        (line.ref, line.name, line.name_ro, list(line.synonyms)) for line in lines
    ] == [
        (food["ref"], food["name"], food["name_ro"], food["synonyms"])
        for food in shipped["foods"]
    ]
