import { useEffect, useRef } from 'react'
import type { Workout, WorkoutSet } from './api'
import { formatKcal, formatPlanned, formatSet, formatShortDay } from './format'
import { useExerciseHistory } from './history'
import { useI18n } from './i18n/context'
import { exerciseLines, groupSets, sessionMinutes, sessionTotals } from './sessionSummary'
import type { SessionTimes, Trend } from './sessionSummary'
import { kgToUnit } from './units'
import type { WeightUnit } from './units'

const ARROWS: Record<Trend, string> = { up: '↑', same: '=', down: '↓' }

const TREND_KEYS = { up: 'summary.up', same: 'summary.same', down: 'summary.down' } as const

/**
 * Shown once in place of the workout view, right after a new workout is
 * saved: its totals, each exercise against last time, and its records.
 * Plain facts only. Done goes on to the workout itself; nothing waits on
 * it, and leaving the tab simply drops it.
 */
export default function SessionSummary({
  token,
  workout,
  ticks,
  weightUnit,
  onDone,
}: {
  token: string
  /** The workout as just saved */
  workout: Workout
  /** When its first and last sets were ticked done, if they were */
  ticks: SessionTimes | null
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
  const minutes = sessionMinutes(ticks, workout.performed_on)
  const volume = `${formatKcal(Math.round(kgToUnit(totals.volumeKg, weightUnit)))} ${weightUnit}`

  const setsText = (sets: WorkoutSet[]) =>
    groupSets(sets)
      .map((group) =>
        group.count > 1
          ? formatPlanned(group.count, group.reps, group.weight_kg, weightUnit)
          : formatSet(group.reps, group.weight_kg, weightUnit),
      )
      .join(', ')

  return (
    <section className="card session-summary" aria-labelledby="session-summary-title">
      <h2 id="session-summary-title" ref={heading} tabIndex={-1}>
        {t('summary.title')}
      </h2>
      <p className="muted">
        {formatShortDay(workout.performed_on)}
        {records > 0 && ` · ${t('summary.records', { count: records })}`}
      </p>

      <dl className="summary-stats">
        <div>
          <dt>{t('summary.exercises')}</dt>
          <dd className="kcal">{totals.exercises}</dd>
        </div>
        <div>
          <dt>{t('summary.sets')}</dt>
          <dd className="kcal">{totals.sets}</dd>
        </div>
        {totals.volumeKg > 0 && (
          <div>
            <dt>{t('summary.volume')}</dt>
            <dd className="kcal">{volume}</dd>
          </div>
        )}
        {minutes !== null && (
          <div>
            <dt>{t('summary.time')}</dt>
            <dd className="kcal">{t('summary.minutes', { count: minutes })}</dd>
          </div>
        )}
      </dl>
      {(totals.volumeKg > 0 || minutes !== null) && (
        <p className="muted small">
          {[totals.volumeKg > 0 && t('summary.volumeNote'), minutes !== null && t('summary.timeNote')]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}

      {lines.length > 0 && (
        <>
          {lines.some((line) => line.trend !== null) && <h3>{t('summary.vsLast')}</h3>}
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
                <span>{setsText(line.sets)}</span>
                {line.last && line.trend && (
                  <span className="muted">
                    {t('summary.lastTime', { sets: setsText(line.last) })}{' '}
                    <span className={`trend ${line.trend}`} aria-hidden="true">
                      {ARROWS[line.trend]}
                    </span>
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
