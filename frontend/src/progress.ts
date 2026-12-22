/** The progress screen without React: scales, changes and month names. */
import { parseDay } from './format'
import { activeLocale } from './i18n/i18n'
import type { TopSet } from './api'

/** What an exercise's line follows: the weight, or reps when it is always done without any. */
export function measureOf(points: TopSet[]): 'weight' | 'reps' {
  return points.some((point) => point.weight_kg > 0) ? 'weight' : 'reps'
}

export function valueOf(point: TopSet, measure: 'weight' | 'reps'): number {
  return measure === 'weight' ? point.weight_kg : point.reps
}

/** From the first top set to the last; null with fewer than two days. */
export function gain(points: TopSet[], measure: 'weight' | 'reps'): number | null {
  if (points.length < 2) return null
  return valueOf(points[points.length - 1], measure) - valueOf(points[0], measure)
}

/**
 * Where each point goes in a width × height box: by date, so a break shows
 * as a longer line, and between the lowest and highest value. A flat line
 * runs through the middle.
 */
export function place(
  points: TopSet[],
  measure: 'weight' | 'reps',
  box: { width: number; height: number; pad: number },
): { x: number; y: number }[] {
  const days = points.map((point) => parseDay(point.performed_on).getTime())
  const values = points.map((point) => valueOf(point, measure))
  const [first, last] = [days[0], days[days.length - 1]]
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const across = box.width - 2 * box.pad
  const down = box.height - 2 * box.pad
  return points.map((_, i) => ({
    x: last === first ? box.width / 2 : box.pad + ((days[i] - first) / (last - first)) * across,
    y: high === low ? box.height / 2 : box.pad + ((high - values[i]) / (high - low)) * down,
  }))
}

/** "December" / "decembrie". */
export function monthName(day: string): string {
  return parseDay(day).toLocaleDateString(activeLocale() === 'en' ? 'en-GB' : activeLocale(), { month: 'long' })
}
