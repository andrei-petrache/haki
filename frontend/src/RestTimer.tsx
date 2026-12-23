import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from './i18n/context'
import { canAskNotice, clearRestNotice, noticeRestOver } from './restNotice'
import { REST_PRESETS, REST_STEP, formatClock, remainingPart, remainingSeconds, restStore } from './restTimer'

function useRest() {
  return useSyncExternalStore(restStore.subscribe, restStore.get)
}

const TICK_MS = 250
/** "Rest over" says so this long, then leaves by itself */
const OVER_MS = 2 * 60_000

function subscribeTicks(onTick: () => void): () => void {
  const id = window.setInterval(onTick, TICK_MS)
  return () => window.clearInterval(id)
}

const noTicks = () => () => {}

/** Now, to a quarter of a second, refreshed only while a rest runs. */
function useNow(running: boolean): number {
  return useSyncExternalStore(running ? subscribeTicks : noTicks, () =>
    running ? Math.floor(Date.now() / TICK_MS) * TICK_MS : 0,
  )
}

/**
 * The running rest, under the header on every screen: time left and Stop,
 * then "Rest over" for a while or until dismissed. Nothing when no rest was started.
 */
export function RestBar() {
  const { t } = useI18n()
  const rest = useRest()
  const now = useNow(rest !== null)
  const left = rest ? remainingSeconds(rest, now) : 0
  const buzzed = useRef<number | null>(null)

  // One short buzz when it ends, where phones allow it
  useEffect(() => {
    if (rest && left === 0 && Date.now() - rest.endsAt < OVER_MS && buzzed.current !== rest.endsAt) {
      buzzed.current = rest.endsAt
      navigator.vibrate?.(300)
      void noticeRestOver(t('rest.over'), t('rest.overNotice')).catch(() => {})
    }
  }, [rest, left, t])

  useEffect(() => {
    const clear = () => {
      if (!document.hidden) void clearRestNotice().catch(() => {})
    }
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])

  const past = rest !== null && now - rest.endsAt > OVER_MS
  useEffect(() => {
    if (past) restStore.stop()
  }, [past])

  if (!rest || past) return null
  const over = left === 0
  return (
    <section className={over ? 'rest-bar over' : 'rest-bar'} aria-label={t('rest.title')}>
      {/* The clock says it in words; this is for a glance from the bench */}
      <span className="rest-drain" aria-hidden="true" style={{ transform: `scaleX(${remainingPart(rest, now)})` }} />
      <span role="timer" className="rest-clock" aria-live={over ? 'assertive' : 'off'}>
        {over ? t('rest.over') : t('rest.left', { time: formatClock(left) })}
      </span>
      {!over && (
        <>
          <button
            type="button"
            className="secondary"
            aria-label={t('rest.shorter', { seconds: String(REST_STEP) })}
            onClick={() => restStore.adjust(-REST_STEP)}
          >
            −{REST_STEP} s
          </button>
          <button
            type="button"
            className="secondary"
            aria-label={t('rest.longer', { seconds: String(REST_STEP) })}
            onClick={() => restStore.adjust(REST_STEP)}
          >
            +{REST_STEP} s
          </button>
        </>
      )}
      <button type="button" className="secondary" onClick={() => restStore.stop()}>
        {over ? t('rest.dismiss') : t('rest.skip')}
      </button>
    </section>
  )
}

/** The buttons that start a rest, in the workout editor. */
export function RestStart() {
  const { t } = useI18n()
  const [askable, setAskable] = useState(canAskNotice)
  return (
    <div className="rest-start">
      <span className="muted">{t('rest.startLabel')}</span>
      {REST_PRESETS.map((seconds) => (
        <button
          key={seconds}
          type="button"
          className="secondary"
          aria-label={t('rest.startPreset', { time: formatClock(seconds) })}
          onClick={() => restStore.start(seconds)}
        >
          {formatClock(seconds)}
        </button>
      ))}
      {askable && (
        <button
          type="button"
          className="link"
          onClick={() => void Notification.requestPermission().then(() => setAskable(canAskNotice()))}
        >
          {t('rest.askNotice')}
        </button>
      )}
    </div>
  )
}
