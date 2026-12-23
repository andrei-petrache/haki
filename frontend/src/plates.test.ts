import { expect, it } from 'vitest'
import { platesFor } from './plates'

it('splits a weight over the two sides of the bar', () => {
  expect(platesFor(20, 'kg')?.perSide).toEqual([])
  expect(platesFor(102.5, 'kg')?.perSide).toEqual([25, 15, 1.25])
  expect(platesFor(135, 'lb')?.perSide).toEqual([45])
  // Lighter than the bar, or between two plates: nothing to say
  expect(platesFor(15, 'kg')).toBeNull()
  expect(platesFor(61, 'kg')).toBeNull()
})
