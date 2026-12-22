"""Rebuild app/catalog_data/*.json from the sources: the record of how the
catalog files were made, and the place to change the selection.

Not run by CI or in the image: the JSON files are committed and reviewed.

    curl -LO https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
    # sha256 b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0
    unzip FoodData_Central_sr_legacy_food_csv_2018-04.zip
    curl -L -o exercises.json https://raw.githubusercontent.com/yuhonas/free-exercise-db/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/dist/exercises.json
    python3 -I scripts/build_catalog_data.py \
        FoodData_Central_sr_legacy_food_csv_2018-04 exercises.json app/catalog_data

Foods: a Romanian name only where the USDA food is the same food. Values
per 100 g: energy in kcal (nutrient 208), protein (203), carbohydrate by
difference (205), total fat (204). Every value must pass a user food's
bounds (app/schemas.py FoodIn), e.g. lard (171401) at 902 kcal. Portions
come from the same dataset (scripts/portions.py).

Exercises: names and labels only; free-exercise-db's instructions and
images are not imported (their origin is not stated), only image paths. The
Romanian names, the synonyms and the corrected muscles are ours.
"""

import csv
import json
import sys
from pathlib import Path

try:
    from scripts.portions import PORTIONS, portion, read_usda_portions
except ModuleNotFoundError:  # run as a script from backend/
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from scripts.portions import PORTIONS, portion, read_usda_portions

# USDA nutrient ids in nutrient.csv (not the old SR numbers)
NUTRIENTS = {"1008": "kcal", "1003": "protein", "1005": "carbs", "1004": "fat"}


def read_usda(directory: Path) -> dict[str, dict]:
    """fdc_id -> description and the four nutrients, from the SR Legacy CSVs."""
    foods: dict[str, dict] = {}
    with open(directory / "food.csv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            foods[row["fdc_id"]] = {"description": row["description"]}
    with open(directory / "food_nutrient.csv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            key = NUTRIENTS.get(row["nutrient_id"])
            if key and row["fdc_id"] in foods:
                foods[row["fdc_id"]][key] = float(row["amount"])
    return foods


# fdc_id, English name, Romanian name
FOODS = [
    # Meat, fish, eggs
    ("171077", "Chicken breast, skinless, raw", "Piept de pui fără piele, crud"),
    ("171477", "Chicken breast, roasted", "Piept de pui la cuptor"),
    (
        "173627",
        "Chicken thigh, skinless, raw",
        "Pulpă superioară de pui fără piele, crudă",
    ),
    ("171060", "Chicken liver, raw", "Ficat de pui, crud"),
    ("171098", "Turkey breast, raw", "Piept de curcan, crud"),
    ("168230", "Pork loin, lean, raw", "Cotlet de porc, slab, crud"),
    ("168249", "Pork tenderloin, lean, raw", "Mușchiuleț de porc, crud"),
    ("167845", "Pork shoulder, lean, raw", "Spată de porc, slabă, crudă"),
    ("167902", "Pork, ground, raw", "Carne tocată de porc, crudă"),
    ("167812", "Pork belly, raw", "Piept de porc, crud"),
    ("167811", "Pork backfat, fresh, raw", "Slănină crudă, nesărată"),
    ("168277", "Bacon, cured, raw", "Bacon afumat, crud"),
    ("174030", "Beef, ground, 90% lean, raw", "Carne tocată de vită, 90% slabă, crudă"),
    ("174036", "Beef, ground, 80% lean, raw", "Carne tocată de vită, 80% slabă, crudă"),
    ("173125", "Beef round, lean, raw", "Pulpă de vită, slabă, crudă"),
    ("169451", "Beef liver, raw", "Ficat de vită, crud"),
    ("170599", "Beef tripe, raw", "Burtă de vită, crudă"),
    ("171952", "Carp, raw", "Crap, crud"),
    ("173717", "Rainbow trout, farmed, raw", "Păstrăv curcubeu de crescătorie, crud"),
    (
        "175167",
        "Atlantic salmon, farmed, raw",
        "Somon de Atlantic de crescătorie, crud",
    ),
    ("171986", "Tuna, light, canned in water, drained", "Ton în apă, conservă, scurs"),
    ("175119", "Atlantic mackerel, raw", "Macrou, crud"),
    ("175116", "Atlantic herring, raw", "Hering, crud"),
    ("171287", "Egg, whole, raw", "Ou întreg, crud"),
    ("172183", "Egg white, raw", "Albuș de ou, crud"),
    ("173424", "Egg, whole, hard-boiled", "Ou fiert tare"),
    # Dairy
    ("171265", "Milk, whole, 3.25% fat", "Lapte integral, 3,25% grăsime"),
    ("171267", "Milk, 2% fat", "Lapte, 2% grăsime"),
    ("170872", "Milk, 1% fat", "Lapte, 1% grăsime"),
    ("171269", "Milk, skim", "Lapte degresat"),
    ("170874", "Buttermilk, cultured, low-fat", "Lapte bătut, slab"),
    ("171284", "Yogurt, plain, whole milk", "Iaurt simplu, din lapte integral"),
    ("171304", "Greek yogurt, plain, whole milk", "Iaurt grecesc simplu, integral"),
    ("170894", "Greek yogurt, plain, nonfat", "Iaurt grecesc simplu, degresat"),
    ("171257", "Sour cream, about 19% fat", "Smântână, circa 19% grăsime"),
    ("172182", "Cottage cheese, 2% fat", "Brânză cottage, 2% grăsime"),
    ("172179", "Cottage cheese, about 4% fat", "Brânză cottage, circa 4% grăsime"),
    ("173420", "Feta cheese", "Brânză feta"),
    ("170845", "Mozzarella, whole milk", "Mozzarella, din lapte integral"),
    ("170848", "Parmesan", "Parmezan"),
    ("170851", "Ricotta, whole milk", "Ricotta, din lapte integral"),
    ("173418", "Cream cheese", "Cremă de brânză"),
    ("173430", "Butter, unsalted", "Unt nesărat"),
    # Fats
    ("171025", "Sunflower oil", "Ulei de floarea-soarelui"),
    ("171413", "Olive oil", "Ulei de măsline"),
    ("171401", "Lard", "Untură de porc"),
    # Grains and starches
    ("168929", "Cornmeal, degermed, yellow", "Mălai"),
    ("169697", "Cornmeal, whole-grain, yellow", "Mălai integral"),
    ("169761", "Wheat flour, white, all-purpose", "Făină albă de grâu"),
    ("168893", "Wheat flour, whole-grain", "Făină integrală de grâu"),
    ("168933", "Semolina", "Griș"),
    ("174924", "Bread, white", "Pâine albă"),
    ("172688", "Bread, whole-wheat", "Pâine integrală"),
    ("172684", "Bread, rye", "Pâine de secară"),
    ("169756", "Rice, white, long-grain, raw", "Orez alb cu bob lung, crud"),
    ("169757", "Rice, white, long-grain, cooked", "Orez alb cu bob lung, fiert"),
    ("169703", "Rice, brown, long-grain, raw", "Orez brun, crud"),
    ("169704", "Rice, brown, long-grain, cooked", "Orez brun, fiert"),
    ("173904", "Oats, rolled, dry", "Fulgi de ovăz"),
    ("168927", "Pasta, dry", "Paste făinoase, crude"),
    ("168928", "Pasta, cooked", "Paste făinoase, fierte"),
    ("170685", "Buckwheat groats, roasted, dry", "Hrișcă, crudă"),
    ("170686", "Buckwheat groats, roasted, cooked", "Hrișcă, fiartă"),
    ("170688", "Bulgur, dry", "Bulgur, crud"),
    ("169699", "Couscous, dry", "Cuscus, crud"),
    ("168874", "Quinoa, raw", "Quinoa, crudă"),
    ("168917", "Quinoa, cooked", "Quinoa, fiartă"),
    ("170026", "Potatoes, with skin, raw", "Cartofi cu coajă, cruzi"),
    ("170440", "Potatoes, boiled, without skin", "Cartofi fierți, fără coajă"),
    ("168482", "Sweet potato, raw", "Cartof dulce, crud"),
    # Legumes
    ("175202", "White beans, dry", "Fasole albă boabe, uscată"),
    ("175203", "White beans, boiled", "Fasole albă boabe, fiartă"),
    ("173744", "Red kidney beans, dry", "Fasole roșie boabe, uscată"),
    ("175194", "Red kidney beans, boiled", "Fasole roșie boabe, fiartă"),
    ("172420", "Lentils, dry", "Linte, uscată"),
    ("172421", "Lentils, boiled", "Linte, fiartă"),
    ("173756", "Chickpeas, dry", "Năut, uscat"),
    ("173757", "Chickpeas, boiled", "Năut, fiert"),
    ("170419", "Green peas, raw", "Mazăre verde, crudă"),
    ("169961", "Green beans, raw", "Fasole verde, crudă"),
    # Vegetables
    ("169975", "Cabbage, raw", "Varză albă, crudă"),
    ("169977", "Red cabbage, raw", "Varză roșie, crudă"),
    ("169279", "Sauerkraut", "Varză murată"),
    ("170457", "Tomatoes, raw", "Roșii, crude"),
    ("168409", "Cucumber, with peel, raw", "Castravete cu coajă, crud"),
    ("168558", "Pickled cucumbers", "Castraveți murați"),
    ("170108", "Red bell pepper, raw", "Ardei gras roșu, crud"),
    ("170427", "Green bell pepper, raw", "Ardei gras verde, crud"),
    ("170000", "Onions, raw", "Ceapă, crudă"),
    ("169230", "Garlic, raw", "Usturoi, crud"),
    ("170393", "Carrots, raw", "Morcovi, cruzi"),
    ("169145", "Beets, raw", "Sfeclă roșie, crudă"),
    ("169228", "Eggplant, raw", "Vinete, crude"),
    ("169291", "Zucchini, raw", "Dovlecel, crud"),
    ("168448", "Pumpkin, raw", "Dovleac, crud"),
    ("168462", "Spinach, raw", "Spanac, crud"),
    ("169249", "Lettuce, green leaf, raw", "Salată verde, crudă"),
    ("169986", "Cauliflower, raw", "Conopidă, crudă"),
    ("170379", "Broccoli, raw", "Broccoli, crud"),
    ("169251", "White mushrooms, raw", "Ciuperci champignon, crude"),
    ("170400", "Celery root, raw", "Țelină rădăcină, crudă"),
    ("170417", "Parsnips, raw", "Păstârnac, crud"),
    ("169246", "Leeks, raw", "Praz, crud"),
    ("169276", "Radishes, raw", "Ridichi, crude"),
    ("169998", "Sweet corn, raw", "Porumb dulce, crud"),
    ("170416", "Parsley, fresh", "Pătrunjel verde"),
    ("172233", "Dill, fresh", "Mărar verde"),
    ("170459", "Tomato paste", "Pastă de tomate"),
    ("170460", "Tomato puree", "Piure de roșii"),
    ("173472", "Horseradish, prepared", "Hrean preparat"),
    # Fruit
    ("171688", "Apples, with skin", "Mere cu coajă"),
    ("169118", "Pears", "Pere"),
    ("169949", "Plums", "Prune"),
    ("168162", "Prunes, dried", "Prune uscate"),
    ("173954", "Sour cherries", "Vișine"),
    ("171719", "Sweet cherries", "Cireșe"),
    ("171697", "Apricots", "Caise"),
    ("169928", "Peaches", "Piersici"),
    ("174683", "Grapes", "Struguri"),
    ("167762", "Strawberries", "Căpșuni"),
    ("167755", "Raspberries", "Zmeură"),
    ("171711", "Blueberries", "Afine"),
    ("167765", "Watermelon", "Pepene roșu"),
    ("169092", "Cantaloupe melon", "Pepene galben cantalup"),
    ("168163", "Quinces", "Gutui"),
    ("173944", "Bananas", "Banane"),
    ("169097", "Oranges", "Portocale"),
    ("167746", "Lemons, without peel", "Lămâi, fără coajă"),
    ("168164", "Raisins, golden", "Stafide aurii"),
    # Nuts and seeds
    ("170187", "Walnuts", "Nuci"),
    ("170581", "Hazelnuts", "Alune de pădure"),
    ("170567", "Almonds", "Migdale"),
    ("170562", "Sunflower seeds, hulled", "Semințe de floarea-soarelui decojite"),
    ("170556", "Pumpkin seeds, hulled", "Semințe de dovleac decojite"),
    ("172470", "Peanut butter, smooth, unsalted", "Unt de arahide, fin, nesărat"),
    # Sweet
    ("169640", "Honey", "Miere"),
    ("169655", "Sugar", "Zahăr"),
    ("170273", "Dark chocolate, 70-85% cocoa", "Ciocolată neagră, 70-85% cacao"),
]

# free-exercise-db id, Romanian name
EXERCISES = [
    # Chest
    ("Barbell_Bench_Press_-_Medium_Grip", "Împins la piept cu bara"),
    ("Dumbbell_Bench_Press", "Împins la piept cu gantere"),
    ("Barbell_Incline_Bench_Press_-_Medium_Grip", "Împins înclinat cu bara"),
    ("Incline_Dumbbell_Press", "Împins înclinat cu gantere"),
    ("Decline_Barbell_Bench_Press", "Împins declinat cu bara"),
    ("Close-Grip_Barbell_Bench_Press", "Împins cu bara, priză îngustă"),
    ("Machine_Bench_Press", "Împins la piept la aparat"),
    ("Dumbbell_Flyes", "Fluturări cu gantere"),
    ("Cable_Crossover", "Fluturări la scripete"),
    ("Butterfly", "Fluturări la aparat"),
    ("Pushups", "Flotări"),
    ("Dips_-_Chest_Version", "Flotări la paralele, pentru piept"),
    # Legs
    ("Barbell_Squat", "Genuflexiuni cu bara"),
    ("Front_Barbell_Squat", "Genuflexiuni frontale cu bara"),
    ("Goblet_Squat", "Genuflexiuni goblet"),
    ("Hack_Squat", "Genuflexiuni la aparatul hack"),
    ("Smith_Machine_Squat", "Genuflexiuni la aparatul Smith"),
    ("Leg_Press", "Presă pentru picioare"),
    ("Leg_Extensions", "Extensii pentru cvadricepși la aparat"),
    ("Lying_Leg_Curls", "Flexii pentru femurali, culcat"),
    ("Seated_Leg_Curl", "Flexii pentru femurali, șezând"),
    ("Barbell_Lunge", "Fandări cu bara"),
    ("Dumbbell_Lunges", "Fandări cu gantere"),
    ("Bodyweight_Walking_Lunge", "Fandări din mers"),
    ("Split_Squat_with_Dumbbells", "Genuflexiuni fandate cu gantere"),
    ("Barbell_Hip_Thrust", "Hip thrust cu bara"),
    ("Barbell_Glute_Bridge", "Pod pentru fesieri cu bara"),
    ("Standing_Calf_Raises", "Ridicări pe vârfuri, din picioare"),
    ("Seated_Calf_Raise", "Ridicări pe vârfuri, șezând"),
    # Hinge
    ("Barbell_Deadlift", "Îndreptări cu bara"),
    ("Romanian_Deadlift", "Îndreptări românești"),
    ("Sumo_Deadlift", "Îndreptări sumo"),
    ("Stiff-Legged_Barbell_Deadlift", "Îndreptări cu genunchii întinși"),
    ("Trap_Bar_Deadlift", "Îndreptări cu bara hexagonală"),
    ("Good_Morning", "Good morning cu bara"),
    ("Hyperextensions_Back_Extensions", "Hiperextensii"),
    # Back
    ("Pullups", "Tracțiuni"),
    ("Chin-Up", "Tracțiuni cu priză supinată"),
    ("Wide-Grip_Lat_Pulldown", "Tras la helcometru, priză largă"),
    ("Close-Grip_Front_Lat_Pulldown", "Tras la helcometru, priză îngustă"),
    ("Bent_Over_Barbell_Row", "Ramat cu bara"),
    ("One-Arm_Dumbbell_Row", "Ramat cu o ganteră"),
    ("Seated_Cable_Rows", "Ramat la scripete, șezând"),
    ("T-Bar_Row_with_Handle", "Ramat la bara T"),
    ("Inverted_Row", "Ramat inversat"),
    ("Straight-Arm_Dumbbell_Pullover", "Pullover cu ganteră"),
    ("Barbell_Shrug", "Ridicări din umeri cu bara"),
    ("Dumbbell_Shrug", "Ridicări din umeri cu gantere"),
    # Shoulders
    ("Standing_Military_Press", "Împins deasupra capului cu bara, din picioare"),
    ("Dumbbell_Shoulder_Press", "Împins deasupra capului cu gantere"),
    ("Arnold_Dumbbell_Press", "Împins Arnold cu gantere"),
    ("Machine_Shoulder_Military_Press", "Împins pentru umeri la aparat"),
    ("Side_Lateral_Raise", "Ridicări laterale cu gantere"),
    ("Cable_Seated_Lateral_Raise", "Ridicări laterale la scripete"),
    ("Reverse_Flyes", "Fluturări inverse cu gantere"),
    ("Cable_Rear_Delt_Fly", "Fluturări inverse la scripete"),
    ("Face_Pull", "Face pull la scripete"),
    ("Standing_Dumbbell_Upright_Row", "Ramat vertical cu gantere"),
    # Arms
    ("Barbell_Curl", "Flexii pentru biceps cu bara"),
    ("Dumbbell_Bicep_Curl", "Flexii pentru biceps cu gantere"),
    ("Hammer_Curls", "Flexii ciocan cu gantere"),
    ("Preacher_Curl", "Flexii pentru biceps la banca Scott"),
    ("Incline_Dumbbell_Curl", "Flexii pentru biceps pe banca înclinată"),
    ("Concentration_Curls", "Flexii concentrate"),
    ("Triceps_Pushdown", "Extensii pentru triceps la scripete"),
    (
        "Triceps_Pushdown_-_Rope_Attachment",
        "Extensii pentru triceps la scripete, cu frânghie",
    ),
    ("EZ-Bar_Skullcrusher", "Extensii franceze cu bara EZ"),
    ("Seated_Triceps_Press", "Extensii pentru triceps deasupra capului, șezând"),
    ("Dips_-_Triceps_Version", "Flotări la paralele, pentru triceps"),
    ("Bench_Dips", "Flotări la bancă, pentru triceps"),
    # Core
    ("Plank", "Planșă"),
    ("Crunches", "Abdomene scurte"),
    ("Cable_Crunch", "Abdomene la scripete"),
    ("Sit-Up", "Ridicări de trunchi"),
    ("Hanging_Leg_Raise", "Ridicări de picioare din atârnat"),
    ("Russian_Twist", "Răsuciri rusești"),
    ("Ab_Roller", "Roata pentru abdomen"),
    ("Mountain_Climbers", "Cățărătorul"),
    # Full body and conditioning
    ("Power_Clean", "Power clean"),
    ("One-Arm_Kettlebell_Swings", "Balansări cu kettlebell, cu o mână"),
    ("Farmers_Walk", "Mersul fermierului"),
    ("Front_Box_Jump", "Sărituri pe ladă"),
    ("Running_Treadmill", "Alergare pe bandă"),
    ("Walking_Treadmill", "Mers pe bandă"),
    ("Bicycling_Stationary", "Bicicletă staționară"),
    ("Elliptical_Trainer", "Bicicletă eliptică"),
    ("Rowing_Stationary", "Canotaj la aparat"),
    ("Stairmaster", "Urcat scări la aparat"),
]

# free-exercise-db id, English name as lifters say it, Romanian name. The
# source names many of these its own way ("Leverage Iso Row"). Apart from the
# list above, whose names users have already copied and which stay as they are.
MORE_EXERCISES = [
    # Chest
    (
        "Smith_Machine_Bench_Press",
        "Smith Machine Bench Press",
        "Împins la piept la aparatul Smith",
    ),
    (
        "Smith_Machine_Incline_Bench_Press",
        "Smith Machine Incline Bench Press",
        "Împins înclinat la aparatul Smith",
    ),
    (
        "Smith_Machine_Decline_Press",
        "Smith Machine Decline Bench Press",
        "Împins declinat la aparatul Smith",
    ),
    (
        "Decline_Dumbbell_Bench_Press",
        "Decline Dumbbell Bench Press",
        "Împins declinat cu gantere",
    ),
    (
        "Dumbbell_Bench_Press_with_Neutral_Grip",
        "Neutral-Grip Dumbbell Bench Press",
        "Împins la piept cu gantere, priză neutră",
    ),
    (
        "One_Arm_Dumbbell_Bench_Press",
        "One-Arm Dumbbell Bench Press",
        "Împins la piept cu o ganteră",
    ),
    (
        "Wide-Grip_Barbell_Bench_Press",
        "Wide-Grip Barbell Bench Press",
        "Împins la piept cu bara, priză largă",
    ),
    (
        "Leverage_Chest_Press",
        "Plate-Loaded Chest Press",
        "Împins la piept la aparat cu discuri",
    ),
    (
        "Leverage_Incline_Chest_Press",
        "Plate-Loaded Incline Chest Press",
        "Împins înclinat la aparat cu discuri",
    ),
    (
        "Leverage_Decline_Chest_Press",
        "Plate-Loaded Decline Chest Press",
        "Împins declinat la aparat cu discuri",
    ),
    ("Cable_Chest_Press", "Cable Chest Press", "Împins la piept la scripete"),
    (
        "Bench_Press_-_With_Bands",
        "Band Bench Press",
        "Împins la piept cu bandă elastică",
    ),
    (
        "Incline_Dumbbell_Flyes",
        "Incline Dumbbell Fly",
        "Fluturări înclinate cu gantere",
    ),
    (
        "Decline_Dumbbell_Flyes",
        "Decline Dumbbell Fly",
        "Fluturări declinate cu gantere",
    ),
    (
        "Flat_Bench_Cable_Flyes",
        "Flat Bench Cable Fly",
        "Fluturări la scripete, pe bancă",
    ),
    ("Incline_Cable_Flye", "Incline Cable Fly", "Fluturări înclinate la scripete"),
    (
        "Low_Cable_Crossover",
        "Low-to-High Cable Fly",
        "Fluturări la scripete, de jos în sus",
    ),
    (
        "Single-Arm_Cable_Crossover",
        "Single-Arm Cable Fly",
        "Fluturări la scripete, cu o mână",
    ),
    ("Cross_Over_-_With_Bands", "Band Chest Fly", "Fluturări cu bandă elastică"),
    ("Incline_Push-Up", "Incline Push-Up", "Flotări cu mâinile pe bancă"),
    ("Decline_Push-Up", "Decline Push-Up", "Flotări cu picioarele pe bancă"),
    ("Push-Up_Wide", "Wide Push-Up", "Flotări cu mâinile depărtate"),
    ("Suspended_Push-Up", "TRX Push-Up", "Flotări la TRX"),
    ("Plyo_Push-up", "Plyometric Push-Up", "Flotări pliometrice"),
    ("Single-Arm_Push-Up", "One-Arm Push-Up", "Flotări într-o mână"),
    # Quadriceps
    ("Bodyweight_Squat", "Bodyweight Squat", "Genuflexiuni fără greutate"),
    ("Dumbbell_Squat", "Dumbbell Squat", "Genuflexiuni cu gantere"),
    ("Box_Squat", "Barbell Box Squat", "Genuflexiuni cu bara, pe ladă"),
    ("Zercher_Squats", "Zercher Squat", "Genuflexiuni Zercher"),
    ("Overhead_Squat", "Overhead Squat", "Genuflexiuni cu bara deasupra capului"),
    (
        "Wide_Stance_Barbell_Squat",
        "Wide-Stance Barbell Squat",
        "Genuflexiuni cu bara, picioarele depărtate",
    ),
    ("Barbell_Hack_Squat", "Barbell Hack Squat", "Genuflexiuni hack cu bara"),
    ("Plie_Dumbbell_Squat", "Dumbbell Sumo Squat", "Genuflexiuni sumo cu ganteră"),
    (
        "Front_Squats_With_Two_Kettlebells",
        "Double Kettlebell Front Squat",
        "Genuflexiuni frontale cu două kettlebell-uri",
    ),
    (
        "Kettlebell_Pistol_Squat",
        "Kettlebell Pistol Squat",
        "Genuflexiuni pistol cu kettlebell",
    ),
    ("Freehand_Jump_Squat", "Jump Squat", "Genuflexiuni cu săritură"),
    ("Squats_-_With_Bands", "Band Squat", "Genuflexiuni cu bandă elastică"),
    ("Weighted_Squat", "Belt Squat", "Genuflexiuni cu greutate la centură"),
    ("Weighted_Sissy_Squat", "Weighted Sissy Squat", "Genuflexiuni sissy cu disc"),
    (
        "One_Leg_Barbell_Squat",
        "Barbell Bulgarian Split Squat",
        "Genuflexiuni bulgărești cu bara",
    ),
    (
        "Smith_Single-Leg_Split_Squat",
        "Smith Machine Bulgarian Split Squat",
        "Genuflexiuni bulgărești la aparatul Smith",
    ),
    ("Dumbbell_Rear_Lunge", "Dumbbell Reverse Lunge", "Fandări în spate cu gantere"),
    ("Barbell_Walking_Lunge", "Barbell Walking Lunge", "Fandări din mers cu bara"),
    ("Split_Jump", "Jump Lunge", "Fandări cu săritură"),
    ("Barbell_Step_Ups", "Barbell Step-Up", "Urcări pe bancă cu bara"),
    ("Dumbbell_Step_Ups", "Dumbbell Step-Up", "Urcări pe bancă cu gantere"),
    (
        "Narrow_Stance_Leg_Press",
        "Narrow-Stance Leg Press",
        "Presă pentru picioare, tălpile apropiate",
    ),
    (
        "Single-Leg_Leg_Extension",
        "Single-Leg Extension",
        "Extensii pentru cvadricepși, cu un picior",
    ),
    # Hamstrings and glutes
    ("Standing_Leg_Curl", "Standing Leg Curl", "Flexii pentru femurali, din picioare"),
    ("Ball_Leg_Curl", "Swiss Ball Leg Curl", "Flexii pentru femurali pe minge"),
    (
        "Seated_Band_Hamstring_Curl",
        "Band Leg Curl",
        "Flexii pentru femurali cu bandă elastică",
    ),
    (
        "Floor_Glute-Ham_Raise",
        "Nordic Hamstring Curl",
        "Flexii nordice pentru femurali",
    ),
    ("Glute_Ham_Raise", "Glute-Ham Raise", "Glute-ham raise la aparat"),
    (
        "Stiff-Legged_Dumbbell_Deadlift",
        "Dumbbell Stiff-Legged Deadlift",
        "Îndreptări cu genunchii întinși, cu gantere",
    ),
    (
        "Smith_Machine_Stiff-Legged_Deadlift",
        "Smith Machine Stiff-Legged Deadlift",
        "Îndreptări cu genunchii întinși, la aparatul Smith",
    ),
    (
        "Kettlebell_One-Legged_Deadlift",
        "Single-Leg Kettlebell Deadlift",
        "Îndreptări într-un picior cu kettlebell",
    ),
    (
        "Romanian_Deadlift_from_Deficit",
        "Deficit Romanian Deadlift",
        "Îndreptări românești din deficit",
    ),
    ("Band_Good_Morning", "Band Good Morning", "Good morning cu bandă elastică"),
    ("Vertical_Swing", "Dumbbell Swing", "Balansări cu ganteră"),
    ("Butt_Lift_Bridge", "Glute Bridge", "Pod pentru fesieri"),
    (
        "Single_Leg_Glute_Bridge",
        "Single-Leg Glute Bridge",
        "Pod pentru fesieri, într-un picior",
    ),
    ("Hip_Lift_with_Band", "Band Glute Bridge", "Pod pentru fesieri cu bandă elastică"),
    (
        "Glute_Kickback",
        "Bodyweight Glute Kickback",
        "Kickback pentru fesieri, din genunchi",
    ),
    (
        "One-Legged_Cable_Kickback",
        "Cable Glute Kickback",
        "Kickback pentru fesieri la scripete",
    ),
    (
        "Hip_Extension_with_Bands",
        "Band Glute Kickback",
        "Kickback pentru fesieri cu bandă elastică",
    ),
    ("Pull_Through", "Cable Pull-Through", "Pull-through la scripete"),
    (
        "Step-up_with_Knee_Raise",
        "Step-Up with Knee Raise",
        "Urcări pe bancă cu ridicarea genunchiului",
    ),
    ("Reverse_Hyperextension", "Reverse Hyperextension", "Hiperextensii inverse"),
    # Hips and calves
    ("Thigh_Abductor", "Hip Abduction Machine", "Abducții la aparat"),
    ("Thigh_Adductor", "Hip Adduction Machine", "Aducții la aparat"),
    ("Cable_Hip_Adduction", "Cable Hip Adduction", "Aducții la scripete"),
    ("Band_Hip_Adductions", "Band Hip Adduction", "Aducții cu bandă elastică"),
    ("Monster_Walk", "Band Monster Walk", "Monster walk cu bandă elastică"),
    (
        "Calf_Press_On_The_Leg_Press_Machine",
        "Leg Press Calf Raise",
        "Ridicări pe vârfuri la presă",
    ),
    (
        "Smith_Machine_Calf_Raise",
        "Smith Machine Calf Raise",
        "Ridicări pe vârfuri la aparatul Smith",
    ),
    (
        "Standing_Barbell_Calf_Raise",
        "Standing Barbell Calf Raise",
        "Ridicări pe vârfuri cu bara, din picioare",
    ),
    (
        "Standing_Dumbbell_Calf_Raise",
        "Standing Dumbbell Calf Raise",
        "Ridicări pe vârfuri cu gantere",
    ),
    (
        "Barbell_Seated_Calf_Raise",
        "Seated Barbell Calf Raise",
        "Ridicări pe vârfuri cu bara, șezând",
    ),
    (
        "Donkey_Calf_Raises",
        "Donkey Calf Raise",
        "Ridicări pe vârfuri din aplecat (donkey)",
    ),
    (
        "Calf_Raises_-_With_Bands",
        "Band Calf Raise",
        "Ridicări pe vârfuri cu bandă elastică",
    ),
    # Back
    ("Weighted_Pull_Ups", "Weighted Pull-Up", "Tracțiuni cu greutate"),
    (
        "Band_Assisted_Pull-Up",
        "Band-Assisted Pull-Up",
        "Tracțiuni asistate cu bandă elastică",
    ),
    ("V-Bar_Pullup", "Neutral-Grip Pull-Up", "Tracțiuni cu priză neutră"),
    ("Scapular_Pull-Up", "Scapular Pull-Up", "Tracțiuni scapulare"),
    ("Muscle_Up", "Muscle-Up", "Muscle-up la bară"),
    ("Rope_Climb", "Rope Climb", "Cățărat pe frânghie"),
    (
        "Underhand_Cable_Pulldowns",
        "Underhand Lat Pulldown",
        "Tras la helcometru, priză supinată",
    ),
    ("V-Bar_Pulldown", "V-Bar Lat Pulldown", "Tras la helcometru, cu bara V"),
    ("One_Arm_Lat_Pulldown", "One-Arm Lat Pulldown", "Tras la helcometru, cu o mână"),
    (
        "Wide-Grip_Pulldown_Behind_The_Neck",
        "Behind-the-Neck Lat Pulldown",
        "Tras la helcometru, la ceafă",
    ),
    (
        "Straight-Arm_Pulldown",
        "Straight-Arm Pulldown",
        "Tras la scripete cu brațele întinse",
    ),
    (
        "Rope_Straight-Arm_Pulldown",
        "Rope Straight-Arm Pulldown",
        "Tras la scripete cu brațele întinse, cu frânghie",
    ),
    ("Bent_Over_Two-Dumbbell_Row", "Bent-Over Dumbbell Row", "Ramat cu două gantere"),
    (
        "Dumbbell_Incline_Row",
        "Chest-Supported Dumbbell Row",
        "Ramat cu gantere pe banca înclinată",
    ),
    (
        "Reverse_Grip_Bent-Over_Rows",
        "Underhand Barbell Row",
        "Ramat cu bara, priză supinată",
    ),
    ("Smith_Machine_Bent_Over_Row", "Smith Machine Row", "Ramat la aparatul Smith"),
    ("Lying_Cambered_Barbell_Row", "Seal Row", "Ramat cu bara, culcat pe bancă"),
    (
        "Lying_T-Bar_Row",
        "Chest-Supported T-Bar Row",
        "Ramat la bara T, cu pieptul sprijinit",
    ),
    ("One-Arm_Long_Bar_Row", "One-Arm Landmine Row", "Ramat la landmine, cu o mână"),
    ("Leverage_Iso_Row", "Plate-Loaded Row", "Ramat la aparat cu discuri"),
    ("Leverage_High_Row", "Plate-Loaded High Row", "Ramat de sus la aparat cu discuri"),
    (
        "Seated_One-arm_Cable_Pulley_Rows",
        "One-Arm Seated Cable Row",
        "Ramat la scripete, cu o mână",
    ),
    (
        "One-Arm_Kettlebell_Row",
        "One-Arm Kettlebell Row",
        "Ramat cu kettlebell, cu o mână",
    ),
    ("Suspended_Row", "TRX Row", "Ramat la TRX"),
    ("Alternating_Renegade_Row", "Renegade Row", "Renegade row cu kettlebell-uri"),
    ("Bent-Arm_Barbell_Pullover", "Barbell Pullover", "Pullover cu bara"),
    ("Rack_Pulls", "Rack Pull", "Rack pull cu bara"),
    ("Deficit_Deadlift", "Deficit Deadlift", "Îndreptări din deficit"),
    ("Superman", "Superman", "Superman"),
    (
        "Barbell_Shrug_Behind_The_Back",
        "Behind-the-Back Barbell Shrug",
        "Ridicări din umeri cu bara la spate",
    ),
    ("Cable_Shrugs", "Cable Shrug", "Ridicări din umeri la scripete"),
    ("Leverage_Shrug", "Machine Shrug", "Ridicări din umeri la aparat"),
    # Shoulders
    (
        "Seated_Barbell_Military_Press",
        "Seated Barbell Shoulder Press",
        "Împins deasupra capului cu bara, șezând",
    ),
    (
        "Standing_Barbell_Press_Behind_Neck",
        "Behind-the-Neck Press",
        "Împins de la ceafă cu bara",
    ),
    ("Push_Press", "Push Press", "Push press cu bara"),
    (
        "Standing_Dumbbell_Press",
        "Standing Dumbbell Shoulder Press",
        "Împins deasupra capului cu gantere, din picioare",
    ),
    (
        "Dumbbell_One-Arm_Shoulder_Press",
        "One-Arm Dumbbell Shoulder Press",
        "Împins deasupra capului cu o ganteră",
    ),
    (
        "Smith_Machine_Overhead_Shoulder_Press",
        "Smith Machine Shoulder Press",
        "Împins deasupra capului la aparatul Smith",
    ),
    (
        "Leverage_Shoulder_Press",
        "Plate-Loaded Shoulder Press",
        "Împins pentru umeri la aparat cu discuri",
    ),
    (
        "Cable_Shoulder_Press",
        "Cable Shoulder Press",
        "Împins deasupra capului la scripete",
    ),
    (
        "Two-Arm_Kettlebell_Military_Press",
        "Double Kettlebell Shoulder Press",
        "Împins deasupra capului cu două kettlebell-uri",
    ),
    (
        "Shoulder_Press_-_With_Bands",
        "Band Shoulder Press",
        "Împins deasupra capului cu bandă elastică",
    ),
    (
        "Single-Arm_Linear_Jammer",
        "Single-Arm Landmine Press",
        "Împins la landmine, cu o mână",
    ),
    ("Handstand_Push-Ups", "Handstand Push-Up", "Flotări în stând pe mâini"),
    (
        "Seated_Side_Lateral_Raise",
        "Seated Dumbbell Lateral Raise",
        "Ridicări laterale cu gantere, șezând",
    ),
    (
        "One-Arm_Side_Laterals",
        "One-Arm Dumbbell Lateral Raise",
        "Ridicări laterale cu o ganteră",
    ),
    (
        "Standing_Low-Pulley_Deltoid_Raise",
        "One-Arm Cable Lateral Raise",
        "Ridicări laterale la scripete, cu o mână",
    ),
    (
        "Lateral_Raise_-_With_Bands",
        "Band Lateral Raise",
        "Ridicări laterale cu bandă elastică",
    ),
    ("Front_Dumbbell_Raise", "Dumbbell Front Raise", "Ridicări frontale cu gantere"),
    (
        "Standing_Front_Barbell_Raise_Over_Head",
        "Barbell Front Raise",
        "Ridicări frontale cu bara",
    ),
    ("Front_Cable_Raise", "Cable Front Raise", "Ridicări frontale la scripete"),
    ("Front_Plate_Raise", "Plate Front Raise", "Ridicări frontale cu disc"),
    ("Reverse_Machine_Flyes", "Machine Reverse Fly", "Fluturări inverse la aparat"),
    (
        "Seated_Bent-Over_Rear_Delt_Raise",
        "Seated Bent-Over Reverse Fly",
        "Fluturări inverse cu gantere, șezând",
    ),
    ("Band_Pull_Apart", "Band Pull-Apart", "Depărtări cu bandă elastică (pull-apart)"),
    (
        "Barbell_Rear_Delt_Row",
        "Barbell Rear Delt Row",
        "Ramat cu bara pentru deltoidul posterior",
    ),
    (
        "Cable_Rope_Rear-Delt_Rows",
        "Rope Rear Delt Row",
        "Ramat la scripete pentru deltoidul posterior",
    ),
    ("Upright_Barbell_Row", "Barbell Upright Row", "Ramat vertical cu bara"),
    ("Upright_Cable_Row", "Cable Upright Row", "Ramat vertical la scripete"),
    (
        "Smith_Machine_Upright_Row",
        "Smith Machine Upright Row",
        "Ramat vertical la aparatul Smith",
    ),
    ("External_Rotation", "Dumbbell External Rotation", "Rotație externă cu ganteră"),
    (
        "External_Rotation_with_Cable",
        "Cable External Rotation",
        "Rotație externă la scripete",
    ),
    (
        "External_Rotation_with_Band",
        "Band External Rotation",
        "Rotație externă cu bandă elastică",
    ),
    (
        "Cable_Internal_Rotation",
        "Cable Internal Rotation",
        "Rotație internă la scripete",
    ),
    # Biceps and forearms
    ("EZ-Bar_Curl", "EZ-Bar Curl", "Flexii pentru biceps cu bara EZ"),
    (
        "Close-Grip_Standing_Barbell_Curl",
        "Close-Grip Barbell Curl",
        "Flexii pentru biceps cu bara, priză îngustă",
    ),
    (
        "Wide-Grip_Standing_Barbell_Curl",
        "Wide-Grip Barbell Curl",
        "Flexii pentru biceps cu bara, priză largă",
    ),
    ("Drag_Curl", "Barbell Drag Curl", "Drag curl cu bara"),
    (
        "Dumbbell_Alternate_Bicep_Curl",
        "Alternating Dumbbell Curl",
        "Flexii pentru biceps cu gantere, alternativ",
    ),
    (
        "Seated_Dumbbell_Curl",
        "Seated Dumbbell Curl",
        "Flexii pentru biceps cu gantere, șezând",
    ),
    ("Standing_Biceps_Cable_Curl", "Cable Curl", "Flexii pentru biceps la scripete"),
    (
        "Standing_One-Arm_Cable_Curl",
        "One-Arm Cable Curl",
        "Flexii pentru biceps la scripete, cu o mână",
    ),
    ("High_Cable_Curls", "High Cable Curl", "Flexii pentru biceps la scripete, de sus"),
    ("Machine_Bicep_Curl", "Machine Biceps Curl", "Flexii pentru biceps la aparat"),
    (
        "Machine_Preacher_Curls",
        "Machine Preacher Curl",
        "Flexii pentru biceps la aparatul Scott",
    ),
    (
        "One_Arm_Dumbbell_Preacher_Curl",
        "One-Arm Dumbbell Preacher Curl",
        "Flexii pentru biceps la banca Scott, cu o ganteră",
    ),
    (
        "Cable_Preacher_Curl",
        "Cable Preacher Curl",
        "Flexii pentru biceps la banca Scott, la scripete",
    ),
    ("Spider_Curl", "Spider Curl", "Flexii spider pentru biceps"),
    ("Zottman_Curl", "Zottman Curl", "Flexii Zottman cu gantere"),
    (
        "Alternate_Hammer_Curl",
        "Alternating Hammer Curl",
        "Flexii ciocan cu gantere, alternativ",
    ),
    ("Cross_Body_Hammer_Curl", "Cross-Body Hammer Curl", "Flexii ciocan încrucișate"),
    ("Incline_Hammer_Curls", "Incline Hammer Curl", "Flexii ciocan pe banca înclinată"),
    (
        "Preacher_Hammer_Dumbbell_Curl",
        "Hammer Preacher Curl",
        "Flexii ciocan la banca Scott",
    ),
    (
        "Cable_Hammer_Curls_-_Rope_Attachment",
        "Rope Cable Hammer Curl",
        "Flexii ciocan la scripete, cu frânghie",
    ),
    ("Reverse_Barbell_Curl", "Barbell Reverse Curl", "Flexii inverse cu bara"),
    (
        "Standing_Dumbbell_Reverse_Curl",
        "Dumbbell Reverse Curl",
        "Flexii inverse cu gantere",
    ),
    ("Reverse_Cable_Curl", "Cable Reverse Curl", "Flexii inverse la scripete"),
    (
        "Palms-Up_Barbell_Wrist_Curl_Over_A_Bench",
        "Barbell Wrist Curl",
        "Flexii pentru antebrațe cu bara",
    ),
    (
        "Palms-Down_Wrist_Curl_Over_A_Bench",
        "Barbell Reverse Wrist Curl",
        "Extensii pentru antebrațe cu bara",
    ),
    (
        "Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench",
        "Dumbbell Wrist Curl",
        "Flexii pentru antebrațe cu gantere",
    ),
    (
        "Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench",
        "Dumbbell Reverse Wrist Curl",
        "Extensii pentru antebrațe cu gantere",
    ),
    ("Cable_Wrist_Curl", "Cable Wrist Curl", "Flexii pentru antebrațe la scripete"),
    (
        "Standing_Palms-Up_Barbell_Behind_The_Back_Wrist_Curl",
        "Behind-the-Back Wrist Curl",
        "Flexii pentru antebrațe cu bara la spate",
    ),
    ("Wrist_Roller", "Wrist Roller", "Rola pentru antebrațe"),
    # Triceps
    ("Floor_Press", "Barbell Floor Press", "Împins de pe podea cu bara"),
    ("Dumbbell_Floor_Press", "Dumbbell Floor Press", "Împins de pe podea cu gantere"),
    (
        "Close-Grip_Dumbbell_Press",
        "Close-Grip Dumbbell Press",
        "Împins cu gantere, priză îngustă",
    ),
    (
        "Smith_Machine_Close-Grip_Bench_Press",
        "Smith Machine Close-Grip Bench Press",
        "Împins la aparatul Smith, priză îngustă",
    ),
    ("JM_Press", "JM Press", "JM press cu bara"),
    (
        "Push-Ups_-_Close_Triceps_Position",
        "Close-Grip Push-Up",
        "Flotări cu mâinile apropiate",
    ),
    (
        "Weighted_Bench_Dip",
        "Weighted Bench Dip",
        "Flotări la bancă cu greutate, pentru triceps",
    ),
    ("Dip_Machine", "Dip Machine", "Dips la aparat"),
    ("Ring_Dips", "Ring Dip", "Dips la inele"),
    (
        "Triceps_Pushdown_-_V-Bar_Attachment",
        "V-Bar Triceps Pushdown",
        "Extensii pentru triceps la scripete, cu bara V",
    ),
    (
        "Reverse_Grip_Triceps_Pushdown",
        "Reverse-Grip Triceps Pushdown",
        "Extensii pentru triceps la scripete, priză supinată",
    ),
    (
        "Cable_One_Arm_Tricep_Extension",
        "One-Arm Triceps Pushdown",
        "Extensii pentru triceps la scripete, cu o mână",
    ),
    (
        "Cable_Rope_Overhead_Triceps_Extension",
        "Cable Overhead Triceps Extension",
        "Extensii pentru triceps deasupra capului, la scripete",
    ),
    (
        "Cable_Lying_Triceps_Extension",
        "Lying Cable Triceps Extension",
        "Extensii franceze la scripete",
    ),
    (
        "Lying_Dumbbell_Tricep_Extension",
        "Lying Dumbbell Triceps Extension",
        "Extensii franceze cu gantere",
    ),
    (
        "Incline_Barbell_Triceps_Extension",
        "Incline Barbell Skullcrusher",
        "Extensii franceze pe banca înclinată",
    ),
    (
        "Decline_EZ_Bar_Triceps_Extension",
        "Decline EZ-Bar Skullcrusher",
        "Extensii franceze pe banca declinată",
    ),
    (
        "Standing_Overhead_Barbell_Triceps_Extension",
        "Barbell Overhead Triceps Extension",
        "Extensii pentru triceps deasupra capului, cu bara",
    ),
    (
        "Standing_Dumbbell_Triceps_Extension",
        "Standing Dumbbell Triceps Extension",
        "Extensii pentru triceps deasupra capului, din picioare",
    ),
    (
        "Dumbbell_One-Arm_Triceps_Extension",
        "One-Arm Dumbbell Triceps Extension",
        "Extensii pentru triceps deasupra capului, cu o mână",
    ),
    (
        "Speed_Band_Overhead_Triceps",
        "Band Overhead Triceps Extension",
        "Extensii pentru triceps deasupra capului, cu bandă elastică",
    ),
    (
        "Tricep_Dumbbell_Kickback",
        "Dumbbell Triceps Kickback",
        "Kickback pentru triceps cu gantere",
    ),
    (
        "Machine_Triceps_Extension",
        "Machine Triceps Extension",
        "Extensii pentru triceps la aparat",
    ),
    # Core and neck
    ("Reverse_Crunch", "Reverse Crunch", "Abdomene inverse"),
    ("Decline_Crunch", "Decline Crunch", "Abdomene pe banca declinată"),
    (
        "Decline_Reverse_Crunch",
        "Decline Reverse Crunch",
        "Abdomene inverse pe banca declinată",
    ),
    ("Ab_Crunch_Machine", "Ab Crunch Machine", "Abdomene la aparat"),
    ("Cable_Seated_Crunch", "Seated Cable Crunch", "Abdomene la scripete, șezând"),
    ("Exercise_Ball_Crunch", "Swiss Ball Crunch", "Abdomene pe minge"),
    ("Weighted_Crunches", "Weighted Crunch", "Abdomene cu greutate"),
    ("Cross-Body_Crunch", "Cross-Body Crunch", "Abdomene încrucișate"),
    ("Oblique_Crunches", "Oblique Crunch", "Abdomene oblice"),
    ("Air_Bike", "Bicycle Crunch", "Abdomene bicicletă"),
    ("Alternate_Heel_Touchers", "Heel Touches", "Atingeri ale călcâielor"),
    ("Jackknife_Sit-Up", "V-Up", "Abdomene briceag"),
    ("Side_Bridge", "Side Plank", "Planșă laterală"),
    ("Dead_Bug", "Dead Bug", "Dead bug"),
    (
        "Knee_Hip_Raise_On_Parallel_Bars",
        "Captain's Chair Knee Raise",
        "Ridicări de genunchi la paralele",
    ),
    (
        "Flat_Bench_Lying_Leg_Raise",
        "Lying Leg Raise",
        "Ridicări de picioare din culcat",
    ),
    ("Hanging_Pike", "Hanging Pike", "Ridicări de picioare până la bară"),
    ("Seated_Leg_Tucks", "Seated Knee Tuck", "Genunchi la piept, șezând pe bancă"),
    ("Barbell_Ab_Rollout", "Barbell Ab Rollout", "Rulări pentru abdomen cu bara"),
    ("Cable_Russian_Twists", "Cable Russian Twist", "Răsuciri rusești la scripete"),
    ("Landmine_180s", "Landmine Rotation", "Răsuciri la landmine"),
    ("Standing_Cable_Wood_Chop", "Cable Woodchopper", "Woodchopper la scripete"),
    ("Pallof_Press", "Pallof Press", "Pallof press la scripete"),
    ("Dumbbell_Side_Bend", "Dumbbell Side Bend", "Îndoiri laterale cu ganteră"),
    (
        "One-Arm_High-Pulley_Cable_Side_Bends",
        "Cable Side Bend",
        "Îndoiri laterale la scripete",
    ),
    ("Kettlebell_Windmill", "Kettlebell Windmill", "Windmill cu kettlebell"),
    (
        "Lying_Face_Up_Plate_Neck_Resistance",
        "Plate Neck Curl",
        "Flexii pentru gât cu disc",
    ),
    (
        "Lying_Face_Down_Plate_Neck_Resistance",
        "Plate Neck Extension",
        "Extensii pentru gât cu disc",
    ),
    (
        "Seated_Head_Harness_Neck_Resistance",
        "Neck Harness Extension",
        "Extensii pentru gât cu ham",
    ),
    # Full body and conditioning
    ("Hang_Clean", "Hang Clean", "Hang clean cu bara"),
    ("Clean_and_Press", "Clean and Press", "Clean and press cu bara"),
    ("Clean_and_Jerk", "Clean and Jerk", "Aruncat cu bara"),
    ("Snatch", "Snatch", "Smuls cu bara"),
    ("Power_Snatch", "Power Snatch", "Power snatch cu bara"),
    (
        "One-Arm_Kettlebell_Clean",
        "One-Arm Kettlebell Clean",
        "Clean cu kettlebell, cu o mână",
    ),
    (
        "One-Arm_Kettlebell_Snatch",
        "One-Arm Kettlebell Snatch",
        "Smuls cu kettlebell, cu o mână",
    ),
    (
        "One-Arm_Kettlebell_Push_Press",
        "One-Arm Kettlebell Push Press",
        "Push press cu kettlebell, cu o mână",
    ),
    ("Kettlebell_Thruster", "Kettlebell Thruster", "Thruster cu kettlebell"),
    (
        "Kettlebell_Turkish_Get-Up_Lunge_style",
        "Turkish Get-Up",
        "Turkish get-up cu kettlebell",
    ),
    (
        "Kettlebell_Sumo_High_Pull",
        "Kettlebell Sumo High Pull",
        "Sumo high pull cu kettlebell",
    ),
    ("Overhead_Slam", "Medicine Ball Slam", "Slam cu mingea medicinală"),
    ("Battling_Ropes", "Battle Ropes", "Battle ropes"),
    ("Sled_Push", "Sled Push", "Împins sania"),
    ("Tire_Flip", "Tire Flip", "Răsturnat anvelopa"),
    ("Knee_Tuck_Jump", "Tuck Jump", "Sărituri cu genunchii la piept"),
    ("Standing_Long_Jump", "Standing Long Jump", "Săritură în lungime de pe loc"),
    ("Recumbent_Bike", "Recumbent Bike", "Bicicletă orizontală"),
    ("Rope_Jumping", "Jump Rope", "Sărit coarda"),
]

# Other names an exercise is searched by, in both languages, separated by
# semicolons. A general word ("squat", "împins") is given to one exercise:
# the one it should find first. No two exercises share one (tested).
SYNONYMS = {
    "Reverse_Crunch": "reverse crunches",
    "Recumbent_Bike": "bicicletă cu spătar",
    "Tire_Flip": "cauciuc; răsturnat cauciucul",
    "Oblique_Crunches": "obliques; oblici",
    "Power_Clean": "clean; cleans",
    "Barbell_Bench_Press_-_Medium_Grip": (
        "bench press; flat bench press; bench; piept; împins; "
        "împins cu bara la piept; împins la piept; împins piept; împins la bancă; "
        "împins cu bara; chest; press"
    ),
    "Dumbbell_Bench_Press": (
        "flat dumbbell press; dumbbell press; db bench press; "
        "împins cu gantere la piept; împins cu gantere"
    ),
    "Barbell_Incline_Bench_Press_-_Medium_Grip": (
        "incline bench press; incline press; incline bench; împins înclinat; "
        "împins cu bara la înclinat; piept înclinat"
    ),
    "Incline_Dumbbell_Press": (
        "incline dumbbell bench press; împins cu gantere la înclinat; "
        "incline db press; db incline press"
    ),
    "Decline_Barbell_Bench_Press": (
        "decline bench press; decline press; împins declinat; "
        "împins cu bara la declinat"
    ),
    "Close-Grip_Barbell_Bench_Press": (
        "close grip bench press; împins cu priza îngustă; împins priză îngustă"
    ),
    "Machine_Bench_Press": (
        "chest press; machine chest press; chest press machine; presă pentru piept; "
        "împins la aparat"
    ),
    "Dumbbell_Flyes": "dumbbell fly; chest fly; flyes; fluturări",
    "Cable_Crossover": (
        "cable fly; crossover; cable chest fly; high to low cable fly; "
        "fluturări la cabluri; cable flys; cable flyes"
    ),
    "Butterfly": (
        "pec deck; pec fly; machine fly; chest fly machine; peck deck; "
        "fluturări la pec deck"
    ),
    "Pushups": "push up; push ups; flotare; press up; press ups",
    "Dips_-_Chest_Version": "dips; dip; chest dip; paralele; dips pentru piept",
    "Leverage_Chest_Press": "hammer strength chest press",
    "Leverage_Incline_Chest_Press": (
        "incline machine press; incline chest press; hammer strength incline press; "
        "împins înclinat la aparat"
    ),
    "Bench_Press_-_With_Bands": "banded chest press; band chest press",
    "Low_Cable_Crossover": "low cable crossover; low cable fly",
    "Cross_Over_-_With_Bands": "banded fly; band crossover",
    "Incline_Push-Up": "hands elevated push up; flotări înclinate",
    "Decline_Push-Up": "feet elevated push up; flotări declinate",
    "Push-Up_Wide": "wide grip push up; flotări priză largă",
    "Suspended_Push-Up": "suspended push up; ring push up",
    "Plyo_Push-up": "clapping push up; explosive push up; flotări cu bătaie din palme",
    "Push-Ups_-_Close_Triceps_Position": (
        "diamond push up; flotări diamant; flotări pentru triceps"
    ),
    "Barbell_Squat": (
        "squat; squats; back squat; barbell back squat; genuflexiuni; genuflexiune; "
        "genuflexiuni cu bara la spate"
    ),
    "Front_Barbell_Squat": (
        "front squat; barbell front squat; genuflexiuni frontale; front squats"
    ),
    "Goblet_Squat": (
        "kettlebell squat; dumbbell goblet squat; genuflexiuni cu kettlebell; "
        "goblet squats"
    ),
    "Hack_Squat": "machine hack squat; hack; genuflexiuni hack; hacken",
    "Smith_Machine_Squat": "smith squat; genuflexiuni la smith; genuflexiuni smith",
    "Leg_Press": (
        "45 degree leg press; machine leg press; presă; presă picioare; "
        "presă la 45 de grade; leg presses"
    ),
    "Leg_Extensions": (
        "leg extension; quad extension; extensii picioare; extensii cvadriceps; "
        "extensii la aparat; quads; cvadriceps"
    ),
    "Lying_Leg_Curls": (
        "leg curl; leg curls; lying leg curl; hamstring curl; prone leg curl; "
        "flexii femurali; flexii picioare; hamstrings; femurali"
    ),
    "Seated_Leg_Curl": "seated hamstring curl",
    "Barbell_Lunge": "lunge; lunges; fandări; fandare",
    "Dumbbell_Lunges": "dumbbell lunge",
    "Bodyweight_Walking_Lunge": (
        "walking lunge; walking lunges; bodyweight lunge; fandări fără greutate"
    ),
    "Split_Squat_with_Dumbbells": (
        "bulgarian split squat; split squat; bulgarian; "
        "dumbbell bulgarian split squat; genuflexiuni bulgărești; "
        "genuflexiuni bulgărești cu gantere; bulgărești; bss"
    ),
    "Barbell_Hip_Thrust": (
        "hip thrust; hip thrusts; fesieri; glutes; ridicări de bazin cu bara"
    ),
    "Standing_Calf_Raises": (
        "calf raise; calf raises; standing calf raise; machine calf raise; "
        "ridicări pe vârfuri; ridicări pe vârfuri la aparat; gambe; calf; calves; "
        "gamba"
    ),
    "Bodyweight_Squat": "air squat; genuflexiuni libere",
    "Box_Squat": "box squat",
    "Wide_Stance_Barbell_Squat": "sumo squat; genuflexiuni sumo",
    "Plie_Dumbbell_Squat": "plie squat; genuflexiuni plie",
    "Kettlebell_Pistol_Squat": "pistol squat; genuflexiuni într-un picior; pistol",
    "Freehand_Jump_Squat": "squat jump; genuflexiuni sărite",
    "Weighted_Sissy_Squat": "sissy squat; genuflexiuni sissy",
    "Dumbbell_Rear_Lunge": "reverse lunge; fandări în spate; fandări inverse",
    "Split_Jump": "jumping lunge; split jump; fandări sărite",
    "Dumbbell_Step_Ups": "step up; step ups; urcări pe bancă; urcări pe ladă",
    "Single-Leg_Leg_Extension": "single leg leg extension",
    "Barbell_Deadlift": (
        "deadlift; deadlifts; conventional deadlift; îndreptări; îndreptare; "
        "îndreptări clasice"
    ),
    "Romanian_Deadlift": (
        "rdl; barbell rdl; barbell romanian deadlift; îndreptări românești cu bara; "
        "rdls; romanian deadlifts"
    ),
    "Sumo_Deadlift": "barbell sumo deadlift",
    "Stiff-Legged_Barbell_Deadlift": (
        "stiff leg deadlift; stiff legged deadlift; straight leg deadlift; "
        "îndreptări cu picioarele întinse; sldl"
    ),
    "Trap_Bar_Deadlift": "hex bar deadlift; trap bar; îndreptări cu bara hex",
    "Good_Morning": "barbell good morning; good mornings",
    "Hyperextensions_Back_Extensions": (
        "back extension; back extensions; hyperextension; extensii de spate; "
        "extensii lombare; extensii pentru spate; lombari; lower back"
    ),
    "Stiff-Legged_Dumbbell_Deadlift": (
        "dumbbell romanian deadlift; dumbbell rdl; dumbbell deadlift; "
        "îndreptări cu gantere; îndreptări românești cu gantere"
    ),
    "Smith_Machine_Stiff-Legged_Deadlift": (
        "smith machine romanian deadlift; smith machine rdl; îndreptări la smith"
    ),
    "Kettlebell_One-Legged_Deadlift": (
        "single leg deadlift; single leg rdl; single leg romanian deadlift; "
        "îndreptări într-un picior"
    ),
    "Floor_Glute-Ham_Raise": "nordic curl; nordic; flexii nordice",
    "Glute_Ham_Raise": "ghr; ghd raise",
    "Butt_Lift_Bridge": (
        "bodyweight glute bridge; hip raise; podul; ridicări de bazin; glute bridges"
    ),
    "Hip_Lift_with_Band": "banded hip thrust; hip thrust cu bandă elastică",
    "Glute_Kickback": "donkey kick; donkey kicks",
    "One-Legged_Cable_Kickback": (
        "glute kickback; cable kickback; kickback pentru fesieri; kickback fesieri"
    ),
    "Thigh_Abductor": (
        "hip abduction; abductor machine; abductor; abducții; abductori la aparat; "
        "abductors; abductori"
    ),
    # A common misspelling of "aducții", kept findable
    "Cable_Hip_Adduction": "adducții la scripete",
    "Band_Hip_Adductions": "adducții cu bandă elastică",
    "Thigh_Adductor": (
        "hip adduction; adductor machine; adductor; adducții; adductori la aparat; "
        "adductors; aducții; aductori; aductori la aparat"
    ),
    "Monster_Walk": "monster walk; banded walk",
    "Calf_Press_On_The_Leg_Press_Machine": "calf press; gambe la presă",
    "Seated_Calf_Raise": "gambe șezând",
    "Pullups": (
        "pull up; pull ups; tracțiune; tracțiuni la bară; tracțiuni cu priză pronată"
    ),
    "Chin-Up": "chin ups; chinup; tracțiuni supinate; tracțiuni cu priză inversă",
    "Wide-Grip_Lat_Pulldown": (
        "lat pulldown; pulldown; lat pull down; helcometru; tras la helcometru; "
        "tracțiuni la helcometru; lats; pull down; spate; tras la piept; "
        "lat pulldowns"
    ),
    "Close-Grip_Front_Lat_Pulldown": "close grip lat pulldown; close grip pulldown",
    "Bent_Over_Barbell_Row": (
        "barbell row; row; rows; bent over row; ramat; ramat din aplecat; barbell rows"
    ),
    "One-Arm_Dumbbell_Row": (
        "dumbbell row; single arm dumbbell row; ramat cu gantera; ramat cu gantere; "
        "dumbbell rows"
    ),
    "Seated_Cable_Rows": (
        "cable row; seated row; seated cable row; low row; ramat la scripete; "
        "ramat la cablu; ramat din șezut; cable rows"
    ),
    "T-Bar_Row_with_Handle": "t bar row; landmine row; ramat t; t bar rows",
    "Inverted_Row": "bodyweight row; australian pull up; tracțiuni australiene",
    "Straight-Arm_Dumbbell_Pullover": "dumbbell pullover; pullover",
    "Barbell_Shrug": (
        "shrug; shrugs; ridicări din umeri; ridicări de umeri; trapez cu bara; "
        "traps; trapez"
    ),
    "Dumbbell_Shrug": "trapez cu gantere",
    "Band_Assisted_Pull-Up": (
        "assisted pull up; tracțiuni asistate; banded pull up; band pull up"
    ),
    "V-Bar_Pullup": "v bar pull up; hammer grip pull up",
    "Muscle_Up": "muscle up; bar muscle up",
    "Underhand_Cable_Pulldowns": "reverse grip lat pulldown; supinated lat pulldown",
    "Straight-Arm_Pulldown": "cable pullover; lat pushdown; pullover la scripete",
    "Dumbbell_Incline_Row": "chest supported row; incline dumbbell row",
    "Reverse_Grip_Bent-Over_Rows": "reverse grip barbell row; yates row",
    "One-Arm_Long_Bar_Row": "single arm landmine row",
    "Leverage_Iso_Row": (
        "machine row; seated machine row; iso lateral row; hammer strength row; "
        "ramat la aparat"
    ),
    "Leverage_High_Row": "high row; hammer strength high row",
    "Seated_One-arm_Cable_Pulley_Rows": "single arm cable row; one arm cable row",
    "One-Arm_Kettlebell_Row": "kettlebell row; ramat cu kettlebell",
    "Suspended_Row": "ring row; suspended row; ramat la inele",
    "Superman": "supermans; superman hold",
    "Standing_Military_Press": (
        "overhead press; military press; ohp; barbell overhead press; "
        "barbell shoulder press; împins deasupra capului; împins militar; "
        "presă militară; umeri cu bara"
    ),
    "Dumbbell_Shoulder_Press": (
        "shoulder press; seated dumbbell press; seated dumbbell shoulder press; "
        "dumbbell overhead press; împins pentru umeri; împins umeri; umeri; "
        "umeri cu gantere"
    ),
    "Arnold_Dumbbell_Press": "arnold press; împins arnold",
    "Machine_Shoulder_Military_Press": (
        "machine shoulder press; shoulder press machine; presă pentru umeri; "
        "umeri la aparat; presă umeri"
    ),
    "Side_Lateral_Raise": (
        "lateral raise; lateral raises; dumbbell lateral raise; side raise; "
        "ridicări laterale; laterale"
    ),
    "Reverse_Flyes": (
        "reverse fly; rear delt fly; dumbbell reverse fly; bent over reverse fly; "
        "umăr posterior; fluturări inverse"
    ),
    "Cable_Rear_Delt_Fly": "cable reverse fly",
    "Face_Pull": "face pulls; rope face pull; cable face pull; facepull; facepulls",
    "Standing_Dumbbell_Upright_Row": "dumbbell upright row",
    "Upright_Barbell_Row": "upright row; ramat vertical; ramat la bărbie",
    "Standing_Barbell_Press_Behind_Neck": (
        "behind the neck shoulder press; împins de la ceafă"
    ),
    "Two-Arm_Kettlebell_Military_Press": (
        "kettlebell press; kettlebell shoulder press; împins cu kettlebell"
    ),
    "Single-Arm_Linear_Jammer": "landmine press; împins la landmine",
    "Standing_Low-Pulley_Deltoid_Raise": (
        "cable lateral raise; ridicări laterale la cablu"
    ),
    "Front_Dumbbell_Raise": (
        "front raise; front raises; ridicări frontale; ridicări în față"
    ),
    "Reverse_Machine_Flyes": (
        "reverse pec deck; rear delt machine; reverse fly machine; "
        "umăr posterior la aparat"
    ),
    "Band_Pull_Apart": "banded pull apart; depărtări cu bandă elastică",
    "External_Rotation_with_Cable": "external rotation; rotație externă; rotator cuff",
    "Cable_Internal_Rotation": "internal rotation; rotație internă",
    "Barbell_Curl": (
        "biceps curl; bicep curl; curl; curls; standing barbell curl; flexii; "
        "flexii biceps; flexii cu bara; biceps cu bara; biceps; biceps curls; "
        "barbell curls"
    ),
    "Dumbbell_Bicep_Curl": (
        "dumbbell curl; dumbbell biceps curl; flexii cu gantere; biceps cu gantere; "
        "dumbbell curls"
    ),
    "Hammer_Curls": (
        "hammer curl; dumbbell hammer curl; flexii ciocan; ciocan; ciocănele"
    ),
    "Preacher_Curl": (
        "barbell preacher curl; scott curl; banca scott; biceps la banca scott; "
        "preacher curls"
    ),
    "Incline_Dumbbell_Curl": "incline curl; biceps pe banca înclinată",
    "Concentration_Curls": "concentration curl; biceps concentrat",
    "EZ-Bar_Curl": "ez curl; biceps cu bara ez",
    "Standing_Biceps_Cable_Curl": (
        "cable biceps curl; biceps la scripete; biceps la cablu"
    ),
    "High_Cable_Curls": "overhead cable curl",
    "Machine_Bicep_Curl": "biceps machine; biceps la aparat",
    "Cable_Hammer_Curls_-_Rope_Attachment": (
        "rope hammer curl; cable hammer curl; rope curl"
    ),
    "Reverse_Barbell_Curl": "reverse curl; flexii inverse",
    "Palms-Up_Barbell_Wrist_Curl_Over_A_Bench": (
        "wrist curl; wrist curls; antebrațe; flexii antebrațe; forearms"
    ),
    "Palms-Down_Wrist_Curl_Over_A_Bench": (
        "reverse wrist curl; wrist extension; extensii antebrațe"
    ),
    "Wrist_Roller": "forearm roller",
    "Triceps_Pushdown": (
        "tricep pushdown; pushdown; pushdowns; cable pushdown; triceps la scripete; "
        "triceps la helcometru; triceps la cablu; triceps; triceps extension; "
        "extensii triceps"
    ),
    "Triceps_Pushdown_-_Rope_Attachment": (
        "rope pushdown; rope triceps pushdown; rope triceps extension; "
        "triceps cu frânghie; triceps la funie"
    ),
    "EZ-Bar_Skullcrusher": (
        "skullcrusher; skull crusher; skullcrushers; lying triceps extension; "
        "french press; extensii franceze; franceze; triceps franceză; franceza"
    ),
    "Seated_Triceps_Press": (
        "overhead triceps extension; dumbbell overhead triceps extension; "
        "seated dumbbell triceps extension; triceps deasupra capului; "
        "overhead extension"
    ),
    "Dips_-_Triceps_Version": (
        "triceps dips; triceps dip; parallel bar dip; paralele pentru triceps; "
        "dips pentru triceps"
    ),
    "Bench_Dips": "bench dip; flotări la bancă; dips la bancă",
    "Floor_Press": "floor press; împins de pe podea; împins de la sol",
    "Dip_Machine": "machine dip; seated dip machine; paralele la aparat",
    "Ring_Dips": "paralele la inele",
    "Cable_One_Arm_Tricep_Extension": (
        "single arm triceps pushdown; one arm cable triceps extension; "
        "triceps la scripete cu o mână"
    ),
    "Lying_Dumbbell_Tricep_Extension": "dumbbell skullcrusher; franceze cu gantere",
    "Tricep_Dumbbell_Kickback": (
        "triceps kickback; kickback; kickbacks; tricep kickback; kickback triceps"
    ),
    "Machine_Triceps_Extension": "triceps extension machine; triceps la aparat",
    "Plank": "front plank; forearm plank; plank pe coate; scândura; planks",
    "Crunches": "crunch; ab crunch; abdomene; abdomen; abs",
    "Cable_Crunch": (
        "kneeling cable crunch; rope crunch; abdomene la cablu; cable crunches"
    ),
    "Sit-Up": "sit ups; situp; situps; abdomene complete",
    "Hanging_Leg_Raise": (
        "leg raise; leg raises; hanging leg raises; ridicări de picioare; "
        "ridicări de picioare la bară"
    ),
    "Russian_Twist": "russian twists; răsuciri",
    "Ab_Roller": "ab wheel; ab wheel rollout; ab rollout; roată abdomene; roata",
    "Mountain_Climbers": "mountain climber; alpinistul",
    "Ab_Crunch_Machine": "machine crunch; ab machine; crunch machine",
    "Air_Bike": "bicycle crunches; bicicletă pentru abdomen",
    "Alternate_Heel_Touchers": "heel touch; heel taps",
    "Jackknife_Sit-Up": "jackknife; v ups; jackknife sit up",
    "Side_Bridge": "side bridge; plank lateral",
    "Dead_Bug": "deadbug",
    "Knee_Hip_Raise_On_Parallel_Bars": (
        "knee raise; knee raises; hanging knee raise; leg raise parallel bars; "
        "ridicări de genunchi"
    ),
    "Flat_Bench_Lying_Leg_Raise": "leg raise on bench; ridicări de picioare pe bancă",
    "Hanging_Pike": "toes to bar; picioarele la bară",
    "Landmine_180s": "landmine twist; landmine 180",
    "Standing_Cable_Wood_Chop": "woodchopper; wood chop; cable wood chop; woodchop",
    "Dumbbell_Side_Bend": (
        "side bend; side bends; îndoiri laterale; aplecări laterale cu gantera"
    ),
    "Lying_Face_Up_Plate_Neck_Resistance": "neck curl; neck flexion; flexii gât",
    "Lying_Face_Down_Plate_Neck_Resistance": "neck extension; extensii gât",
    "One-Arm_Kettlebell_Swings": (
        "one arm kettlebell swing; single arm kettlebell swing; one arm swing"
    ),
    "Farmers_Walk": "farmer walk; farmers carry; farmer carry; plimbarea fermierului",
    "Front_Box_Jump": "box jump; box jumps; sărituri pe cutie",
    "Clean_and_Jerk": "clean jerk; aruncat",
    "Snatch": "barbell snatch; smuls",
    "One-Arm_Kettlebell_Clean": "kettlebell clean",
    "One-Arm_Kettlebell_Snatch": "kettlebell snatch",
    "Kettlebell_Thruster": "thruster; thrusters",
    "Kettlebell_Turkish_Get-Up_Lunge_style": (
        "kettlebell turkish get up; tgu; ridicare turcească"
    ),
    "Overhead_Slam": (
        "ball slam; med ball slam; slam ball; aruncări cu mingea medicinală"
    ),
    "Battling_Ropes": "battling ropes; corzi de luptă; corzi",
    "Sled_Push": "prowler push; prowler; sanie",
    "Standing_Long_Jump": "broad jump",
    "Running_Treadmill": (
        "treadmill; treadmill run; running; jogging; alergare; alergat; bandă; "
        "bandă de alergare"
    ),
    "Walking_Treadmill": (
        "treadmill walk; walking; incline walk; mers; mers înclinat pe bandă"
    ),
    "Bicycling_Stationary": (
        "stationary bike; exercise bike; bike; cycling; spinning; bicicletă; "
        "bicicletă de cameră"
    ),
    "Elliptical_Trainer": "elliptical; elliptical machine; cross trainer; eliptică",
    "Rowing_Stationary": (
        "rowing machine; rower; rowing; indoor rower; canotaj; aparat de vâslit; vâslit"
    ),
    "Stairmaster": "stair climber; step mill; stairs; stepper; scări; urcat scări",
    "Rope_Jumping": (
        "skipping rope; jump ropes; jumping rope; coardă; sărituri cu coarda"
    ),
}

# Muscles corrected by hand, as (primary, secondary): the week's volume is
# split over an exercise's primary muscles, so a wrong one there is a wrong
# statistic. Everything else keeps the source's muscles, minus a secondary
# muscle that is already a primary one.
FLY = (["chest"], ["shoulders"])
REVERSE_FLY = (["shoulders"], ["middle back", "traps"])
LATERAL_RAISE = (["shoulders"], ["traps"])
UPRIGHT_ROW = (["shoulders"], ["biceps", "traps"])
SHRUG = (["traps"], ["forearms"])
CURL = (["biceps"], ["forearms"])
# With the palms down the forearms give out first
REVERSE_CURL = (["forearms"], ["biceps"])
JUMP = (["quadriceps"], ["calves", "glutes", "hamstrings"])
MUSCLES = {
    "Dumbbell_Flyes": FLY,
    "Butterfly": FLY,
    "Decline_Dumbbell_Flyes": FLY,
    "Flat_Bench_Cable_Flyes": FLY,
    "Single-Arm_Cable_Crossover": FLY,
    "Cross_Over_-_With_Bands": FLY,
    "Reverse_Flyes": REVERSE_FLY,
    "Cable_Rear_Delt_Fly": REVERSE_FLY,
    "Reverse_Machine_Flyes": REVERSE_FLY,
    "Seated_Bent-Over_Rear_Delt_Raise": REVERSE_FLY,
    "Face_Pull": REVERSE_FLY,
    "Side_Lateral_Raise": LATERAL_RAISE,
    "Cable_Seated_Lateral_Raise": LATERAL_RAISE,
    "Seated_Side_Lateral_Raise": LATERAL_RAISE,
    "One-Arm_Side_Laterals": LATERAL_RAISE,
    "Standing_Low-Pulley_Deltoid_Raise": LATERAL_RAISE,
    "Lateral_Raise_-_With_Bands": LATERAL_RAISE,
    # The source counts the same movement as shoulders or traps by equipment
    "Upright_Barbell_Row": UPRIGHT_ROW,
    "Standing_Dumbbell_Upright_Row": UPRIGHT_ROW,
    "Upright_Cable_Row": UPRIGHT_ROW,
    "Smith_Machine_Upright_Row": UPRIGHT_ROW,
    "Barbell_Shrug": SHRUG,
    "Dumbbell_Shrug": SHRUG,
    "Cable_Shrugs": SHRUG,
    "Hammer_Curls": CURL,
    "Preacher_Curl": CURL,
    "Incline_Dumbbell_Curl": CURL,
    "EZ-Bar_Curl": CURL,
    "Seated_Dumbbell_Curl": CURL,
    "Standing_Biceps_Cable_Curl": CURL,
    "Cable_Hammer_Curls_-_Rope_Attachment": CURL,
    "Incline_Hammer_Curls": CURL,
    "Machine_Bicep_Curl": CURL,
    "Machine_Preacher_Curls": CURL,
    "Trap_Bar_Deadlift": (
        ["quadriceps"],
        ["forearms", "glutes", "hamstrings", "lower back", "traps"],
    ),
    "Romanian_Deadlift": (["hamstrings"], ["forearms", "glutes", "lower back"]),
    "Sumo_Deadlift": (
        ["glutes"],
        ["adductors", "forearms", "hamstrings", "lower back", "quadriceps", "traps"],
    ),
    "Barbell_Hip_Thrust": (["glutes"], ["hamstrings", "quadriceps"]),
    "Barbell_Glute_Bridge": (["glutes"], ["hamstrings"]),
    "Hip_Lift_with_Band": (["glutes"], ["hamstrings"]),
    "Reverse_Hyperextension": (["glutes"], ["hamstrings", "lower back"]),
    "Wide_Stance_Barbell_Squat": (
        ["quadriceps"],
        ["adductors", "glutes", "hamstrings", "lower back"],
    ),
    "Plie_Dumbbell_Squat": (["quadriceps"], ["adductors", "glutes", "hamstrings"]),
    "Cable_Hip_Adduction": (["adductors"], []),
    "Thigh_Adductor": (["adductors"], []),
    "Monster_Walk": (["abductors"], ["glutes"]),
    "Inverted_Row": (["middle back"], ["biceps", "lats"]),
    "Leverage_Iso_Row": (["middle back"], ["biceps", "lats"]),
    "Leverage_High_Row": (["middle back"], ["biceps", "lats"]),
    "Band_Assisted_Pull-Up": (["lats"], ["biceps", "middle back"]),
    "Barbell_Hack_Squat": (["quadriceps"], ["calves", "glutes", "hamstrings"]),
    "Lying_Dumbbell_Tricep_Extension": (["triceps"], []),
    "Mountain_Climbers": (["abdominals"], ["quadriceps", "shoulders"]),
    "Front_Box_Jump": JUMP,
    "Reverse_Barbell_Curl": REVERSE_CURL,
    "Standing_Dumbbell_Reverse_Curl": REVERSE_CURL,
    "Reverse_Cable_Curl": REVERSE_CURL,
    "Step-up_with_Knee_Raise": (["quadriceps"], ["calves", "glutes", "hamstrings"]),
    "Hang_Clean": (
        ["hamstrings"],
        [
            "calves",
            "forearms",
            "glutes",
            "lower back",
            "quadriceps",
            "shoulders",
            "traps",
        ],
    ),
    "One-Arm_Kettlebell_Snatch": (
        ["hamstrings"],
        ["calves", "glutes", "lower back", "shoulders", "traps", "triceps"],
    ),
    "Rope_Jumping": (["calves"], ["hamstrings", "quadriceps"]),
    "Wide-Grip_Standing_Barbell_Curl": CURL,
    "Standing_One-Arm_Cable_Curl": CURL,
    "High_Cable_Curls": CURL,
    "One_Arm_Dumbbell_Preacher_Curl": CURL,
    "Spider_Curl": CURL,
    "Weighted_Sissy_Squat": (["quadriceps"], []),
    "Overhead_Slam": (["lats"], ["abdominals", "shoulders", "triceps"]),
    "Kettlebell_Thruster": (
        ["shoulders"],
        ["glutes", "hamstrings", "quadriceps", "triceps"],
    ),
    "Front_Squats_With_Two_Kettlebells": (
        ["quadriceps"],
        ["calves", "glutes", "hamstrings"],
    ),
    "Knee_Tuck_Jump": JUMP,
}

# Labels the source has wrong or leaves empty
LABELS = {
    "Superman": {"category": "strength"},
    "Seated_Band_Hamstring_Curl": {"equipment": "bands"},
    "Band_Assisted_Pull-Up": {"equipment": "bands"},
    "Weighted_Sissy_Squat": {"equipment": "other"},
    "Weighted_Crunches": {"equipment": "other"},
    "Decline_EZ_Bar_Triceps_Extension": {"equipment": "e-z curl bar"},
    "Floor_Glute-Ham_Raise": {"equipment": "body only"},
    "Decline_Push-Up": {"equipment": "body only"},
    "Scapular_Pull-Up": {"equipment": "body only"},
    "Bodyweight_Walking_Lunge": {"equipment": "body only"},
    "Inverted_Row": {"equipment": "body only"},
    "Mountain_Climbers": {"equipment": "body only"},
    "Incline_Dumbbell_Flyes": {"mechanic": "isolation"},
    "Decline_Dumbbell_Flyes": {"mechanic": "isolation"},
    "Cross_Over_-_With_Bands": {"mechanic": "isolation"},
    "Glute_Kickback": {"mechanic": "isolation"},
    "Hip_Extension_with_Bands": {"mechanic": "isolation"},
    "External_Rotation_with_Band": {"mechanic": "isolation"},
    "Cable_Internal_Rotation": {"mechanic": "isolation"},
    "High_Cable_Curls": {"mechanic": "isolation"},
    "Reverse_Hyperextension": {"mechanic": "isolation"},
    "Lying_Cambered_Barbell_Row": {"mechanic": "compound"},
    "Butterfly": {"force": "push"},
    "Cable_Seated_Lateral_Raise": {"force": "push"},
}

FEDB_COMMIT = "f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5"


def selected_exercises(fedb: dict[str, dict]) -> list[tuple[str, str, str]]:
    """Every chosen exercise: its id at the source, English and Romanian name."""
    kept = [(ref, fedb[ref]["name"], name_ro) for ref, name_ro in EXERCISES]
    chosen = kept + MORE_EXERCISES
    refs = [ref for ref, _, _ in chosen]
    assert len(set(refs)) == len(refs), "duplicate id"
    unknown = (SYNONYMS.keys() | MUSCLES.keys() | LABELS.keys()) - set(refs)
    assert not unknown, f"not a chosen exercise: {sorted(unknown)}"
    return chosen


def exercise_item(e: dict, name: str, name_ro: str) -> dict:
    """An exercise as the catalog file holds it."""
    ref = e["id"]
    primary, secondary = MUSCLES.get(ref, (e["primaryMuscles"], e["secondaryMuscles"]))
    assert len(name) <= 100 and len(name_ro) <= 100, name
    return {
        "ref": ref,
        "name": name,
        "name_ro": name_ro,
        "synonyms": [s.strip() for s in SYNONYMS.get(ref, "").split(";") if s.strip()],
        "category": e["category"],
        "equipment": e["equipment"],
        "level": e["level"],
        "force": e["force"],
        "mechanic": e["mechanic"],
        "primary_muscles": primary,
        "secondary_muscles": [m for m in secondary if m not in primary],
        "image_refs": e["images"],
    } | LABELS.get(ref, {})


def main() -> None:
    usda = read_usda(Path(sys.argv[1]))
    usda_portions = read_usda_portions(Path(sys.argv[1]))
    fedb = {e["id"]: e for e in json.loads(Path(sys.argv[2]).read_text())}
    out = Path(sys.argv[3])

    assert len({f[0] for f in FOODS}) == len(FOODS), "duplicate fdc id"
    assert set(PORTIONS) <= {f[0] for f in FOODS}, "portions of no food"
    foods = []
    for ref, name, name_ro in FOODS:
        item = usda[ref]
        assert len(name) <= 100 and len(name_ro) <= 100, name
        foods.append(
            {
                "ref": ref,
                "name": name,
                "name_ro": name_ro,
                "calories_per_100g": item["kcal"],
                "protein_per_100g": item["protein"],
                "carbs_per_100g": item["carbs"],
                "fat_per_100g": item["fat"],
                "portions": [
                    portion(spec, usda_portions[ref]) for spec in PORTIONS.get(ref, ())
                ],
                "source_description": item["description"],
            }
        )
    food_file = {
        "source": {
            "key": "usda-fdc-sr-legacy",
            "name": "USDA FoodData Central, SR Legacy",
            "url": "https://fdc.nal.usda.gov/",
            "license": "CC0-1.0",
            "attribution": (
                "U.S. Department of Agriculture, Agricultural Research Service. "
                "FoodData Central: SR Legacy, April 2018. fdc.nal.usda.gov."
            ),
            "attribution_required": False,
            "share_alike": False,
            "version": "2018-04",
        },
        "foods": foods,
    }

    exercises = [
        exercise_item(fedb[ref], name, name_ro)
        for ref, name, name_ro in selected_exercises(fedb)
    ]
    exercise_file = {
        "source": {
            "key": "free-exercise-db",
            "name": "Free Exercise DB",
            "url": "https://github.com/yuhonas/free-exercise-db",
            "license": "Unlicense",
            "attribution": (
                "Free Exercise DB by yuhonas and contributors, released into "
                "the public domain (Unlicense). github.com/yuhonas/free-exercise-db"
            ),
            "attribution_required": False,
            "share_alike": False,
            "version": FEDB_COMMIT,
        },
        "exercises": exercises,
    }

    for name, data in (("foods.json", food_file), ("exercises.json", exercise_file)):
        text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        (out / name).write_text(text, encoding="utf-8")
    print(len(foods), "foods,", len(exercises), "exercises")


if __name__ == "__main__":
    main()
