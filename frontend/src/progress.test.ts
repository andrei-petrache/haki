import { describe, expect, it } from 'vitest'
import { gain, measureOf, place } from './progress'

const set = (performed_on: string, weight_kg: number, reps = 5) => ({ performed_on, weight_kg, reps })
const BOX = { width: 100, height: 50, pad: 10 }

describe('progress', () => {
  it('follows the weight, or reps when none is ever used', () => {
    expect(measureOf([set('2026-12-01', 0), set('2026-12-08', 5)])).toBe('weight')
    expect(measureOf([set('2026-12-01', 0), set('2026-12-08', 0)])).toBe('reps')
  })

  it('says nothing of a gain from one day', () => {
    expect(gain([set('2026-12-01', 60)], 'weight')).toBeNull()
    expect(gain([set('2026-12-01', 60), set('2026-12-08', 57.5)], 'weight')).toBe(-2.5)
    expect(gain([set('2026-12-01', 0, 8), set('2026-12-08', 0, 12)], 'reps')).toBe(4)
  })

  it('places points by date and value, inside the box', () => {
    const placed = place([set('2026-12-01', 60), set('2026-12-02', 70), set('2026-12-11', 80)], 'weight', BOX)

    expect(placed[0]).toEqual({ x: 10, y: 40 })
    expect(placed[1].x).toBeCloseTo(18)
    expect(placed[2]).toEqual({ x: 90, y: 10 })
  })

  it('draws one point, or no change, through the middle', () => {
    expect(place([set('2026-12-01', 60)], 'weight', BOX)).toEqual([{ x: 50, y: 25 }])
    expect(place([set('2026-12-01', 60), set('2026-12-02', 60)], 'weight', BOX).map((p) => p.y)).toEqual([25, 25])
  })
})
