/** Catalog exercises in the editors: what they are, and the user's copy of one. */
import { ApiError, copyCatalogExercise, fetchExercises } from './api'
import type { CatalogExercise, Exercise } from './api'
import { catalogLanguage, catalogName } from './catalog'
import { ownNamed } from './exerciseSearch'
import type { Locale, MessageKey } from './i18n/i18n'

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

/** What a catalog exercise is, in a few words: its main muscles and its equipment. */
export function details(item: CatalogExercise): string {
  return [item.primary_muscles.join(', '), item.equipment].filter(Boolean).join(' · ')
}
