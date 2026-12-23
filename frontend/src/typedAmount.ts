import { MAX_GRAMS } from './logging'

/** What was typed with the food's name: grams, or how many of a portion */
export type TypedAmount = { grams: number } | { count: number }

/** A number this small without "g" counts pieces: "2 eggs", not 2 grams */
const FEWEST_GRAMS = 10

const NUMBER = '(\\d+(?:[.,]\\d+)?)'
const FIRST = new RegExp(`^${NUMBER}\\s*(g|gr|grame|grams?)?\\s+(?:de\\s+)?(.+)$`, 'i')
// Last, only with its unit: "lapte 3.5" is a name, "lapte 200 g" an amount
const LAST = new RegExp(`^(.+?)\\s+${NUMBER}\\s*(?:g|gr|grame|grams?)$`, 'i')

/** "150 g orez", "150 orez", "orez 150 g" or "2 eggs": the food, and how much of it. */
export function typedAmount(q: string): { text: string; amount: TypedAmount | null } {
  const text = q.trim()
  const first = FIRST.exec(text)
  const last = first ? null : LAST.exec(text)
  const number = Number((first?.[1] ?? last?.[2] ?? '0').replace(',', '.'))
  const food = first?.[3] ?? last?.[1]
  if (!food || number <= 0 || number > MAX_GRAMS) return { text, amount: null }
  const inGrams = last !== null || first?.[2] !== undefined || number >= FEWEST_GRAMS
  return { text: food, amount: inGrams ? { grams: number } : { count: number } }
}
