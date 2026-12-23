import { expect, test } from 'vitest'
import { cookedFood } from './cooked'

const rice = { calories: 700, protein: 14, carbs: 156, fat: 1 }
const oil = { calories: 180, protein: 0, carbs: 0, fat: 20 }

test('a pot of food is worth its ingredients, per 100 g of its cooked weight', () => {
  expect(cookedFood('Orez', [rice, oil], 800)).toEqual({
    name: 'Orez',
    calories_per_100g: 110,
    protein_per_100g: 1.75,
    carbs_per_100g: 19.5,
    fat_per_100g: 2.63,
  })
  expect(cookedFood('Orez', [rice, oil], 50)).toBeNull()
  expect(cookedFood('Orez', [rice], 0)).toBeNull()
})
