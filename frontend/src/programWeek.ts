import type { Program } from './api'

/** As the server does it (programs.py): every sixth week half the sets */
const EASY_EVERY_WEEKS = 6

/**
 * Which week of a program of so many weeks the next workout is in, or today's
 * when it is already started. Counted in workouts, not days on the calendar.
 * Null for a program with no end, or one already finished.
 */
export function programWeek(program: Program, startedToday = false): { week: number; weeks: number; easy: boolean } | null {
  if (!program.weeks || program.days.length === 0) return null
  const before = Math.max(0, (program.sessions_done ?? 0) - (startedToday ? 1 : 0))
  const week = Math.floor(before / program.days.length) + 1
  return week > program.weeks ? null : { week, weeks: program.weeks, easy: week % EASY_EVERY_WEEKS === 0 }
}
