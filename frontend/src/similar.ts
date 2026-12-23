import type { CatalogExercise } from './api'

/** How many are offered instead of an exercise */
export const SIMILAR_SHOWN = 6

/**
 * What can stand in for an exercise when its bench or machine is taken: the
 * same main muscle, those that move alike first (push or pull, one joint or
 * several), then those with other equipment, which is likelier to be free.
 */
export function similarTo(of: CatalogExercise, all: CatalogExercise[]): CatalogExercise[] {
  const muscle = of.primary_muscles[0]
  const score = (item: CatalogExercise) =>
    (item.force === of.force ? 2 : 0) + (item.mechanic === of.mechanic ? 2 : 0) + (item.equipment !== of.equipment ? 1 : 0)
  return all
    .filter((item) => item.id !== of.id && item.category === of.category && item.primary_muscles.includes(muscle))
    .toSorted((a, b) => score(b) - score(a))
    .slice(0, SIMILAR_SHOWN)
}
