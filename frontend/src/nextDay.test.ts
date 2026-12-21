import { describe, expect, it } from 'vitest'
import type { Program, ProgramSummary, WorkoutSummary } from './api'
import { dayAfter, programToFollow } from './nextDay'

const TODAY = '2026-12-21'

function workout(id: number, programId: number | null, dayId: number | null, day = '2026-12-20'): WorkoutSummary {
  return {
    id,
    performed_on: day,
    note: null,
    exercise_count: 1,
    set_count: 3,
    program_id: programId,
    program_day_id: dayId,
  }
}

function summary(id: number, dayCount = 3): ProgramSummary {
  return { id, name: `P${id}`, day_count: dayCount }
}

function program(days: [number, number][]): Program {
  return {
    id: 1,
    name: 'PPL',
    days: days.map(([id, position]) => ({ id, position, name: `D${position}`, exercises: [] })),
  }
}

describe('programToFollow', () => {
  it('follows the newest workout started from a program', () => {
    const workouts = [workout(9, null, null), workout(8, 2, 21), workout(7, 1, 11)]

    expect(programToFollow(workouts, [summary(1), summary(2)], TODAY)).toEqual({
      programId: 2,
      lastDayId: 21,
      todayWorkoutId: null,
    })
  })

  it("names today's workout from it, to open instead of starting another", () => {
    const workouts = [workout(8, 2, 21, TODAY), workout(7, 2, 22)]

    expect(programToFollow(workouts, [summary(2)], TODAY)).toEqual({ programId: 2, lastDayId: 21, todayWorkoutId: 8 })
  })

  it('offers the only program when none was started from yet', () => {
    expect(programToFollow([workout(9, null, null, TODAY)], [summary(4)], TODAY)).toEqual({
      programId: 4,
      lastDayId: null,
      todayWorkoutId: null,
    })
  })

  it('makes no guess between several programs, nor for one without days', () => {
    expect(programToFollow([], [summary(1), summary(2)], TODAY)).toBeNull()
    expect(programToFollow([], [summary(1, 0)], TODAY)).toBeNull()
    expect(programToFollow([], [], TODAY)).toBeNull()
  })
})

describe('dayAfter', () => {
  // Given out of order: positions decide
  const ppl = program([
    [12, 2],
    [11, 1],
    [13, 3],
  ])

  it('is the next day by position, back to the first after the last', () => {
    expect(dayAfter(ppl, 11)?.id).toBe(12)
    expect(dayAfter(ppl, 12)?.id).toBe(13)
    expect(dayAfter(ppl, 13)?.id).toBe(11)
  })

  it('is the first day when none was done, or the one done is gone', () => {
    expect(dayAfter(ppl, null)?.id).toBe(11)
    expect(dayAfter(ppl, 99)?.id).toBe(11)
  })

  it('is nothing for a program without days', () => {
    expect(dayAfter(program([]), null)).toBeNull()
  })
})
