import { describe, expect, it } from 'vitest'
import { MOVEMENTS, draw, pose, repetition } from './figure'
import type { MovementId } from './names'
import { movementFor } from './names'
import { TEXTS } from './texts'

const IDS = Object.keys(MOVEMENTS) as MovementId[]

describe('movementFor', () => {
  it('knows the catalog names in both languages, whatever their case', () => {
    expect(movementFor('Barbell Squat')).toBe('squat')
    expect(movementFor(' genuflexiuni cu bara ')).toBe('squat')
    expect(movementFor('Tracțiuni')).toBe('pullup')
  })

  it('has no drawing for a near variant', () => {
    for (const name of ['Front Barbell Squat', 'Smith Machine Squat', 'One-Arm Push-Up', 'Sumo Deadlift', '']) {
      expect(movementFor(name), name).toBeNull()
    }
  })
})

describe.each(IDS)('%s', (id) => {
  it('keeps every bone at its length, the hand on what it holds', () => {
    for (let t = 0; t <= 1; t += 0.05) {
      const { hip, knee, ankle, shoulder, elbow, hand } = pose(id, t)
      const length = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
      expect(length(hip, knee)).toBeCloseTo(47)
      expect(length(knee, ankle)).toBeCloseTo(47)
      expect(length(hip, shoulder)).toBeCloseTo(56)
      expect(length(elbow, hand), `forearm at ${t}`).toBeGreaterThan(33)
      expect(length(elbow, hand), `forearm at ${t}`).toBeLessThan(37)
    }
  })

  it('draws numbers only, at every moment', () => {
    for (const t of [0, 0.3, 0.7, 1]) expect(draw(id, t, 0.5)).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('starts and ends a repetition at the start pose', () => {
    expect(repetition(id, 0).t).toBe(0)
    expect(repetition(id, 0.99).t).toBe(0)
    expect(repetition(id, 0.5).t).toBeGreaterThan(0.9)
  })

  it('has its texts in both languages', () => {
    for (const texts of [TEXTS.en[id], TEXTS.ro[id]]) {
      expect(texts.steps).toHaveLength(4)
      expect(texts.primary.length).toBeGreaterThan(0)
      expect(texts.mistake).not.toBe('')
    }
  })
})
