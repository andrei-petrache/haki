/**
 * Warm-up sets: ticked and kept like the others, but in no record, total or
 * comparison, here as on the server.
 */
import type { WeightUnit } from './units'
import type { SetFields } from './workoutForm'

type Marked = { warmup?: boolean }

/** The sets that count. */
export function workingSets<T extends Marked>(sets: T[]): T[] {
  return sets.filter((set) => !set.warmup)
}

/** How many sets that count come before this one: its place among them. */
export function workingIndex(sets: Marked[], index: number): number {
  return workingSets(sets.slice(0, index)).length
}

/** How many warm-ups the exercise opens with. */
export function leadingWarmups(sets: Marked[]): number {
  const first = sets.findIndex((set) => !set.warmup)
  return first === -1 ? sets.length : first
}

// Lighter with more reps first, then closer to the working weight
const STEPS = [
  { part: 0.5, reps: 8 },
  { part: 0.7, reps: 5 },
  { part: 0.85, reps: 3 },
]
const ROUND: Record<WeightUnit, number> = { kg: 2.5, lb: 5 }

/** The nth warm-up for a working weight, as typed; its weight blank when that is. */
export function warmupSet(nth: number, weight: string, unit: WeightUnit): SetFields {
  const { part, reps } = STEPS[Math.min(nth, STEPS.length - 1)]
  const to = Number(weight.trim().replace(',', '.'))
  const known = weight.trim() !== '' && Number.isFinite(to)
  return {
    reps: String(reps),
    weight: known ? String(Math.round((to * part) / ROUND[unit]) * ROUND[unit]) : '',
    warmup: true,
  }
}
