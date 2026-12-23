import type { FoodInput, MealEntry } from './api'

const to2 = (value: number) => Math.round(value * 100) / 100

/**
 * A cooked dish as a food: everything that went into the pot, per 100 g of
 * what the pot weighs now. Water boiled off or added changes only the weight.
 * Null when that cannot be a food, e.g. a weight far too small.
 */
export function cookedFood(
  name: string,
  parts: Pick<MealEntry, 'calories' | 'protein' | 'carbs' | 'fat'>[],
  cookedGrams: number,
): FoodInput | null {
  if (!(cookedGrams > 0)) return null
  const per100 = (key: 'calories' | 'protein' | 'carbs' | 'fat') =>
    to2((parts.reduce((sum, part) => sum + part[key], 0) * 100) / cookedGrams)
  const food = {
    name,
    calories_per_100g: per100('calories'),
    protein_per_100g: per100('protein'),
    carbs_per_100g: per100('carbs'),
    fat_per_100g: per100('fat'),
  }
  // The server's own limits for a food
  const possible =
    food.calories_per_100g <= 950 && food.protein_per_100g <= 100 && food.carbs_per_100g <= 100 && food.fat_per_100g <= 100
  return possible ? food : null
}
