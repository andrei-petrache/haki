import type { SavedMeal, SavedMealInput, SavedMealItem } from './api'

/**
 * A saved meal as the API takes it back: for a new name (PUT replaces
 * everything) and for Undo after a delete. Foods by id, grams and the
 * portion they were counted in; quick items by their own name and
 * nutrients (as the API gave them, rounded to one decimal).
 */
export function toSavedMealInput(meal: SavedMeal, name: string = meal.name): SavedMealInput {
  return {
    name,
    foods: meal.items
      .filter((item): item is SavedMealItem & { food_id: number; grams: number } =>
        !item.quick && item.food_id !== null && item.grams !== null,
      )
      .map((item) => ({ food_id: item.food_id, grams: item.grams, portion: item.portion ?? null })),
    quick_items: meal.items
      .filter((item) => item.quick)
      .map((item) => ({
        name: item.food_name,
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
      })),
  }
}

