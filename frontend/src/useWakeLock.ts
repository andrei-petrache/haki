import { useEffect } from 'react'

/**
 * Keeps the screen on while the component shows, for a phone on the bench
 * between sets. The browser lets go of it when the app is hidden, so it is
 * asked for again on the way back. Without support, nothing happens.
 */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let gone = false
    let lock: WakeLockSentinel | null = null
    const ask = () => {
      if (document.hidden) return
      navigator.wakeLock.request('screen').then(
        (got) => {
          if (gone) void got.release()
          else lock = got
        },
        // Refused, e.g. by the battery saver: the screen goes off as usual
        () => {},
      )
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
}
