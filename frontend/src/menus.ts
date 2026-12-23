/** Ready-made days of eating, built from the food catalog. */
import { copyCatalogFood, createSavedMeal, fetchSavedMeals, logSavedMeal, searchCatalogFoods } from './api'
import type { CatalogFood, MealType, SavedMeal } from './api'
import { catalogLanguage } from './catalog'
import type { Locale, MessageKey } from './i18n/i18n'
import { newKey } from './outbox'

/** A catalog food by its English name, and grams in a day of about 2000 kcal. */
type Item = [name: string, grams: number]

export type Menu = {
  name: MessageKey
  about: MessageKey
  meals: Record<MealType, Item[]>
}

/** The day's calories to choose from */
export const MENU_KCAL = [1600, 2000, 2400, 2800]

export const MENU_MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

export const MENUS: Menu[] = [
  {
    name: 'menu.mediterranean',
    about: 'menu.mediterraneanAbout',
    meals: {
      breakfast: [
        ['Greek yogurt, plain, whole milk', 200],
        ['Oats, rolled, dry', 40],
        ['Walnuts', 20],
        ['Blueberries', 100],
      ],
      lunch: [
        ['Chickpeas, boiled', 180],
        ['Tomato and cucumber salad (Salată de roșii cu castraveți)', 200],
        ['Feta cheese', 50],
        ['Bread, whole-wheat', 50],
      ],
      dinner: [
        ['Atlantic salmon, farmed, baked', 150],
        ['Quinoa, cooked', 150],
        ['Broccoli, boiled', 200],
        ['Olive oil', 10],
      ],
      snack: [
        ['Oranges', 150],
        ['Almonds', 20],
      ],
    },
  },
  {
    name: 'menu.protein.name',
    about: 'menu.proteinAbout',
    meals: {
      breakfast: [
        ['Egg, whole, hard-boiled', 150],
        ['Cottage cheese, 2% fat', 150],
        ['Bread, whole-wheat', 60],
        ['Tomatoes, raw', 100],
      ],
      lunch: [
        ['Chicken breast, grilled', 180],
        ['Rice, white, long-grain, cooked', 220],
        ['Green beans, boiled', 150],
        ['Olive oil', 10],
      ],
      dinner: [
        ['Turkey breast, skinless, roasted', 160],
        ['Potatoes, boiled, without skin', 250],
        ['Cabbage salad (Salată de varză)', 150],
      ],
      snack: [
        ['Greek yogurt, plain, low-fat', 250],
        ['Bananas', 120],
      ],
    },
  },
  {
    name: 'menu.romanian',
    about: 'menu.romanianAbout',
    meals: {
      breakfast: [
        ['Cornmeal porridge (Mămăligă)', 250],
        ['Cow\'s milk telemea cheese, 21% fat (Telemea de vacă, 21% grăsime)', 50],
        ['Egg, whole, hard-boiled', 100],
      ],
      lunch: [
        ['Chicken sour soup (Ciorbă de pui)', 400],
        ['Chicken breast, roasted', 130],
        ['Potatoes, boiled, without skin', 250],
        ['Pickled cucumbers', 100],
      ],
      dinner: [
        ['White beans, boiled', 250],
        ['Braised cabbage (Varză călită)', 200],
        ['Bread, rye', 50],
      ],
      snack: [
        ['Apples, with skin', 180],
        ['Walnuts', 25],
      ],
    },
  },
  {
    name: 'menu.vegetarian',
    about: 'menu.vegetarianAbout',
    meals: {
      breakfast: [
        ['Egg, whole, hard-boiled', 100],
        ['Avocado', 60],
        ['Bread, whole-wheat', 70],
      ],
      lunch: [
        ['Lentils, boiled', 250],
        ['Rice, brown, long-grain, cooked', 180],
        ['Spinach, boiled', 150],
        ['Olive oil', 10],
      ],
      dinner: [
        ['Whole-wheat pasta, cooked', 250],
        ['Tomato sauce, canned', 150],
        ['Mozzarella, part-skim', 70],
      ],
      snack: [
        ['Greek yogurt, plain, low-fat', 250],
        ['Blueberries', 100],
        ['Almonds', 20],
      ],
    },
  },
  {
    name: 'menu.vegan',
    about: 'menu.veganAbout',
    meals: {
      breakfast: [
        ['Oats, rolled, dry', 60],
        ['Soy milk', 300],
        ['Bananas', 120],
        ['Peanut butter, smooth, unsalted', 15],
      ],
      lunch: [
        ['Tofu, firm', 180],
        ['Quinoa, cooked', 180],
        ['Broccoli, boiled', 200],
        ['Olive oil', 10],
      ],
      dinner: [
        ['Red kidney beans, boiled', 200],
        ['Rice, brown, long-grain, cooked', 180],
        ['Tomatoes, cooked', 150],
        ['Avocado', 60],
      ],
      snack: [
        ['Apples, with skin', 180],
        ['Almonds', 20],
      ],
    },
  },
  {
    name: 'menu.quick',
    about: 'menu.quickAbout',
    meals: {
      breakfast: [
        ['Yogurt, plain, whole milk', 250],
        ['Oats, rolled, dry', 60],
        ['Bananas', 120],
      ],
      lunch: [
        ['Tuna, light, canned in water, drained', 150],
        ['Bread, whole-wheat', 120],
        ['Tomatoes, raw', 150],
        ['Olive oil', 10],
      ],
      dinner: [
        ['Cottage cheese, 2% fat', 250],
        ['Bread, rye', 80],
        ['Cucumber, with peel, raw', 150],
        ['Avocado', 80],
      ],
      snack: [
        ['Apples, with skin', 180],
        ['Walnuts', 30],
      ],
    },
  },
]

/** The menu's foods in the catalog, by the English name used here. */
export async function menuFoods(token: string, menu: Menu, t: (key: MessageKey) => string): Promise<Map<string, CatalogFood>> {
  const names = [...new Set(MENU_MEALS.flatMap((meal) => menu.meals[meal].map(([name]) => name)))]
  return new Map(
    await Promise.all(
      names.map(async (name): Promise<[string, CatalogFood]> => {
        const found = (await searchCatalogFoods(token, name, 'en')).find((item) => item.name === name)
        if (!found) throw new Error(t('menu.missing'))
        return [name, found]
      }),
    ),
  )
}

export type Scaled = Record<MealType, { food: CatalogFood; grams: number }[]>

/** Whole eggs; the rest to 5 g, as a kitchen scale is read. */
function roundGrams(food: CatalogFood, grams: number): number {
  const step = food.name.startsWith('Egg, whole') ? 50 : 5
  return Math.max(step, Math.round(grams / step) * step)
}

const kcalOf = (items: { food: CatalogFood; grams: number }[]) =>
  items.reduce((sum, { food, grams }) => sum + (food.calories_per_100g * grams) / 100, 0)

/** The menu's amounts for a day of so many calories, and what it comes to. */
export function scaleMenu(menu: Menu, foods: Map<string, CatalogFood>, kcal: number) {
  const pick = (factor: number, round: boolean): Scaled => {
    const meal = (type: MealType) =>
      menu.meals[type].flatMap(([name, grams]) => {
        const food = foods.get(name)
        return food ? [{ food, grams: round ? roundGrams(food, grams * factor) : grams }] : []
      })
    return { breakfast: meal('breakfast'), lunch: meal('lunch'), dinner: meal('dinner'), snack: meal('snack') }
  }
  const written = kcalOf(Object.values(pick(1, false)).flat())
  const meals = pick(written > 0 ? kcal / written : 1, true)
  const all = Object.values(meals).flat()
  const protein = all.reduce((sum, { food, grams }) => sum + (food.protein_per_100g * grams) / 100, 0)
  return { meals, kcal: kcalOf(all), protein, mealKcal: (type: MealType) => kcalOf(meals[type]) }
}

/**
 * Keep the menu as the user's own saved meals, one for each meal; with a day,
 * log them into it as well. A meal already kept under that name is used as it
 * is, so a second try after a failure goes on from where it stopped.
 */
export async function takeMenu(
  token: string,
  menu: Menu,
  meals: Scaled,
  kcal: number,
  day: string | null,
  locale: Locale,
  t: (key: MessageKey) => string,
  label: (meal: MealType) => string,
): Promise<void> {
  const kept = await fetchSavedMeals(token)
  const saved: [MealType, SavedMeal][] = []
  for (const type of MENU_MEALS) {
    const name = `${t(menu.name)} ${kcal}: ${label(type)}`
    const mine = kept.find((meal) => meal.name.toLowerCase() === name.toLowerCase())
    if (mine) {
      saved.push([type, mine])
      continue
    }
    const foods = await Promise.all(
      meals[type].map(async ({ food, grams }) => ({
        food_id: (await copyCatalogFood(token, food.id, catalogLanguage(locale))).item.id,
        grams,
      })),
    )
    saved.push([type, await createSavedMeal(token, { name, foods, quick_items: [] })])
  }
  if (day === null) return
  for (const [type, meal] of saved) await logSavedMeal(token, meal.id, { eaten_on: day, meal_type: type }, newKey())
}
