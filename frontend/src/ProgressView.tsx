import { useEffect, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { describeError, fetchProgress } from './api'
import type { ExerciseProgress, Progress, WeekTraining } from './api'
import { formatKcal, formatSet, formatShortDay, formatWeightIn, localDateString } from './format'
import { useI18n } from './i18n/context'
import { gain, measureOf, monthName, place } from './progress'
import { kgToUnit } from './units'
import type { WeightUnit } from './units'
import { weekLabel } from './week'

type Loaded = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; progress: Progress }

function volumeText(kg: number, unit: WeightUnit): string {
  return `${formatKcal(Math.round(kgToUnit(kg, unit)))} ${unit}`
}

/** Training over the last twelve weeks: this month, the weeks, and each exercise's top sets. */
export default function ProgressView({ token, unit, onBack }: { token: string; unit: WeightUnit; onBack: () => void }) {
  const { t } = useI18n()
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })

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

  return (
    <div className="progress-page">
      <div className="progress-title">
        <button type="button" className="link" onClick={onBack}>
          {t('workouts.back')}
        </button>
        <h2>{t('progress.title')}</h2>
      </div>
      {loaded.kind === 'loading' && <p className="muted">{t('app.loading')}</p>}
      {loaded.kind === 'error' && <p className="error">{loaded.message}</p>}
      {loaded.kind === 'ok' && <ProgressBody progress={loaded.progress} unit={unit} />}
    </div>
  )
}

function ProgressBody({ progress, unit }: { progress: Progress; unit: WeightUnit }) {
  const { t } = useI18n()
  const { month, previous_month: before, weeks, exercises } = progress
  if (weeks.every((week) => week.workouts === 0)) {
    return <p className="card muted empty">{t('progress.none')}</p>
  }
  const stats = [
    { label: t('week.workouts'), now: String(month.workouts), then: String(before.workouts) },
    { label: t('week.sets'), now: String(month.sets), then: String(before.sets) },
    { label: t('week.volume'), now: volumeText(month.volume_kg, unit), then: volumeText(before.volume_kg, unit) },
  ]
  return (
    <>
      <div className="progress-top">
        <section className="card" aria-labelledby="progress-month">
          <h3 id="progress-month" className="overline">
            {t('progress.month', { month: monthName(month.month_start) })}
          </h3>
          <dl className="progress-stats">
            {stats.map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>
                  <strong>{stat.now}</strong>
                  <span className="muted small">
                    {t('progress.before', { month: monthName(before.month_start), value: stat.then })}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <WeekVolumes weeks={weeks} unit={unit} />
      </div>
      {exercises.length > 0 && (
        <section aria-labelledby="progress-exercises">
          <h3 id="progress-exercises" className="overline">
            {t('progress.exercises')}
          </h3>
          <ul className="progress-exercises">
            {exercises.map((item) => (
              <ExerciseCard key={item.exercise_id} item={item} unit={unit} monthStart={month.month_start} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/** Arrow keys walk a chart's values, as a finger or a mouse does. */
function step(event: KeyboardEvent, at: number, count: number): number | null {
  const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: count - 1 }[event.key]
  if (next === undefined) return null
  event.preventDefault()
  return Math.min(count - 1, Math.max(0, next))
}

/**
 * The volume of each week as columns; the line above them reads the chosen
 * one, this week at first. Only bodyweight sets lift no volume: then sets.
 */
function WeekVolumes({ weeks, unit }: { weeks: WeekTraining[]; unit: WeightUnit }) {
  const { t } = useI18n()
  const [at, setAt] = useState(weeks.length - 1)
  const bySets = weeks.every((week) => week.volume_kg === 0)
  const amount = (week: WeekTraining) => (bySets ? week.sets : week.volume_kg)
  const amountText = (week: WeekTraining) =>
    bySets ? t('count.sets', { count: week.sets }) : volumeText(week.volume_kg, unit)
  const title = t(bySets ? 'progress.weeksSets' : 'progress.weeks')
  const top = Math.max(1, ...weeks.map(amount))
  const week = weeks[at]
  const words = `${weekLabel(week.week_start)}: ${amountText(week)} · ${t('week.workoutsShort', { count: String(week.workouts) })}`

  function pick(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(((event.clientX - box.left) / box.width) * weeks.length)
    setAt(Math.min(weeks.length - 1, Math.max(0, index)))
  }

  return (
    <section className="card" aria-labelledby="progress-weeks">
      <h3 id="progress-weeks" className="overline">
        {title}
      </h3>
      <p className="progress-read" aria-hidden="true">
        <strong>{amountText(week)}</strong>
        <span className="muted small">
          {weekLabel(week.week_start)} · {t('week.workoutsShort', { count: String(week.workouts) })}
        </span>
      </p>
      <div
        className="progress-columns"
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={weeks.length}
        aria-valuenow={at + 1}
        aria-valuetext={words}
        onPointerMove={pick}
        onPointerDown={pick}
        onKeyDown={(event) => {
          const next = step(event, at, weeks.length)
          if (next !== null) setAt(next)
        }}
      >
        {weeks.map((item, index) => (
          <span key={item.week_start} className={index === at ? 'chosen' : undefined}>
            <span style={{ height: amount(item) > 0 ? `${Math.max(3, (amount(item) / top) * 100)}%` : 0 }} />
          </span>
        ))}
      </div>
      <p className="progress-ends muted small" aria-hidden="true">
        <span>{formatShortDay(weeks[0].week_start)}</span>
        <span>{t('week.thisWeek')}</span>
      </p>
    </section>
  )
}

const BOX = { width: 320, height: 84, pad: 8 }

/** One exercise: its record, and its top set of each day as a line. */
function ExerciseCard({ item, unit, monthStart }: { item: ExerciseProgress; unit: WeightUnit; monthStart: string }) {
  const { t } = useI18n()
  const { points, best } = item
  const [at, setAt] = useState(points.length - 1)
  const measure = measureOf(points)
  const placed = place(points, measure, BOX)
  const moved = gain(points, measure)
  const point = points[at]
  const words = `${formatShortDay(point.performed_on)}: ${formatSet(point.reps, point.weight_kg, unit)}`

  function pick(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * BOX.width
    let nearest = 0
    placed.forEach((spot, i) => {
      if (Math.abs(spot.x - x) < Math.abs(placed[nearest].x - x)) nearest = i
    })
    setAt(nearest)
  }

  const size = moved === null ? '' : measure === 'weight' ? formatWeightIn(Math.abs(moved), unit) : t('progress.reps', { count: Math.abs(moved) })
  return (
    <li className="card">
      <div className="progress-name">
        <h4>{item.name}</h4>
        {moved !== null && moved !== 0 && (
          <span className={moved > 0 ? 'progress-gain up' : 'progress-gain'}>
            {moved > 0 ? '+' : '−'}
            {size}
          </span>
        )}
      </div>
      <p className="progress-best">
        <span className="muted">{t('progress.record')}</span> <strong>{formatSet(best.reps, best.weight_kg, unit)}</strong>{' '}
        <span className="muted">{formatShortDay(best.performed_on)}</span>
        {best.performed_on >= monthStart && item.sessions > 1 && <span className="record">{t('progress.newRecord')}</span>}
      </p>
      {points.length > 1 ? (
        <>
          <div
            className="progress-line"
            role="slider"
            tabIndex={0}
            aria-label={t('progress.lineOf', { name: item.name })}
            aria-valuemin={1}
            aria-valuemax={points.length}
            aria-valuenow={at + 1}
            aria-valuetext={words}
            onPointerMove={pick}
            onPointerDown={pick}
            onKeyDown={(event) => {
              const next = step(event, at, points.length)
              if (next !== null) setAt(next)
            }}
          >
            <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} aria-hidden="true">
              <line className="cross" x1={placed[at].x} x2={placed[at].x} y1={0} y2={BOX.height} />
              <polyline points={placed.map((spot) => `${spot.x.toFixed(1)},${spot.y.toFixed(1)}`).join(' ')} />
              {placed.map((spot, i) => (
                <circle key={points[i].performed_on} cx={spot.x} cy={spot.y} r={i === at ? 6 : 4} className={i === at ? 'chosen' : undefined} />
              ))}
            </svg>
          </div>
          <p className="progress-ends small" aria-hidden="true">
            <span>{words}</span>
            <span className="muted">{t('progress.days', { count: item.sessions })}</span>
          </p>
        </>
      ) : (
        <p className="muted small">{t('progress.once', { day: formatShortDay(points[0].performed_on) })}</p>
      )}
    </li>
  )
}
