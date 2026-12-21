import type { Program, ProgramDay, ProgramSummary, WorkoutSummary } from './api'

export type Follow = {
  programId: number
  // The day of the newest workout started from it (null: none yet)
  lastDayId: number | null
  // That workout, when it is today's: the card opens it instead of starting
  // another (nothing marks a workout done, so "last done" is "last started")
  todayWorkoutId: number | null
}

/**
 * The program to train from next, and the day last done in it: the program
 * of the newest workout started from one; else the only program, if it has
 * days (none done yet). Several programs and none started: no guess.
 *
 * `workouts` are one page, newest first, as GET /workouts lists them: past
 * a page of workouts logged by hand, the program is no longer seen. A
 * workout's link to its program goes when its day is deleted or replaced
 * (a program edited without day ids, or deleted); an older program's, or
 * none, is followed then.
 */
export function programToFollow(workouts: WorkoutSummary[], programs: ProgramSummary[], today: string): Follow | null {
  const last = workouts.find((workout) => workout.program_id !== null)
  if (last && last.program_id !== null) {
    return {
      programId: last.program_id,
      lastDayId: last.program_day_id,
      todayWorkoutId: last.performed_on === today ? last.id : null,
    }
  }
  if (programs.length === 1 && programs[0].day_count > 0) {
    return { programId: programs[0].id, lastDayId: null, todayWorkoutId: null }
  }
  return null
}

/**
 * The day after the one last done, by position, back to the first after
 * the last. The first day when none was done, or the one done is gone.
 */
export function dayAfter(program: Program, lastDayId: number | null): ProgramDay | null {
  const days = [...program.days].sort((a, b) => a.position - b.position)
  if (days.length === 0) return null
  const index = days.findIndex((day) => day.id === lastDayId)
  return index === -1 ? days[0] : days[(index + 1) % days.length]
}
