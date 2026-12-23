/**
 * Portions without React: "2 eggs" instead of 100 g. A catalog portion has
 * names for one and for several in both languages; a user's own has one
 * name in their words, shown as "2 × slice". Entries store grams and a
 * copy of the names, so a portion changed later never changes them.
 */
import type { TypedAmount } from './typedAmount'
import type { EntryPortion, Portion } from './api'
import { formatCount } from './format'
import type { Locale } from './i18n/i18n'

/** The most of one portion a single entry may count (the API's limit). */
export const MAX_COUNT = 1000

/**
 * A portion's name for a count, in the UI language, without the count:
 * "eggs", "de ouă" (Romanian adds "de" from 20 on: "20 de ouă", "120 de
 * ouă", but "3 ouă" and "101 ouă"). A user's own: its one name.
 */
export function portionName(portion: Omit<EntryPortion, 'count'>, count: number, locale: Locale): string {
  if (isOwn(portion)) return portion.name
  const form = new Intl.PluralRules(locale).select(count)
  if (locale === 'ro' && portion.name_ro) {
    const plural = portion.name_plural_ro ?? portion.name_ro
    if (form === 'one') return portion.name_ro
    return form === 'few' ? plural : `de ${plural}`
  }
  return form === 'one' ? portion.name : (portion.name_plural ?? portion.name)
}

/** The same with the count: "2 eggs", "20 de ouă", "2 × slice". */
export function portionLabel(portion: Omit<EntryPortion, 'count'>, count: number, locale: Locale): string {
  const separator = isOwn(portion) ? ' × ' : ' '
  return `${formatCount(count)}${separator}${portionName(portion, count, locale)}`
}

/** A user's own portion has only the one name, in their words. */
function isOwn(portion: Omit<EntryPortion, 'count'>): boolean {
  return !portion.name_plural && !portion.name_ro && !portion.name_plural_ro
}

/** Grams of a count of a portion, to one decimal as the API stores them. */
export function gramsFor(portion: { grams: number }, count: number): number {
  return Math.round(portion.grams * count * 10) / 10
}

/** What an entry remembers of a portion: its names and the count. */
export function entryPortion(portion: Portion, count: number): EntryPortion {
  return {
    count,
    name: portion.name,
    name_plural: portion.name_plural,
    name_ro: portion.name_ro,
    name_plural_ro: portion.name_plural_ro,
  }
}

/** The food's portion an entry was counted in, matched by its names. */
export function findPortion(portions: Portion[], used: EntryPortion | null | undefined): Portion | null {
  if (!used) return null
  return (
    portions.find(
      (p) =>
        p.name === used.name &&
        (p.name_plural ?? null) === (used.name_plural ?? null) &&
        (p.name_ro ?? null) === (used.name_ro ?? null),
    ) ?? null
  )
}

/**
 * Whether two portions are the same one: the user's own by id, the
 * catalog's (no id) by their names. A reload gives new objects for both.
 */
export function samePortion(a: Portion | null, b: Portion | null): boolean {
  if (a === null || b === null) return a === b
  if (a.id !== null || b.id !== null) return a.id === b.id
  return a.name === b.name && a.name_plural === b.name_plural && a.name_ro === b.name_ro
}

export type Amount = { portion: Portion | null; count: number; grams: number }

/**
 * Where a food's amount starts: as last time (in its portion when that
 * portion is still there), else 100 g, its portions one tap away. Never a
 * portion unasked: the catalog's first can be an ounce or a cup.
 */
export function startAmount(
  portions: Portion[],
  last: { grams: number; portion?: EntryPortion | null } | null | undefined,
  typed: TypedAmount | null = null,
): Amount {
  if (typed && 'grams' in typed) return { portion: null, count: 0, grams: typed.grams }
  if (typed) {
    // "2" of what was counted last time, else of the first one offered: asked
    // for in pieces, with its name and grams shown beside the number
    const counted = findPortion(portions, last?.portion) ?? offeredPortions(portions, null)[0]
    if (counted) return { portion: counted, count: typed.count, grams: gramsFor(counted, typed.count) }
  }
  if (last) {
    const portion = findPortion(portions, last.portion)
    if (portion && last.portion) return { portion, count: last.portion.count, grams: gramsFor(portion, last.portion.count) }
    return { portion: null, count: 0, grams: last.grams }
  }
  return { portion: null, count: 0, grams: 100 }
}

/** Catalog portions offered beside grams; the user's own are all offered. */
export const MAX_CATALOG_UNITS = 3

/**
 * The portions to choose from: every one of the user's own, the catalog's
 * first few, and the one last used wherever it is in the list.
 */
export function offeredPortions(portions: Portion[], lastUsed: Portion | null): Portion[] {
  const own = portions.filter((p) => p.id !== null)
  const catalog = portions.filter((p) => p.id === null).slice(0, MAX_CATALOG_UNITS)
  const offered = [...own, ...catalog]
  return lastUsed && !offered.includes(lastUsed) ? [...offered, lastUsed] : offered
}

/**
 * Last time's amount as the food stands now: in its portion's current
 * grams (a slice corrected from 25 g to 32 g logs 32 g a slice), else the
 * grams logged then, when the portion is gone or there was none.
 */
export function lastAmount(
  portions: Portion[],
  last: { grams: number; portion?: EntryPortion | null },
): { grams: number; portion: EntryPortion | null } {
  const used = last.portion ?? null
  const portion = findPortion(portions, used)
  if (portion && used) return { grams: gramsFor(portion, used.count), portion: entryPortion(portion, used.count) }
  return { grams: last.grams, portion: used }
}

/** The stepper for a count: whole portions up or down, never below one. */
export function stepCount(count: number, direction: 1 | -1): number {
  const next = direction > 0 ? Math.floor(count) + 1 : Math.ceil(count) - 1
  return Math.min(MAX_COUNT, Math.max(1, next))
}
