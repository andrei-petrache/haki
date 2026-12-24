/**
 * The numbers of the summary shown after a new workout is saved: totals,
 * each exercise against last time, records, and how long the sets took.
 * Only from what the app already has (the saved workout and the history of
 * its exercises); nothing here guesses. No React, no fetch.
 */
import type { ProgramDay, Workout, WorkoutSet } from './api'
import { localDateString } from './format'
import { beats, recordPositions, topSet } from './history'
import type { ExerciseHistory } from './history'
import { workingSets } from './warmup'

/** This session against the last one with the same exercise. */
export type Trend = 'up' | 'same' | 'down'

export type ExerciseLine = {
  exerciseId: number
  name: string
  /** Its sets in this workout without the warm-ups, from every block that has it, in order */
  sets: WorkoutSet[]
  /** Its sets last time; null when there was none or it could not load */
  last: WorkoutSet[] | null
  /** null without a last time to compare with */
  trend: Trend | null
  /** Its best set beats every earlier one */
  record: boolean
}

export type SessionTotals = {
  /** Blocks, as the workout list counts them */
  exercises: number
  sets: number
  /** Weight × reps over every set, in kg; bodyweight sets (0 kg) add none */
  volumeKg: number
}

/** When the first and the last set were ticked done, ISO 8601. */
export type SessionTimes = { first: string; last: string }

/** What the editor knows of the time at Save: the tick times, and how many sets are ticked. */
export type SessionTiming = { ticks: SessionTimes | null; ticked: number }

/** Weight × reps, summed; rounded to the gram against float noise. */
export function volumeKg(sets: WorkoutSet[]): number {
  const total = sets.reduce((sum, set) => sum + set.reps * set.weight_kg, 0)
  return Math.round(total * 1000) / 1000
}

export function sessionTotals(workout: Workout): SessionTotals {
  const sets = workout.exercises.flatMap((item) => workingSets(item.sets))
  return { exercises: workout.exercises.length, sets: sets.length, volumeKg: volumeKg(sets) }
}

function totalReps(sets: WorkoutSet[]): number {
  return sets.reduce((sum, set) => sum + set.reps, 0)
}

/**
 * Whether these sets beat last time's: first the best set (heavier, or as
 * heavy with more reps, the rule records use), then, with the same best
 * set, the volume, then the reps (which is how bodyweight sets compare).
 */
export function compareSessions(now: WorkoutSet[], last: WorkoutSet[]): Trend {
  const top = topSet(now)
  const lastTop = topSet(last)
  if (top && lastTop) {
    if (beats(top, lastTop)) return 'up'
    if (beats(lastTop, top)) return 'down'
  } else if (top || lastTop) {
    return top ? 'up' : 'down'
  }
  const byVolume = Math.sign(volumeKg(now) - volumeKg(last))
  const byReps = Math.sign(totalReps(now) - totalReps(last))
  const sign = byVolume !== 0 ? byVolume : byReps
  return sign > 0 ? 'up' : sign < 0 ? 'down' : 'same'
}

/**
 * One line per exercise, in the order it first appears. histories: the
 * history of each exercise before this workout, by exercise id; an
 * exercise missing from it gets no comparison and no record.
 */
export function exerciseLines(
  workout: Workout,
  histories: ReadonlyMap<number, ExerciseHistory>,
): ExerciseLine[] {
  const bests = new Map([...histories].map(([id, history]) => [id, history.best]))
  const recordBlocks = new Set(
    [...recordPositions(workout, bests)].map((position) => Number(position.split('.')[0])),
  )
  const lines = new Map<number, ExerciseLine>()
  workout.exercises.forEach((item, block) => {
    const sets = workingSets(item.sets)
    if (sets.length === 0) return
    let line = lines.get(item.exercise_id)
    if (!line) {
      const last = histories.get(item.exercise_id)?.last?.sets ?? null
      line = {
        exerciseId: item.exercise_id,
        name: item.exercise_name,
        sets: [],
        last: last && last.length > 0 ? last : null,
        trend: null,
        record: false,
      }
      lines.set(item.exercise_id, line)
    }
    line.sets.push(...sets)
    if (recordBlocks.has(block)) line.record = true
  })
  return [...lines.values()].map((line) => ({
    ...line,
    trend: line.last ? compareSessions(line.sets, line.last) : null,
  }))
}

/**
 * Whether a saved workout is still exactly what Start made of its program
 * day (every planned set copied as one logged set, in the day's order):
 * nothing logged into it yet, so its next save is the session's first and
 * gets a summary. Read from the server's copy, so a reload changes nothing.
 * A plan edited since, or a day not loaded, says no: no summary.
 */
export function stillAsStarted(workout: Workout, day: ProgramDay | null): boolean {
  if (!day || workout.program_day_id !== day.id) return false
  if (workout.exercises.length !== day.exercises.length) return false
  return workout.exercises.every((item, index) => {
    const plan = day.exercises[index]
    return (
      item.exercise_id === plan.exercise_id &&
      item.sets.length === plan.sets &&
      item.sets.every((set) => set.reps === plan.reps && (plan.weight_kg === 0 || set.weight_kg === plan.weight_kg))
    )
  })
}

/** A run of equal sets in a row: "3 × 8 × 60 kg" for count 3. */
export type SetGroup = WorkoutSet & { count: number }

/** Sets as runs of equal ones, in order: 8×60, 8×60, 6×60 → 2 of 8×60, 1 of 6×60. */
export function groupSets(sets: WorkoutSet[]): SetGroup[] {
  const groups: SetGroup[] = []
  for (const set of sets) {
    const previous = groups.at(-1)
    if (previous && previous.reps === set.reps && previous.weight_kg === set.weight_kg) previous.count++
    else groups.push({ ...set, count: 1 })
  }
  return groups
}

/**
 * Whole minutes from the first set ticked done to the last, or null when
 * that is not known: fewer than two sets ticked, ticks less than a minute
 * apart, or ticks on another day than the one the workout is saved on
 * (typed in afterwards, or a draft left open overnight).
 */
export function sessionMinutes(timing: SessionTiming, performedOn: string): number | null {
  const times = timing.ticks
  if (!times || timing.ticked < 2) return null
  const first = new Date(times.first)
  const last = new Date(times.last)
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime())) return null
  if (localDateString(first) !== performedOn || localDateString(last) !== performedOn) return null
  const minutes = Math.round((last.getTime() - first.getTime()) / 60_000)
  return minutes >= 1 ? minutes : null
}

/** The tick times after one more tick at `at`. */
export function withTick(times: SessionTimes | null, at: Date): SessionTimes {
  const iso = at.toISOString()
  return { first: times?.first ?? iso, last: iso }
}
