import { expect, test } from 'vitest'
import { nextWeight } from './progression'

const plan = { sets: 3, reps: 8 }
const sets = (...reps: number[]) => reps.map((r) => ({ reps: r, weight_kg: 60 }))

test('goes up one step only when every planned set was done in full', () => {
  expect(nextWeight(plan, sets(8, 9, 8), 'kg')).toEqual({ from: 60, to: 62.5 })
  expect(nextWeight(plan, sets(8, 8, 7), 'kg')).toBeNull()
  expect(nextWeight(plan, sets(8, 8), 'kg')).toBeNull()
  expect(nextWeight(plan, [{ reps: 8, weight_kg: 0 }], 'kg')).toBeNull()
  expect(nextWeight(null, sets(8, 8, 8), 'kg')).toBeNull()
})
