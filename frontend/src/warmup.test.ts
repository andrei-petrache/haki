import { describe, expect, it } from 'vitest'
import type { Workout } from './api'
import { recordPositions } from './history'
import { sessionTotals } from './sessionSummary'
import { warmupSet } from './warmup'
import { toWorkoutInput, workoutToFields } from './workoutForm'
import { suggestedSet } from './workoutRows'

const workout: Workout = {
  id: 1,
  performed_on: '2026-12-24',
  note: null,
  exercises: [
    {
      exercise_id: 7,
      exercise_name: 'Bench press',
      sets: [
        { reps: 3, weight_kg: 90, warmup: true },
        { reps: 5, weight_kg: 80 },
      ],
    },
  ],
}

describe('warm-up sets', () => {
  it('count in no total and no record', () => {
    expect(sessionTotals(workout)).toMatchObject({ sets: 1, volumeKg: 400 })
    expect([...recordPositions(workout, new Map([[7, { reps: 5, weight_kg: 85 }]]))]).toEqual([])
    expect([...recordPositions(workout, new Map([[7, { reps: 5, weight_kg: 75 }]]))]).toEqual(['0.1'])
  })

  it('stay warm-ups through the form', () => {
    const sent = toWorkoutInput(workoutToFields(workout), [])
    expect(sent.exercises[0].sets).toEqual(workout.exercises[0].sets)
  })

  it('leave last time beside the sets that count', () => {
    const rows = [warmupSet(0, '80', 'kg'), { reps: '', weight: '' }]
    const last = [{ reps: 5, weight_kg: 80 }]
    expect(suggestedSet(rows, 0, last, 'kg')).toBeNull()
    expect(suggestedSet(rows, 1, last, 'kg')).toMatchObject({ reps: '5', weight: '80' })
  })

  it('climb towards the working weight, in steps a bar can hold', () => {
    expect([0, 1, 2].map((n) => warmupSet(n, '82,5', 'kg').weight)).toEqual(['42.5', '57.5', '70'])
    expect(warmupSet(0, '', 'kg').weight).toBe('')
  })
})
