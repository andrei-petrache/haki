import { describe, expect, it } from 'vitest'
import {
  filledIn,
  filledSet,
  firstOpenRow,
  lastSetText,
  plannedForBlocks,
  rowNote,
  suggestedSet,
  untouchedPlan,
} from './workoutRows'

const bench = { exercise_id: 1, exercise_name: 'Bench', sets: 4, reps: 6, weight_kg: 72.5 }
const squat = { exercise_id: 2, exercise_name: 'Squat', sets: 5, reps: 5, weight_kg: 100 }

describe('plannedForBlocks', () => {
  it('matches each block to its planned exercise, in order, each once', () => {
    const day = { exercises: [bench, squat, { ...bench, reps: 10, weight_kg: 50 }] }
    const blocks = [{ exercise: '2' }, { exercise: '1' }, { exercise: '1' }, { exercise: '1' }, { exercise: '' }]

    const planned = plannedForBlocks(blocks, day)

    expect(planned.map((p) => p && `${p.exercise_id}:${p.reps}`)).toEqual(['2:5', '1:6', '1:10', null, null])
  })

  it('has nothing to match without a plan', () => {
    expect(plannedForBlocks([{ exercise: '1' }], null)).toEqual([null])
  })
})

describe('the rows', () => {
  it('knows a row still holding the plan, in kg or in lb', () => {
    expect(untouchedPlan({ reps: '6', weight: '72.5' }, bench, 'kg')).toBe(true)
    expect(untouchedPlan({ reps: '7', weight: '72.5' }, bench, 'kg')).toBe(false)
    expect(untouchedPlan({ reps: '6', weight: '159.84' }, bench, 'lb')).toBe(true)
    expect(untouchedPlan({ reps: '6', weight: '72.5' }, null, 'kg')).toBe(false)
  })

  it('finds the first row not done, and says next, plan or nothing', () => {
    expect(firstOpenRow([true, false, false], 3)).toBe(1)
    expect(firstOpenRow([true, true], 2)).toBe(-1)
    expect(firstOpenRow([], 2)).toBe(0)
    expect(rowNote(1, false, 1, true)).toBe('next')
    expect(rowNote(2, false, 1, true)).toBe('plan')
    expect(rowNote(2, false, 1, false)).toBeNull()
    expect(rowNote(0, true, 1, true)).toBeNull()
  })

  it('reads last time row by row', () => {
    const last = [
      { reps: 5, weight_kg: 70 },
      { reps: 12, weight_kg: 0 },
    ]
    expect(lastSetText(last, 0, 'kg')).toBe('5 × 70 kg')
    expect(lastSetText(last, 1, 'kg')).toBe('12 × bodyweight')
    expect(lastSetText(last, 2, 'kg')).toBeNull()
    expect(lastSetText(null, 0, 'kg')).toBeNull()
  })
})

describe('filling rows from last time', () => {
  const last = [
    { reps: 5, weight_kg: 70 },
    { reps: 4, weight_kg: 72.5 },
  ]
  const blank = { reps: '', weight: '' }

  it('suggests last time in the same place, keeping its kilograms', () => {
    const rows = [blank, blank]

    expect(suggestedSet(rows, 1, last, 'kg')).toEqual({ reps: '4', weight: '72.5', savedKg: 72.5 })
    expect(suggestedSet(rows, 0, last, 'lb')).toEqual({ reps: '5', weight: '154.32', savedKg: 70 })
  })

  it('past last time, follows the row above: as typed, or as it would be filled', () => {
    const typed = [blank, { reps: '6', weight: '75' }, blank]
    const untyped = [blank, blank, blank]

    expect(suggestedSet(typed, 2, last, 'kg')).toEqual({ reps: '6', weight: '75', savedKg: undefined })
    expect(suggestedSet(untyped, 2, last, 'kg')).toEqual({ reps: '4', weight: '72.5', savedKg: 72.5 })
  })

  it('has nothing to suggest without history or a row above with values', () => {
    expect(suggestedSet([blank], 0, null, 'kg')).toBeNull()
    expect(suggestedSet([blank, blank], 1, [], 'kg')).toBeNull()
  })

  it('fills only the blank fields', () => {
    const suggestion = { reps: '5', weight: '70', savedKg: 70 }

    expect(filledSet(blank, suggestion)).toEqual({ reps: '5', weight: '70', savedKg: 70 })
    expect(filledSet({ reps: '3', weight: '' }, suggestion)).toEqual({ reps: '3', weight: '70', savedKg: 70 })
    expect(filledSet({ reps: '', weight: '80' }, suggestion)).toEqual({ reps: '5', weight: '80', savedKg: undefined })
    expect(filledSet(blank, null)).toBe(blank)
  })

})

describe('filledIn', () => {
  const sets = [
    { reps: '8', weight: '40' },
    { reps: '8', weight: '40' },
    { reps: '8', weight: '45' },
  ]

  it('keeps what was typed and drops what went down from the first set', () => {
    expect(sets.map((_, index) => filledIn(sets, index, { reps: '8', weight: '0' }))).toEqual([false, true, false])
  })
})
