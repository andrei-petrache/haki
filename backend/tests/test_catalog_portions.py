"""The portions in the shipped catalog files, and how they are named
(scripts/portions.py)."""

import csv
import json
from pathlib import Path
from typing import Any

import pytest

from app.catalog_import import DATA_DIR
from scripts.portions import NOUNS, SIZES, names, portion, read_usda_portions


def shipped(name: str) -> dict[str, dict[str, Any]]:
    data = json.loads((DATA_DIR / name).read_text(encoding="utf-8"))
    return {food["ref"]: food for food in data["foods"]}


def weights(food: dict[str, Any]) -> dict[str, float]:
    return {portion["name"]: portion["grams"] for portion in food["portions"]}


def test_common_foods_have_the_portion_people_count_in() -> None:
    foods = shipped("foods.json")

    assert weights(foods["171287"])["egg"] == 50
    assert weights(foods["174924"])["slice"] == 29
    assert weights(foods["173944"])["medium banana"] == 118
    assert weights(foods["171413"])["tablespoon"] == 13.5
    # 14 halves weigh 28.35 g: a walnut is two of them
    assert weights(foods["170187"])["walnut"] == pytest.approx(4, abs=0.1)


def test_only_our_own_estimates_are_marked() -> None:
    usda = [p for food in shipped("foods.json").values() for p in food["portions"]]
    ours = [p for food in shipped("ro_staples.json").values() for p in food["portions"]]

    assert usda and not any(p.get("estimated") for p in usda)
    assert ours and all(p["estimated"] for p in ours)


def test_every_shipped_portion_says_where_its_weight_comes_from() -> None:
    for name in ("foods.json", "ro_staples.json"):
        for food in shipped(name).values():
            for item in food["portions"]:
                assert item["basis"].startswith(("USDA", "Recipe")), food["ref"]


def test_a_size_agrees_with_its_noun_in_romanian() -> None:
    assert names("medium apple") == {
        "name": "medium apple",
        "name_plural": "medium apples",
        "name_ro": "măr mediu",
        "name_plural_ro": "mere medii",
    }
    assert names("small banana")["name_ro"] == "banană mică"
    assert names("small potato")["name_ro"] == "cartof mic"


def test_labels_fit_and_use_the_comma_below_letters() -> None:
    labels = [*NOUNS, *(f"{size} {noun}" for size in SIZES for noun in NOUNS)]

    for label in labels:
        for text in names(label).values():
            assert 0 < len(text) <= 50, label
            assert not set(text) & set("şţŞŢ"), label


def write_portions(directory: Path, rows: list[tuple[str, str, str]]) -> None:
    with open(directory / "food_portion.csv", "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["fdc_id", "amount", "modifier", "gram_weight"])
        writer.writerows([("1", *row) for row in rows])


def test_usda_weights_are_read_for_one_portion(tmp_path: Path) -> None:
    write_portions(
        tmp_path,
        [
            ("0.5", "cup", "124"),
            ("1", "cup", "246"),
            ("1", "slice", "29"),
            ("1", "slice", "25"),
            ("10", "grapes", "49"),
            ("0.16", "loaf 1/6 of the loaf", "61"),
            ("0", "serving", "30"),
        ],
    )

    assert read_usda_portions(tmp_path) == {
        "1": {"cup": 246, "slice": 29, "grapes": 4.9, "loaf 1/6 of the loaf": 61}
    }


def test_a_portion_can_hold_several_of_its_label_or_be_made_of_several() -> None:
    usda = {"oz (14 halves)": 28.35, "fl oz": 29.5}

    walnut = portion("walnut = oz (14 halves) / 7", usda)
    cup = portion("cup = fl oz * 8", usda)

    assert (walnut["grams"], walnut["basis"]) == (4, "USDA: oz (14 halves) / 7")
    assert (cup["grams"], cup["basis"]) == (236, "USDA: fl oz * 8")


def test_a_label_usda_does_not_have_is_an_error() -> None:
    with pytest.raises(ValueError, match="'slice' matches"):
        portion("slice", {"cup": 100})
