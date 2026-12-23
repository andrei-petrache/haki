import { describe, expect, it } from 'vitest'
import { rankOf } from './rank'

const weeks = (trained: number) => Array.from({ length: 12 }, (_, i) => ({ workouts: i < trained ? 2 : 0 }))

describe('rankOf', () => {
  it.each([
    [0, null, 1],
    [1, 0, 2],
    [2, 0, 1],
    [3, 1, 3],
    [11, 3, 1],
  ])('%i weeks trained: level %s, %i more to the next', (trained, level, missing) => {
    expect(rankOf(weeks(trained))).toMatchObject({ level, weeksTrained: trained, next: { missing } })
  })

  it('has nothing above the last metal', () => {
    expect(rankOf(weeks(12))).toEqual({ level: 4, weeksTrained: 12, next: null })
  })
})
