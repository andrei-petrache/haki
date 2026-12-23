import type { PlannedExercise, WorkoutSet } from './api'
import { kgToUnit, unitToKg } from './units'
import type { WeightUnit } from './units'

/** The smallest step a pair of plates allows on most bars */
const STEP: Record<WeightUnit, number> = { kg: 2.5, lb: 5 }

/**
 * The weight to try, in kg: one step over last time's, once every planned
 * set was done at that weight for all its reps. Null otherwise, and for
 * exercises without a weight.
 */
export function nextWeight(
  planned: Pick<PlannedExercise, 'sets' | 'reps'> | null,
  last: WorkoutSet[] | null,
  unit: WeightUnit,
): { from: number; to: number } | null {
  if (!planned || !last || last.length === 0) return null
  const from = Math.max(...last.map((set) => set.weight_kg))
  if (from <= 0) return null
  const full = last.filter((set) => set.weight_kg === from && set.reps >= planned.reps)
  if (full.length < planned.sets) return null
  return { from, to: unitToKg(kgToUnit(from, unit) + STEP[unit], unit) }
}
