/**
 * Small pure helpers for the catalog pickers. No React, no fetch.
 */
import type { CatalogLanguage } from './api'
import type { Locale, MessageKey } from './i18n/i18n'

/** The catalog's language for the app's: the two are the same today. */
export function catalogLanguage(locale: Locale): CatalogLanguage {
  return locale === 'ro' ? 'ro' : 'en'
}

/** An item's name in the language, English where it has no Romanian one. */
export function catalogName(item: { name: string; name_ro: string | null }, locale: Locale): string {
  return locale === 'ro' && item.name_ro ? item.name_ro : item.name
}

/**
 * The catalog's sources (GET /catalog/sources, by their stable key) under
 * a short name in the app's language, for the credit line under catalog
 * results. The full name and the licence stay on the Credits screen.
 */
const SOURCE_LABELS: Record<string, MessageKey> = {
  'usda-fdc-sr-legacy': 'source.usda',
  'haki-ro-staples': 'source.hakiRoStaples',
  'free-exercise-db': 'source.freeExerciseDb',
}

/** A source's short name; the API's own name for a source the app does not know yet. */
export function sourceLabel(source: { key: string; name: string }, t: (key: MessageKey) => string): string {
  const label = SOURCE_LABELS[source.key]
  return label ? t(label) : source.name
}

/** A search box's text as the API's q: spaces around and between words tidied. */
export function searchText(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}
