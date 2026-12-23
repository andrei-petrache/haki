/**
 * What to put on each side of a barbell. The standard bar and plates of a
 * gym; no React, no fetch.
 */
import type { Exercise } from './api'
import type { WeightUnit } from './units'

const RACK: Record<WeightUnit, { bar: number; plates: number[] }> = {
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] },
  lb: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5] },
}

export type Load = { bar: number; perSide: number[] }

/** The plates for one side, heaviest first; null when they cannot make this weight. */
export function platesFor(weight: number, unit: WeightUnit): Load | null {
  const { bar, plates } = RACK[unit]
  if (!(weight >= bar)) return null
  let left = (weight - bar) / 2
  const perSide: number[] = []
  for (const plate of plates) {
    while (left >= plate) {
      perSide.push(plate)
      left -= plate
    }
  }
  return left === 0 ? { bar, perSide } : null
}

/**
 * Loaded on both ends of a straight bar. By the catalog when it knows, by the
 * name when it was typed in by hand; not a T-bar or a landmine, loaded on one
 * end, nor a bar of another weight.
 */
export function isBarbell(exercise: Exercise | undefined): boolean {
  if (!exercise || /landmine|t-bar|bara (t|v|ez|hexagonal)/i.test(exercise.name)) return false
  return exercise.equipment ? exercise.equipment === 'barbell' : /barbell|cu bar[aă]/i.test(exercise.name)
}
