/** Catalog exercises in the editors: what they are, and the user's copy of one. */
import { ApiError, copyCatalogExercise, fetchExercises } from './api'
import type { CatalogExercise, Exercise } from './api'
import { catalogLanguage, catalogName } from './catalog'
import { ownNamed } from './exerciseSearch'
import type { Locale, MessageKey } from './i18n/i18n'
import { MUSCLE_KEYS } from './week'

/** How long typing pauses before the catalog is searched */
export const SEARCH_DELAY_MS = 250

/**
 * The user's copy of a catalog exercise, and what to say about it: made now,
 * one they already had (200), or their own exercise of that name (409),
 * which is used instead. Any other failure is thrown.
 */
export async function takeCatalogExercise(
  token: string,
  item: CatalogExercise,
  locale: Locale,
  own: Exercise[],
): Promise<{ exercise: Exercise; said: MessageKey }> {
  try {
    const { item: exercise, created } = await copyCatalogExercise(token, item.id, catalogLanguage(locale))
    return { exercise, said: created ? 'catalog.exerciseAdded' : 'catalog.exerciseExisting' }
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      // Theirs has the name: use it. Look again if the editor's list is older.
      const name = catalogName(item, locale)
      const mine = ownNamed(own, name) ?? ownNamed(await fetchExercises(token).catch(() => []), name)
      if (mine) return { exercise: mine, said: 'catalog.exerciseTaken' }
    }
    throw err
  }
}

/** The catalog's equipment; "other" says nothing, so it is left out. */
const EQUIPMENT_KEYS: Record<string, MessageKey> = {
  barbell: 'equipment.barbell',
  dumbbell: 'equipment.dumbbell',
  machine: 'equipment.machine',
  cable: 'equipment.cable',
  'body only': 'equipment.body',
  kettlebells: 'equipment.kettlebell',
  bands: 'equipment.bands',
  'e-z curl bar': 'equipment.ez',
  'exercise ball': 'equipment.ball',
  'medicine ball': 'equipment.medicineBall',
}

/** What a catalog exercise is, in a few words: its main muscles and its equipment. */
export function details(item: CatalogExercise, t: (key: MessageKey) => string): string {
  const muscles = item.primary_muscles.map((muscle) => (MUSCLE_KEYS[muscle] ? t(MUSCLE_KEYS[muscle]) : muscle))
  const equipment = item.equipment && EQUIPMENT_KEYS[item.equipment]
  return [muscles.join(', '), equipment && t(equipment)].filter(Boolean).join(' · ')
}
