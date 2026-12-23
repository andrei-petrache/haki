import { useEffect, useRef } from 'react'
import Glyph from './Glyph'
import type { Workout, WorkoutSet } from './api'
import Gains from './character/Gains'
import { formatKcal, formatSet, formatShortDay, localDateString } from './format'
import { XpToday } from './HunterPanel'
import { useExerciseHistory } from './history'
import { useI18n } from './i18n/context'
import { exerciseLines, groupSets, sessionMinutes, sessionTotals } from './sessionSummary'
import type { SessionTiming, Trend } from './sessionSummary'
import { kgToUnit } from './units'
import type { WeightUnit } from './units'

const ARROWS: Record<Trend, string> = { up: '↑', same: '=', down: '↓' }

const TREND_KEYS = { up: 'summary.up', same: 'summary.same', down: 'summary.down' } as const

/**
 * Shown once in place of the workout view, right after the save that first
 * logs a session (a new workout, or one started from a program): its totals, each exercise against last time, and its records.
 * Plain facts only. Done goes on to the workout itself; nothing waits on
 * it, and leaving the tab simply drops it.
 */
export default function SessionSummary({
  token,
  workout,
  timing,
  weightUnit,
  onDone,
}: {
  token: string
  /** The workout as just saved */
  workout: Workout
  /** When its first and last sets were ticked done, and how many are */
  timing: SessionTiming
  weightUnit: WeightUnit
  onDone: () => void
}) {
  const { t } = useI18n()
  const heading = useRef<HTMLHeadingElement>(null)

  // The editor with the focused Save button is gone: the summary takes the
  // focus, so a screen reader says where the user is now
  useEffect(() => {
    heading.current?.focus()
  }, [])

  const exerciseIds = workout.exercises.map((item) => item.exercise_id)
  // Each exercise before this workout; a line gets its comparison once its
  // history is in, and none if it fails to load
  const histories = useExerciseHistory(token, exerciseIds, workout.id)
  const allLoaded = histories.size === new Set(exerciseIds).size
  const lines = exerciseLines(workout, histories)
  const records = allLoaded ? lines.filter((line) => line.record).length : 0
  const totals = sessionTotals(workout)
  const minutes = sessionMinutes(timing, workout.performed_on)
  const volume = `${formatKcal(Math.round(kgToUnit(totals.volumeKg, weightUnit)))} ${weightUnit}`

  const setsText = (sets: WorkoutSet[]) =>
    groupSets(sets)
      .map((group) =>
        group.count > 1
          ? `${group.count} × ${formatSet(group.reps, group.weight_kg, weightUnit)}`
          : formatSet(group.reps, group.weight_kg, weightUnit),
      )
      .join(', ')

  return (
    <section className="session-summary" aria-labelledby="session-summary-title">
      <div className="summary-hero">
        <h2 id="session-summary-title" ref={heading} tabIndex={-1}>
          {t('summary.title')}
        </h2>
        {/* The records come once the histories load: said when they do */}
        <p role="status">
          {formatShortDay(workout.performed_on)}
          {records > 0 && <strong className="summary-records">{t('summary.records', { count: records })}</strong>}
        </p>

        <dl className="summary-stats">
          {totals.volumeKg > 0 && (
            <div className="summary-volume">
              <dt>{t('summary.volume')}</dt>
              <dd className="kcal">{volume}</dd>
            </div>
          )}
          <div>
            <dt>{t('summary.exercises')}</dt>
            <dd className="kcal">{totals.exercises}</dd>
          </div>
          <div>
            <dt>{t('summary.sets')}</dt>
            <dd className="kcal">{totals.sets}</dd>
          </div>
          {minutes !== null && (
            <div>
              <dt>{t('summary.time')}</dt>
              <dd className="kcal">{t('summary.minutes', { count: minutes })}</dd>
            </div>
          )}
        </dl>
      </div>
      {totals.volumeKg > 0 && <p className="muted small">{t('summary.volumeNote')}</p>}

      {workout.performed_on === localDateString() && <XpToday token={token} />}
      {workout.performed_on === localDateString() && <Gains token={token} />}

      {lines.length > 0 && (
        <>
          {lines.some((line) => line.trend !== null) && <h3><Glyph name="trend" />{t('summary.vsLast')}</h3>}
          <ul className="summary-lines">
            {lines.map((line) => (
              <li key={line.exerciseId}>
                <span className="summary-name">
                  {line.name}
                  {line.record && (
                    <span className="record" title={t('history.recordScope')}>
                      {t('history.record')}
                    </span>
                  )}
                </span>
                <span className="summary-sets">{setsText(line.sets)}</span>
                {line.last && line.trend && (
                  <span className="muted">
                    {t('summary.lastTime', { sets: setsText(line.last) })}{' '}
                    {line.trend !== 'same' && (
                      <span className={`trend ${line.trend}`} aria-hidden="true">
                        {ARROWS[line.trend]}
                      </span>
                    )}
                    <span className="visually-hidden">, {t(TREND_KEYS[line.trend])}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="actions">
        <button type="button" onClick={onDone}>
          {t('summary.done')}
        </button>
      </div>
    </section>
  )
}
