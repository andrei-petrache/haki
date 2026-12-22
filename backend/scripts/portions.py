"""Portions of catalog foods: "1 egg" = 50 g, "1 slice" = 29 g.

The weights are USDA's own (food_portion.csv of SR Legacy, CC0), taken by
USDA's words for the portion ("medium (3" dia)"); this file only says which
of them people use, and how they are called in English and in Romanian. No
weight is typed here by hand.

A label is a noun of NOUNS, alone or with a size in front ("medium apple").
Each has four names, for one and for several in both languages. The numbers
in front, and the "de" of "20 de ouă", are the client's.
"""

import csv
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
        Noun("pat", "pats", "cubuleț", "cubulețe", "n"),
        Noun("leaf", "leaves", "frunză", "frunze", "f"),
        Noun("head", "heads", "căpățână", "căpățâni", "f"),
        Noun("sprig", "sprigs", "fir", "fire", "n"),
        Noun("spear", "spears", "buchet", "buchete", "n"),
        Noun("floret", "florets", "buchețel", "buchețele", "n"),
        Noun("clove", "cloves", "cățel", "căței", "m"),
        Noun("pod", "pods", "păstaie", "păstăi", "f"),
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
        # Nuts
        Noun("walnut", "walnuts", "nucă", "nuci", "f"),
        Noun("hazelnut", "hazelnuts", "alună", "alune", "f"),
        Noun("almond", "almonds", "migdală", "migdale", "f"),
        # Baked
        Noun("pretzel", "pretzels", "covrig", "covrigi", "m"),
        Noun("doughnut", "doughnuts", "gogoașă", "gogoși", "f"),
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


# A portion of a food: its label; and, where USDA's words cannot be guessed
# from the label, those words; and how many of the label they hold, if several
Spec = str | tuple[str, str] | tuple[str, str, float]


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


def portion(spec: Spec, usda: UsdaPortions) -> dict:
    """One portion, as in the catalog files, from a food's USDA portions."""
    label, words, holds = (spec, None, 1) if isinstance(spec, str) else (*spec, 1)[:3]
    words = words or usda_words(label, usda)
    basis = words if holds == 1 else f"{words} / {holds:g}"
    return {
        **names(label),
        "grams": round(usda[words] / holds, 1),
        "basis": f"USDA: {basis}",
    }


# fdc_id -> its portions, the usual one first. A food not here has none:
# USDA gives it no weight people count in (minced meat, a whole roast)
PORTIONS: dict[str, tuple[Spec, ...]] = {
    # Meat, fish, eggs
    "171077": ("piece",),
    "171477": (("breast half", "breast, bone and skin removed", 2),),
    "173627": (("thigh", "thigh without skin"),),
    "171060": ("liver",),
    "168230": (
        (
            "chop",
            "chop, excluding refuse (yield from 1 raw chop, with refuse, "
            "weighing 151 g)",
        ),
    ),
    "168277": (("slice", "slice raw"),),
    "171952": ("fillet",),
    "173717": ("fillet",),
    "171986": ("can",),
    "175119": ("fillet",),
    "175116": ("fillet",),
    # USDA's large egg, 50 g without the shell, is about the EU's M
    "171287": (("egg", "large"), "small egg", "extra large egg"),
    "172183": (("egg white", "large"),),
    "173424": (("egg", "large"),),
    # Dairy
    "171265": ("cup", "tablespoon"),
    "171267": ("cup",),
    "170872": ("cup",),
    "171269": ("cup",),
    "170874": ("cup",),
    "171284": (("pot", "container (6 oz)"), "cup"),
    "170894": (("pot", "container"),),
    "171257": ("tablespoon", "cup"),
    "172182": ("cup",),
    "172179": (("cup", "cup, small curd (not packed)"),),
    "173420": (("piece", "wedge (1.33 oz)"),),
    "170845": (("slice", "slices"),),
    "170851": ("cup",),
    "173418": ("tablespoon",),
    "173430": (("pat", 'pat (1" sq, 1/3" high)'), "tablespoon"),
    # Fats
    "171025": ("tablespoon", "teaspoon"),
    "171413": ("tablespoon", "teaspoon"),
    "171401": ("tablespoon",),
    # Grains and starches
    "168929": ("cup",),
    "169697": ("cup",),
    "169761": ("cup",),
    "168893": ("cup",),
    "168933": ("cup",),
    "174924": ("slice", ("thin slice", "slice, thin")),
    "172688": ("slice",),
    "172684": (("slice", "slice, regular"), ("thin slice", "slice, thin")),
    "169756": ("cup",),
    "169757": ("cup",),
    "169703": ("cup",),
    "169704": ("cup",),
    "173904": ("cup",),
    "168928": (("cup", "cup penne"),),
    "170685": ("cup",),
    "170686": ("cup",),
    "170688": ("cup",),
    "169699": ("cup",),
    "168874": ("cup",),
    "168917": ("cup",),
    "170026": (
        ("medium potato", 'Potato medium (2-1/4" to 3-1/4" dia)'),
        ("small potato", 'Potato small (1-3/4" to 2-1/2" dia)'),
        ("large potato", 'Potato large (3" to 4-1/4" dia)'),
    ),
    "170440": ("medium potato", "small potato", "large potato"),
    "168482": (("sweet potato", 'sweetpotato, 5" long'),),
    # Legumes
    "175202": ("cup", "tablespoon"),
    "175203": ("cup", "tablespoon"),
    "173744": ("cup", "tablespoon"),
    "175194": ("cup", "tablespoon"),
    "172420": ("cup", "tablespoon"),
    "172421": ("cup", "tablespoon"),
    "173756": ("cup", "tablespoon"),
    "173757": ("cup",),
    "170419": ("cup",),
    "169961": (("pod", 'beans (4" long)'),),
    # Vegetables
    "169975": (
        ("leaf", "leaf, medium"),
        ("medium head", 'head, medium (about 5-3/4" dia)'),
    ),
    "169977": ("leaf", ("medium head", 'head, medium (about 5" dia)')),
    "169279": ("cup",),
    "170457": (
        ("medium tomato", 'medium whole (2-3/5" dia)'),
        ("small tomato", 'small whole (2-2/5" dia)'),
        ("large tomato", 'large whole (3" dia)'),
        ("cherry tomato", "cherry"),
        ("slice", 'slice, medium (1/4" thick)'),
    ),
    "168409": ("cucumber",),
    "168558": ("large pickle", "slice"),
    "170108": ("medium pepper", "small pepper", "large pepper"),
    "170427": ("medium pepper", "small pepper", "large pepper"),
    "170000": (
        "medium onion",
        "small onion",
        "large onion",
        ("slice", 'slice, medium (1/8" thick)'),
    ),
    "169230": ("clove", "teaspoon"),
    "170393": ("medium carrot", "small carrot", "large carrot"),
    "169145": ("beet",),
    "169228": (("eggplant", "eggplant, unpeeled (approx 1-1/4 lb)"),),
    "169291": ("medium zucchini", "small zucchini", "large zucchini"),
    "168462": (("cup", "cup"), "leaf"),
    "169249": (("leaf", "leaf outer"), "head"),
    "169986": (
        ("floret", "floweret"),
        ("medium head", 'head medium (5-6" dia.)'),
    ),
    "170379": ("spear",),
    "169251": ("medium mushroom", "small mushroom", "large mushroom"),
    "169246": ("leek",),
    "169276": ("medium radish", "small radish", "large radish"),
    "169998": (
        ("medium ear", 'ear, medium (6-3/4" to 7-1/2" long) yields'),
        ("large ear", 'ear, large (7-3/4" to 9" long) yields'),
    ),
    "170416": ("tablespoon", ("sprig", "sprigs")),
    "172233": (("sprig", "sprigs"),),
    "170459": ("tablespoon",),
    "170460": ("cup",),
    "173472": ("teaspoon", "tablespoon"),
    # Fruit
    "171688": ("medium apple", "small apple", "large apple"),
    "169118": ("medium pear", "small pear", "large pear"),
    "169949": (("plum", 'fruit (2-1/8" dia)'),),
    "168162": (("prune", "prune, pitted"),),
    "173954": (("cup", "cup, without pits"),),
    "171719": ("cherry", ("cup", "cup, without pits")),
    "171697": ("apricot",),
    "169928": ("medium peach", "small peach", "large peach"),
    "174683": ("cup", ("grape", "grapes")),
    "167762": (
        ("cup", "cup, whole"),
        "medium strawberry",
        "large strawberry",
    ),
    "167755": ("cup",),
    "171711": ("cup",),
    "167765": (("slice", "wedge (approx 1/16 of melon)"), ("cup", "cup, diced")),
    "169092": (
        ("slice", "wedge, medium (1/8 of medium melon)"),
        ("cup", "cup, diced"),
    ),
    "168163": (("quince", "fruit without refuse"),),
    "173944": ("medium banana", "small banana", "large banana"),
    "169097": (
        ("medium orange", 'fruit (2-5/8" dia)'),
        "small orange",
        "large orange",
    ),
    "167746": (
        ("lemon", 'fruit (2-1/8" dia)'),
        ("slice", 'wedge or slice (1/8 of one 2-1/8" dia lemon)'),
    ),
    "168164": ("cup",),
    # Nuts and seeds
    "170187": (("walnut", "oz (14 halves)", 7), ("cup", "cup shelled (50 halves)")),
    "170581": (("hazelnut", "nuts"), ("cup", "cup, whole")),
    "170567": ("almond", ("cup", "cup, whole")),
    "170562": ("cup",),
    "170556": ("cup",),
    "172470": ("tablespoon",),
    # Sweet
    "169640": ("tablespoon",),
    "169655": ("teaspoon", ("cube", "serving 1 cube"), "cup"),
    "170273": ("bar",),
}
