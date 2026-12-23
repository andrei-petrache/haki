import { useEffect, useState } from 'react'
import { describeError, fetchWeek } from './api'
import type { Week } from './api'

type Loaded = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; week: Week }

/**
 * The week from Monday. A new `version` loads it again, keeping what is
 * shown until the answer comes (no flash back to nothing), and after it
 * if the reload fails.
 */
export function useWeek(token: string, monday: string, version = 0): Loaded {
  const [loaded, setLoaded] = useState<{ monday: string; value: Loaded } | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchWeek(token, monday)
      .then((week) => {
        if (!cancelled) setLoaded({ monday, value: { kind: 'ok', week } })
      })
      .catch((err) => {
        if (cancelled) return
        // A failed reload of the same week keeps the totals already shown
        setLoaded((prev) =>
          prev?.monday === monday && prev.value.kind === 'ok'
            ? prev
            : { monday, value: { kind: 'error', message: describeError(err) } },
        )
      })
    return () => {
      cancelled = true
    }
  }, [token, monday, version])
  return loaded && loaded.monday === monday ? loaded.value : { kind: 'loading' }
}
