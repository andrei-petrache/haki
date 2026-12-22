/**
 * Finding one of the user's own exercises by what is typed: every word of
 * the query somewhere in the name, ignoring case and diacritics, so
 * "impins banca" finds "Împins la bancă".
 */
import type { Exercise } from './api'

/** Lower case without diacritics, for comparing names. */
export function foldName(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/**
 * The user's exercises that match, best first: names starting with the
 * query, then names with a word starting with it, then the rest, each by
 * name. An empty query gives them all, by name.
 */
export function matchOwn(own: Exercise[], query: string): Exercise[] {
  const words = foldName(query).split(/\s+/).filter(Boolean)
  const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  if (words.length === 0) return [...own].sort(byName)
  const whole = words.join(' ')
  const rank = (name: string): number => {
    if (name.startsWith(whole)) return 0
    if (name.split(/[\s,()/-]+/).some((word) => word.startsWith(words[0]))) return 1
    return 2
  }
  return own
    .map((exercise) => ({ exercise, name: foldName(exercise.name) }))
    .filter(({ name }) => words.every((word) => name.includes(word)))
    .sort((a, b) => rank(a.name) - rank(b.name) || byName(a.exercise, b.exercise))
    .map(({ exercise }) => exercise)
}

/** Whether the user already has an exercise by this name, as the API compares names. */
export function ownNamed(own: Exercise[], name: string): Exercise | undefined {
  const key = name.trim().toLowerCase()
  return own.find((exercise) => exercise.name.trim().toLowerCase() === key)
}

/**
 * Catalog results sorted out against the user's own exercises: those they
 * already have (copied from that catalog exercise, or by the same name)
 * stand for their own, which the search by name alone may have missed: a
 * copy named "Împins la piept cu bara", found in the catalog by "bench
 * press". The rest, in the catalog's order.
 */
export function sortOutCatalog<T extends { id: number }>(
  own: Exercise[],
  items: T[],
  nameOf: (item: T) => string,
): { theirs: Exercise[]; others: T[] } {
  const byCatalog = new Map<number, Exercise>()
  const byName = new Map<string, Exercise>()
  for (const exercise of own) {
    const from = exercise.catalog_exercise_id
    if (from != null && !byCatalog.has(from)) byCatalog.set(from, exercise)
    const key = foldName(exercise.name.trim())
    if (!byName.has(key)) byName.set(key, exercise)
  }
  const theirs: Exercise[] = []
  const others: T[] = []
  for (const item of items) {
    const mine = byCatalog.get(item.id) ?? byName.get(foldName(nameOf(item).trim()))
    if (!mine) others.push(item)
    else if (!theirs.includes(mine)) theirs.push(mine)
  }
  return { theirs, others }
}
