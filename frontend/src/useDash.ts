import { useEffect, useState } from 'react'
import { fetchProgress, fetchWeek, fetchWeights } from './api'
import type { Progress, WeekDay, WeightPoint } from './api'
import { localDateString, shiftDate } from './format'

export type Dash = {
  progress: Progress | null
  // The last fourteen days or so, oldest first, up to today
  days: WeekDay[]
  // A year of weigh-ins; null without the consent, or with body weight off
  weights: WeightPoint[] | null
}

/** What the dashboard's cards and charts are drawn from. Each part may be missing: its card says so. */
export function useDash(token: string, version: number): Dash | null {
  const [dash, setDash] = useState<Dash | null>(null)

  useEffect(() => {
    let cancelled = false
    const today = localDateString()
    const or = <T>(promise: Promise<T>) => promise.catch(() => null)
    void Promise.all([
      or(fetchProgress(token, today)),
      or(fetchWeek(token, shiftDate(today, -14))),
      or(fetchWeek(token, shiftDate(today, -7))),
      or(fetchWeek(token, today)),
      or(fetchWeights(token, shiftDate(today, -365), today)),
    ]).then(([progress, before, last, current, weights]) => {
      if (cancelled) return
      const days = [before, last, current].flatMap((week) => week?.days ?? [])
      setDash({ progress, days: days.filter((day) => day.date <= today && day.date > shiftDate(today, -14)), weights })
    })
    return () => {
      cancelled = true
    }
  }, [token, version])

  return dash
}
