import { useEffect, useState } from 'react'
import { fetchProgram, fetchPrograms, fetchWorkouts } from './api'
import type { Program, ProgramDay, WorkoutSummary } from './api'
import { localDateString } from './format'
import { dayAfter, programToFollow } from './nextDay'

/** The day to start, or today's workout from the program, to open again. */
export type Next =
  | { kind: 'next'; program: Program; day: ProgramDay }
  | { kind: 'today'; program: Program; day: ProgramDay; workoutId: number }
  // Loaded, and no program to follow
  | { kind: 'none' }

/** What Today shows of training: the next day of the program and the newest workouts. */
export type Training = { next: Next; workouts: WorkoutSummary[] }

/**
 * 'loading' until the answer; null when it fails (a shortcut: Training still
 * has everything). A new `version` looks again, keeping what is shown.
 */
export function useTraining(token: string, version: number): Training | 'loading' | null {
  const [training, setTraining] = useState<Training | 'loading' | null>('loading')

  useEffect(() => {
    let cancelled = false
    const today = localDateString()
    Promise.all([fetchWorkouts(token), fetchPrograms(token)])
      .then(async ([workouts, programs]): Promise<Training> => {
        const follow = programToFollow(workouts, programs, today)
        if (!follow) return { next: { kind: 'none' }, workouts }
        const program = await fetchProgram(token, follow.programId)
        const done = program.days.find((day) => day.id === follow.lastDayId)
        if (follow.todayWorkoutId !== null && done) {
          return { next: { kind: 'today', program, day: done, workoutId: follow.todayWorkoutId }, workouts }
        }
        const day = dayAfter(program, follow.lastDayId)
        return { next: day ? { kind: 'next', program, day } : { kind: 'none' }, workouts }
      })
      .then((found) => {
        if (!cancelled) setTraining(found)
      })
      .catch(() => {
        if (!cancelled) setTraining(null)
      })
    return () => {
      cancelled = true
    }
  }, [token, version])

  return training
}
