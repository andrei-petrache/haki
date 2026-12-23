import { useEffect, useState } from 'react'
import { describeError, fetchProgress } from './api'
import type { Progress } from './api'
import { localDateString } from './format'

export type LoadedProgress = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; progress: Progress }

/** The last twelve weeks of training, up to today. */
export function useProgress(token: string): LoadedProgress {
  const [loaded, setLoaded] = useState<LoadedProgress>({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    fetchProgress(token, localDateString())
      .then((progress) => {
        if (!cancelled) setLoaded({ kind: 'ok', progress })
      })
      .catch((err) => {
        if (!cancelled) setLoaded({ kind: 'error', message: describeError(err) })
      })
    return () => {
      cancelled = true
    }
  }, [token])

  return loaded
}
