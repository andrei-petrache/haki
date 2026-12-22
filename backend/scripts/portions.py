"""Portions of catalog foods: "1 egg" = 50 g, "1 slice" = 29 g.

The weights are USDA's own (food_portion.csv of SR Legacy, CC0), taken by
USDA's words for the portion ("medium (3" dia)"); usda_foods.txt says which
of them people use, and this file how they are called in English and in
Romanian. No weight is typed by hand.

A label is a noun of NOUNS, alone or with a size in front ("medium apple").
Each has four names, for one and for several in both languages. The numbers
in front, and the "de" of "20 de ouă", are the client's.
"""

import csv
import re
from dataclasses import dataclass
from pathlib import Path

# USDA's words for a portion -> the grams of one of them
UsdaPortions = dict[str, float]


@dataclass(frozen=True)
class Noun:
    en: str
    en_plural: str
    ro: str
    ro_plural: str
    gender: str  # m, f or n (one like m, several like f)


# English size -> Romanian adjective: one m/n, one f, several
SIZES = {
    "small": ("mic", "mică", "mici"),
    "medium": ("mediu", "medie", "medii"),
    "large": ("mare", "mare", "mari"),
    "extra large": ("foarte mare", "foarte mare", "foarte mari"),
    "thin": ("subțire", "subțire", "subțiri"),
}

NOUNS = {
    noun.en: noun
    for noun in (
        # Measures. A USDA cup is 237 ml, a Romanian "cană" about as much
        Noun("cup", "cups", "cană", "căni", "f"),
        Noun("tablespoon", "tablespoons", "lingură", "linguri", "f"),
        Noun("teaspoon", "teaspoons", "linguriță", "lingurițe", "f"),
        # Parts and packages
        Noun("piece", "pieces", "bucată", "bucăți", "f"),
        Noun("slice", "slices", "felie", "felii", "f"),
        Noun("serving", "servings", "porție", "porții", "f"),
        Noun("can", "cans", "conservă", "conserve", "f"),
        Noun("pot", "pots", "cutie", "cutii", "f"),
        Noun("bar", "bars", "tabletă", "tablete", "f"),
        Noun("cube", "cubes", "cub", "cuburi", "n"),
        Noun("package", "packages", "pachet", "pachete", "n"),
        Noun("scoop", "scoops", "măsură", "măsuri", "f"),
        Noun("glass", "glasses", "pahar", "pahare", "n"),
        Noun("shot", "shots", "shot", "shoturi", "n"),
        Noun("sheet", "sheets", "foaie", "foi", "f"),
        Noun("patty", "patties", "chiftea", "chiftele", "f"),
        Noun("pat", "pats", "cubuleț", "cubulețe", "n"),
        Noun("leaf", "leaves", "frunză", "frunze", "f"),
        Noun("head", "heads", "căpățână", "căpățâni", "f"),
        Noun("sprig", "sprigs", "fir", "fire", "n"),
        Noun("spear", "spears", "buchet", "buchete", "n"),
        Noun("floret", "florets", "buchețel", "buchețele", "n"),
        Noun("clove", "cloves", "cățel", "căței", "m"),
        Noun("pod", "pods", "păstaie", "păstăi", "f"),
        Noun("stalk", "stalks", "tulpină", "tulpini", "f"),
        Noun("bulb", "bulbs", "bulb", "bulbi", "m"),
        Noun("ear", "ears", "știulete", "știuleți", "m"),
        # Meat, fish, eggs
        Noun(
            "breast half",
            "breast halves",
            "jumătate de piept",
            "jumătăți de piept",
            "f",
        ),
        Noun("thigh", "thighs", "pulpă superioară", "pulpe superioare", "f"),
        Noun("drumstick", "drumsticks", "ciocănel", "ciocănele", "n"),
        Noun("liver", "livers", "ficățel", "ficăței", "m"),
        Noun("chop", "chops", "cotlet", "cotlete", "n"),
        Noun("fillet", "fillets", "file", "fileuri", "n"),
        Noun("sausage", "sausages", "cârnat", "cârnați", "m"),
        Noun("frankfurter", "frankfurters", "crenvurșt", "crenvurști", "m"),
        Noun("egg", "eggs", "ou", "ouă", "n"),
        Noun("egg half", "egg halves", "jumătate de ou", "jumătăți de ou", "f"),
        Noun("egg white", "egg whites", "albuș", "albușuri", "n"),
        Noun("egg yolk", "egg yolks", "gălbenuș", "gălbenușuri", "n"),
        Noun("leg", "legs", "pulpă", "pulpe", "f"),
        Noun("wing", "wings", "aripă", "aripi", "f"),
        Noun("heart", "hearts", "inimă", "inimi", "f"),
        Noun("kidney", "kidneys", "rinichi", "rinichi", "m"),
        Noun("quail", "quails", "prepeliță", "prepelițe", "f"),
        Noun("shrimp", "shrimp", "crevete", "creveți", "m"),
        Noun("oyster", "oysters", "stridie", "stridii", "f"),
        # Vegetables
        Noun("potato", "potatoes", "cartof", "cartofi", "m"),
        Noun("sweet potato", "sweet potatoes", "cartof dulce", "cartofi dulci", "m"),
        Noun("tomato", "tomatoes", "roșie", "roșii", "f"),
        Noun("cherry tomato", "cherry tomatoes", "roșie cherry", "roșii cherry", "f"),
        Noun("green tomato", "green tomatoes", "gogonea", "gogonele", "f"),
        Noun("cucumber", "cucumbers", "castravete", "castraveți", "m"),
        Noun("pickle", "pickles", "castravete murat", "castraveți murați", "m"),
        Noun("pepper", "peppers", "ardei", "ardei", "m"),
        Noun("onion", "onions", "ceapă", "cepe", "f"),
        Noun("carrot", "carrots", "morcov", "morcovi", "m"),
        Noun("beet", "beets", "sfeclă", "sfecle", "f"),
        Noun("eggplant", "eggplants", "vânătă", "vinete", "f"),
        Noun("zucchini", "zucchini", "dovlecel", "dovlecei", "m"),
        Noun("mushroom", "mushrooms", "ciupercă", "ciuperci", "f"),
        Noun("leek", "leeks", "fir de praz", "fire de praz", "n"),
        Noun("radish", "radishes", "ridiche", "ridichi", "f"),
        Noun("artichoke", "artichokes", "anghinare", "anghinare", "f"),
        Noun("olive", "olives", "măslină", "măsline", "f"),
        # Fruit
        Noun("apple", "apples", "măr", "mere", "n"),
        Noun("pear", "pears", "pară", "pere", "f"),
        Noun("plum", "plums", "prună", "prune", "f"),
        Noun("prune", "prunes", "prună uscată", "prune uscate", "f"),
        Noun("cherry", "cherries", "cireașă", "cireșe", "f"),
        Noun("apricot", "apricots", "caisă", "caise", "f"),
        Noun("peach", "peaches", "piersică", "piersici", "f"),
        Noun("grape", "grapes", "boabă", "boabe", "f"),
        Noun("strawberry", "strawberries", "căpșună", "căpșuni", "f"),
        Noun("quince", "quinces", "gutuie", "gutui", "f"),
        Noun("banana", "bananas", "banană", "banane", "f"),
        Noun("orange", "oranges", "portocală", "portocale", "f"),
        Noun("lemon", "lemons", "lămâie", "lămâi", "f"),
        Noun("fruit", "fruits", "fruct", "fructe", "n"),
        Noun("avocado", "avocados", "avocado", "avocado", "n"),
        Noun("clementine", "clementines", "clementină", "clementine", "f"),
        Noun("mandarin", "mandarins", "mandarină", "mandarine", "f"),
        Noun("grapefruit", "grapefruits", "grepfrut", "grepfruturi", "n"),
        Noun("nectarine", "nectarines", "nectarină", "nectarine", "f"),
        Noun("fig", "figs", "smochină", "smochine", "f"),
        Noun("date", "dates", "curmală", "curmale", "f"),
        Noun(
            "peach half",
            "peach halves",
            "jumătate de piersică",
            "jumătăți de piersică",
            "f",
        ),
        # Nuts
        Noun("walnut", "walnuts", "nucă", "nuci", "f"),
        Noun("hazelnut", "hazelnuts", "alună", "alune", "f"),
        Noun("almond", "almonds", "migdală", "migdale", "f"),
        # Baked
        Noun("pretzel", "pretzels", "covrig", "covrigi", "m"),
        Noun("doughnut", "doughnuts", "gogoașă", "gogoși", "f"),
        Noun("roll", "rolls", "chiflă", "chifle", "f"),
        Noun("bagel", "bagels", "bagel", "bageluri", "n"),
        Noun("croissant", "croissants", "croissant", "croissante", "n"),
        Noun("muffin", "muffins", "brioșă", "brioșe", "f"),
        Noun("tortilla", "tortillas", "tortilla", "tortilla", "f"),
        Noun("rice cake", "rice cakes", "rondelă", "rondele", "f"),
        Noun("sandwich", "sandwiches", "sandviș", "sandvișuri", "n"),
        Noun("stuffed pepper", "stuffed peppers", "ardei umplut", "ardei umpluți", "m"),
    )
}

# What USDA calls the common measures
SYNONYMS = {
    "tablespoon": ("tbsp", "tablespoon"),
    "teaspoon": ("tsp", "teaspoon"),
    "cup": ("cup", "cup (8 fl oz)", "cup (not packed)"),
}


def read_usda_portions(directory: Path) -> dict[str, UsdaPortions]:
    """fdc_id -> the grams of one of each USDA portion, from the SR Legacy
    CSVs. Of rows with the same words, the one that weighs a whole portion
    (a cup, not half of one), then USDA's first."""
    foods: dict[str, UsdaPortions] = {}
    parts: dict[str, UsdaPortions] = {}
    with open(directory / "food_portion.csv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            words, amount = row["modifier"], float(row["amount"])
            if not amount:  # a few rows give no amount: nothing to divide by
                continue
            # "0.16 loaf 1/6 of the loaf": the weight is of that one slice
            if amount < 1 and "1/" in words:
                amount = 1
            grams = float(row["gram_weight"]) / amount
            table = parts if amount < 1 else foods
            table.setdefault(row["fdc_id"], {}).setdefault(words, grams)
    for ref, portions in parts.items():
        foods[ref] = {**portions, **foods.get(ref, {})}
    return foods


def names(label: str) -> dict[str, str]:
    """The four names of a label: a noun, alone or with a size in front."""
    if label in NOUNS:
        noun = NOUNS[label]
        return {
            "name": noun.en,
            "name_plural": noun.en_plural,
            "name_ro": noun.ro,
            "name_plural_ro": noun.ro_plural,
        }
    size = next(size for size in SIZES if label.startswith(f"{size} "))
    noun = NOUNS[label.removeprefix(f"{size} ")]
    masculine, feminine, several = SIZES[size]
    return {
        "name": f"{size} {noun.en}",
        "name_plural": f"{size} {noun.en_plural}",
        "name_ro": f"{noun.ro} {feminine if noun.gender == 'f' else masculine}",
        "name_plural_ro": f"{noun.ro_plural} {several}",
    }


def usda_words(label: str, usda: UsdaPortions) -> str:
    """USDA's words for a label: the measure, the noun, or the size, alone or
    followed by its dimensions. Exactly one must fit."""
    size = next((size for size in SIZES if label.startswith(f"{size} ")), None)
    if label in SYNONYMS:
        found = [words for words in usda if words in SYNONYMS[label]]
    elif size:
        found = [w for w in usda if w == size or w.startswith(f"{size} (")]
    else:
        found = [w for w in usda if w == label or w.startswith(f"{label} (")]
    if len(found) != 1:
        raise ValueError(f"{label!r} matches {found} of {list(usda)}")
    return found[0]


def portion(spec: str, usda: UsdaPortions) -> dict:
    """One portion, as in the catalog files, from a food's USDA portions.

    A spec is a label; or, where USDA's words cannot be guessed from it,
    "label = USDA's words", then " / 7" if those hold seven of the label or
    " * 8" if the label is eight of them.
    """
    label, _, basis = spec.partition(" = ")
    basis = basis or usda_words(label, usda)
    words, operator, number = basis, "", "1"
    if several := re.fullmatch(r"(.+) ([/*]) ([0-9.]+)", basis):
        words, operator, number = several.groups()
    grams = usda[words]
    grams = grams / float(number) if operator == "/" else grams * float(number)
    return {**names(label), "grams": round(grams, 1), "basis": f"USDA: {basis}"}
