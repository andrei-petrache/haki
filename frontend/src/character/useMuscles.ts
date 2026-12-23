import { useEffect, useState } from 'react'
import { describeError, fetchMuscles } from '../api'
import type { Muscles } from '../api'
import { localDateString } from '../format'

export type LoadedMuscles =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; character: Muscles }

/** The character as it is today. */
export function useMuscles(token: string): LoadedMuscles {
  const [loaded, setLoaded] = useState<LoadedMuscles>({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    fetchMuscles(token, localDateString())
      .then((character) => {
        if (!cancelled) setLoaded({ kind: 'ok', character })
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
