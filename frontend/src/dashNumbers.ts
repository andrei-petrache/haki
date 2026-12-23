/** The dashboard's sums; no React, no fetch. */

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

/** The second half of the values against the first, in percent; null with nothing to compare to. */
export function change(values: number[]): number | null {
  const half = Math.floor(values.length / 2)
  const before = sum(values.slice(0, half))
  if (before === 0) return null
  return Math.round((100 * (sum(values.slice(half)) - before)) / before)
}

/** The mean of the logged days among these; null when there is none. */
export function meanLogged(days: { logged: boolean; kcal: number }[]): number | null {
  const logged = days.filter((day) => day.logged)
  return logged.length === 0 ? null : sum(logged.map((day) => day.kcal)) / logged.length
}

/** Points for a line in a 100 × 100 box, top at 0; `pad` leaves room above and below. */
export function linePoints(values: number[], low = Math.min(...values), high = Math.max(...values)): [number, number][] {
  const span = high - low || 1
  return values.map((value, i) => [
    values.length === 1 ? 100 : (100 * i) / (values.length - 1),
    high === low ? 60 : 100 - (100 * (value - low)) / span,
  ])
}
