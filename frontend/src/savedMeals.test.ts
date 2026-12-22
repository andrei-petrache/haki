import { describe, expect, it } from 'vitest'
import type { SavedMeal } from './api'
import { toSavedMealInput } from './savedMeals'

const zero = { calories: 0, protein: 0, carbs: 0, fat: 0 }

const meal: SavedMeal = {
  id: 7,
  name: 'Usual breakfast',
  items: [
    {
      ...zero,
      calories: 155,
      food_id: 3,
      food_name: 'Egg',
      grams: 100,
      portion: { count: 2, name: 'egg', name_plural: 'eggs' },
    },
    { ...zero, calories: 97, food_id: 4, food_name: 'Yogurt', grams: 150, portion: null },
    { calories: 120, protein: 2, carbs: 20, fat: 3.5, food_id: null, food_name: 'Biscuits', grams: null, quick: true },
  ],
  totals: { calories: 372, protein: 2, carbs: 20, fat: 3.5 },
}

describe('toSavedMealInput', () => {
  it('sends foods by id, grams and portion, and quick items by their own values', () => {
    const input = toSavedMealInput(meal)

    expect(input).toEqual({
      name: 'Usual breakfast',
      foods: [
        { food_id: 3, grams: 100, portion: { count: 2, name: 'egg', name_plural: 'eggs' } },
        { food_id: 4, grams: 150, portion: null },
      ],
      quick_items: [{ name: 'Biscuits', calories: 120, protein: 2, carbs: 20, fat: 3.5 }],
    })
  })

  it('takes a new name and keeps every item', () => {
    const input = toSavedMealInput(meal, 'Sunday breakfast')

    expect(input.name).toBe('Sunday breakfast')
    expect(input.foods).toHaveLength(2)
    expect(input.quick_items).toHaveLength(1)
  })
})
