import { describe, expect, it } from 'vitest'
import { GROUPS, MUSCLES, levelOf } from './muscles'

describe('levelOf', () => {
  it('takes one point more for each level', () => {
    expect([0, 0.5, 1, 2.9, 3, 6, 10].map((points) => levelOf(points).level)).toEqual([0, 0, 1, 1, 2, 3, 4])
    expect(levelOf(4.5)).toEqual({ level: 2, progress: 0.5, missing: 1.5 })
  })
})

it('lists every muscle once', () => {
  expect(GROUPS.flatMap((group) => group.muscles).sort()).toEqual([...MUSCLES].sort())
})
