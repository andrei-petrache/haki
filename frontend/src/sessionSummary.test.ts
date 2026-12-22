import { describe, expect, it } from 'vitest'
import type { ProgramDay, Workout, WorkoutSet } from './api'
import type { ExerciseHistory } from './history'
import { translator } from './i18n/i18n'
import {
  compareSessions,
  exerciseLines,
  groupSets,
  sessionMinutes,
  sessionTotals,
  stillAsStarted,
  volumeKg,
  withTick,
} from './sessionSummary'

const BENCH = 1
const DIPS = 2
const SQUAT = 3

function sets(...pairs: [number, number][]): WorkoutSet[] {
  return pairs.map(([reps, weight]) => ({ reps, weight_kg: weight }))
}

function workout(...blocks: [number, [number, number][]][]): Workout {
  return {
    id: 9,
    performed_on: '2026-12-22',
    note: null,
    exercises: blocks.map(([exerciseId, pairs]) => ({
      exercise_id: exerciseId,
      exercise_name: `E${exerciseId}`,
      sets: sets(...pairs),
    })),
  }
}

function history(last: WorkoutSet[] | null, best: WorkoutSet | null): ExerciseHistory {
  return {
    last: last && { workout_id: 3, performed_on: '2026-12-19', sets: last },
    best: best && { ...best, workout_id: 3, performed_on: '2026-12-19' },
  }
}

describe('volume', () => {
  it('is weight × reps; bodyweight sets add none', () => {
    expect(volumeKg(sets([8, 60], [8, 60], [10, 0]))).toBe(960)
  })

  it('has no float noise', () => {
    expect(volumeKg(sets([3, 0.1], [3, 0.2]))).toBe(0.9)
  })

  it('is 0 without sets', () => {
    expect(volumeKg([])).toBe(0)
  })
})

describe('sessionTotals', () => {
  it('counts blocks and sets, and sums the volume', () => {
    const totals = sessionTotals(workout([BENCH, [[8, 60], [8, 60]]], [DIPS, [[12, 0]]], [BENCH, [[5, 62.5]]]))

    expect(totals).toEqual({ exercises: 3, sets: 4, volumeKg: 1272.5 })
  })
})

describe('compareSessions', () => {
  it('is up with a heavier best set, down with a lighter one', () => {
    expect(compareSessions(sets([8, 60], [8, 60], [8, 60]), sets([8, 57.5], [8, 57.5], [8, 57.5]))).toBe('up')
    expect(compareSessions(sets([8, 55]), sets([5, 57.5]))).toBe('down')
  })

  it('at the same best set, goes by volume', () => {
    expect(compareSessions(sets([8, 60], [8, 60], [8, 60]), sets([8, 60], [8, 60]))).toBe('up')
    expect(compareSessions(sets([8, 60], [6, 60]), sets([8, 60], [8, 60]))).toBe('down')
  })

  it('compares bodyweight sets by reps', () => {
    expect(compareSessions(sets([12, 0], [10, 0]), sets([12, 0], [8, 0]))).toBe('up')
    expect(compareSessions(sets([10, 0]), sets([12, 0]))).toBe('down')
  })

  it('is the same for the same sets, in any order', () => {
    expect(compareSessions(sets([8, 60], [6, 70]), sets([6, 70], [8, 60]))).toBe('same')
  })

  it('handles an empty side', () => {
    expect(compareSessions(sets([8, 60]), [])).toBe('up')
    expect(compareSessions([], sets([8, 60]))).toBe('down')
    expect(compareSessions([], [])).toBe('same')
  })
})

describe('exerciseLines', () => {
  it('merges the blocks of an exercise, in the order it first appears', () => {
    const lines = exerciseLines(workout([BENCH, [[8, 60]]], [DIPS, [[12, 0]]], [BENCH, [[6, 60]]]), new Map())

    expect(lines.map((line) => [line.exerciseId, line.sets.length])).toEqual([
      [BENCH, 2],
      [DIPS, 1],
    ])
  })

  it('compares with last time, and says nothing without it', () => {
    const histories = new Map([
      [BENCH, history(sets([8, 57.5], [8, 57.5]), { reps: 8, weight_kg: 57.5 })],
      [DIPS, history(null, null)],
    ])

    const lines = exerciseLines(workout([BENCH, [[8, 60], [8, 60]]], [DIPS, [[12, 0]]], [SQUAT, [[5, 100]]]), histories)

    expect(lines.map((line) => [line.exerciseId, line.trend, line.last?.length ?? null])).toEqual([
      [BENCH, 'up', 2],
      [DIPS, null, null], // never done before
      [SQUAT, null, null], // history not loaded
    ])
  })

  it('marks a record only above the best before, and none the first time', () => {
    const histories = new Map([
      [BENCH, history(sets([8, 57.5]), { reps: 5, weight_kg: 62.5 })],
      [DIPS, history(sets([10, 0]), { reps: 10, weight_kg: 0 })],
      [SQUAT, history(null, null)],
    ])

    const lines = exerciseLines(
      workout([BENCH, [[8, 60]]], [DIPS, [[12, 0]]], [SQUAT, [[5, 100]]], [BENCH, [[3, 65]]]),
      histories,
    )

    expect(lines.map((line) => [line.exerciseId, line.record])).toEqual([
      [BENCH, true], // 3 × 65 kg in its second block beats 5 × 62.5 kg
      [DIPS, true],
      [SQUAT, false],
    ])
    // Better than last time, yet no record: the best was earlier
    expect(exerciseLines(workout([BENCH, [[8, 60]]]), histories)[0]).toMatchObject({ trend: 'up', record: false })
  })
})

describe('stillAsStarted', () => {
  const day: ProgramDay = {
    id: 4,
    position: 1,
    name: 'Push',
    exercises: [
      { exercise_id: BENCH, exercise_name: 'E1', sets: 2, reps: 5, weight_kg: 65 },
      { exercise_id: DIPS, exercise_name: 'E2', sets: 1, reps: 10, weight_kg: 0 },
    ],
  }
  const started = (...blocks: [number, [number, number][]][]): Workout => ({
    ...workout(...blocks),
    program_id: 2,
    program_day_id: 4,
  })

  it('is true for the copy Start made of the day', () => {
    expect(stillAsStarted(started([BENCH, [[5, 65], [5, 65]]], [DIPS, [[10, 0]]]), day)).toBe(true)
  })

  it('is false once anything was logged into it', () => {
    expect(stillAsStarted(started([BENCH, [[5, 65], [4, 65]]], [DIPS, [[10, 0]]]), day)).toBe(false)
    expect(stillAsStarted(started([BENCH, [[5, 65], [5, 65], [5, 65]]], [DIPS, [[10, 0]]]), day)).toBe(false)
    expect(stillAsStarted(started([BENCH, [[5, 65], [5, 65]]]), day)).toBe(false)
    expect(stillAsStarted(started([DIPS, [[10, 0]]], [BENCH, [[5, 65], [5, 65]]]), day)).toBe(false)
  })

  it('is false without the day, or for a workout of another day or none', () => {
    const copy = started([BENCH, [[5, 65], [5, 65]]], [DIPS, [[10, 0]]])

    expect(stillAsStarted(copy, null)).toBe(false)
    expect(stillAsStarted({ ...copy, program_day_id: 5 }, day)).toBe(false)
    expect(stillAsStarted({ ...copy, program_day_id: null }, day)).toBe(false)
  })
})

describe('groupSets', () => {
  it('joins equal sets in a row', () => {
    expect(groupSets(sets([8, 60], [8, 60], [6, 60], [8, 60]))).toEqual([
      { reps: 8, weight_kg: 60, count: 2 },
      { reps: 6, weight_kg: 60, count: 1 },
      { reps: 8, weight_kg: 60, count: 1 },
    ])
    expect(groupSets([])).toEqual([])
  })
})

describe('sessionMinutes', () => {
  // Local times, as the editor stamps them
  const at = (hours: number, minutes: number, day = 22) => new Date(2026, 11, day, hours, minutes).toISOString()

  const ticked = (first: string, last: string, count = 3) => ({ ticks: { first, last }, ticked: count })

  it('is the whole minutes from the first tick to the last', () => {
    expect(sessionMinutes(ticked(at(18, 5), at(18, 57)), '2026-12-22')).toBe(52)
    expect(sessionMinutes(ticked(at(18, 0), at(19, 30), 2), '2026-12-22')).toBe(90)
  })

  it('is unknown below two sets ticked, or ticks a minute apart', () => {
    expect(sessionMinutes({ ticks: null, ticked: 0 }, '2026-12-22')).toBeNull()
    // One set ticked, another ticked and unticked later: still one set
    expect(sessionMinutes(ticked(at(18, 5), at(18, 40), 1), '2026-12-22')).toBeNull()
    expect(sessionMinutes(ticked(at(18, 5), at(18, 5)), '2026-12-22')).toBeNull()
  })

  it('is unknown for ticks on another day than the workout', () => {
    expect(sessionMinutes(ticked(at(18, 5), at(18, 50)), '2026-12-21')).toBeNull()
    expect(sessionMinutes(ticked(at(23, 30, 21), at(0, 20)), '2026-12-22')).toBeNull()
  })

  it('is unknown for unreadable times', () => {
    expect(sessionMinutes(ticked('soon', at(18, 5)), '2026-12-22')).toBeNull()
  })
})

describe('withTick', () => {
  it('keeps the first tick and moves the last', () => {
    const first = withTick(null, new Date('2026-12-22T16:00:00Z'))
    const second = withTick(first, new Date('2026-12-22T16:40:00Z'))

    expect(first).toEqual({ first: '2026-12-22T16:00:00.000Z', last: '2026-12-22T16:00:00.000Z' })
    expect(second).toEqual({ first: '2026-12-22T16:00:00.000Z', last: '2026-12-22T16:40:00.000Z' })
  })
})

describe('the words for it', () => {
  it('has the Romanian plural forms', () => {
    const t = translator('ro')

    expect([1, 3, 20].map((count) => t('summary.minutes', { count }))).toEqual(['1 minut', '3 minute', '20 de minute'])
    expect([1, 2, 21].map((count) => t('summary.records', { count }))).toEqual([
      '1 record nou',
      '2 recorduri noi',
      '21 de recorduri noi',
    ])
  })
})
