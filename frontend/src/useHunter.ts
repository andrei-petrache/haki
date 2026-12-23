import { useEffect, useState } from 'react'
import { fetchHunter } from './api'
import type { Hunter } from './api'
import { localDateString } from './format'

/** The level and what goes with it; null until it comes, or when it cannot. */
export function useHunter(token: string, version = 0): Hunter | null {
  const [hunter, setHunter] = useState<Hunter | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchHunter(token, localDateString())
      .then((found) => {
        if (!cancelled) setHunter(found)
      })
      // It goes with the page, it does not carry it: the rest still works
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [token, version])

  return hunter
}
