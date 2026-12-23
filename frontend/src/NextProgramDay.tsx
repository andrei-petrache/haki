import { useId, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import Athlete from './Athlete'
import Icon from './Icon'
import { describeError, startWorkout } from './api'
import type { ProgramDay } from './api'
import { formatPlanned, localDateString } from './format'
import { useI18n } from './i18n/context'
import { movementFor } from './movements/names'
import { markStarted } from './justStarted'
import type { MovementId } from './movements/names'
import type { WeightUnit } from './units'
import { loadDraft } from './workoutDraft'
import type { Next, Training } from './useTraining'
import { programWeek } from './programWeek'

/** Longest word: the title is set as large as that one allows. */
function widest(text: string): number {
  return Math.max(4, ...text.split(/\s+/).map((word) => word.length))
}

/**
 * The page's one big panel, ink on paper: the title across it, the athlete
 * over it, the plan as a ledger, one action. Its ground says the state:
 * bone when planned, crimson while the workout runs, steel once saved.
 */
function Panel({
  state,
  kicker,
  count,
  title,
  label,
  titleId,
  movement,
  children,
}: {
  state: 'ahead' | 'live' | 'done'
  kicker: string
  count?: string
  title: string
  label?: string
  titleId: string
  movement: MovementId
  children: ReactNode
}) {
  return (
    <section className={`session-panel ${state}`} aria-labelledby={titleId}>
      <p className="session-kicker">
        <span>{kicker}</span>
        {count && <span aria-hidden="true">{count}</span>}
      </p>
      <h2 id={titleId} aria-label={label} style={{ '--letters': widest(title) } as CSSProperties}>
        {title}
      </h2>
      <div className="session-art" aria-hidden="true">
        <Athlete id={movement} bare ink />
      </div>
      <div className="session-body">{children}</div>
    </section>
  )
}

/**
 * The next day of the followed program, started for today in one tap. Once
 * today's is started it opens that one, so a second tap does not start
 * another. With no program to follow, the two ways to begin.
 */
export default function NextProgramDay({
  token,
  unit,
  userId,
  training,
  onOpen,
  onStartFailed,
  onOpenWorkouts,
  onOpenPrograms,
}: {
  token: string
  unit: WeightUnit
  userId: number
  training: Training | 'loading' | null
  onOpenWorkouts: () => void
  onOpenPrograms: () => void
  /** To train it now, or to read it once saved */
  onOpen: (workoutId: number, train: boolean) => void
  // The day may be gone: look again
  onStartFailed: () => void
}) {
  const { t } = useI18n()
  const titleId = useId()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)

  if (!training) return null
  // Its place is kept, so that nothing under it moves when it comes
  if (training === 'loading') return <div className="session-panel loading" aria-hidden="true" />
  const next: Next = training.next
  if (next.kind === 'none') {
    return (
      <Panel state="ahead" kicker={t('next.training')} title={t('next.begin')} titleId={titleId} movement="deadlift">
        <p className="session-say">{t('next.noProgram')}</p>
        <button type="button" className="slab" onClick={onOpenPrograms}>
          {t('next.choosePrograms')}
          <Icon name="arrow" />
        </button>
        <button type="button" className="link" onClick={onOpenWorkouts}>
          {t('next.openWorkouts')}
        </button>
      </Panel>
    )
  }

  async function start(programId: number, day: ProgramDay) {
    if (busy.current) return
    busy.current = true
    setStarting(true)
    setError(null)
    try {
      const workout = await startWorkout(token, programId, day.id, localDateString())
      markStarted(workout.id)
      onOpen(workout.id, true)
    } catch (err) {
      setError(describeError(err))
      onStartFailed()
    } finally {
      // This page stays behind the workout: ready for the next start
      setStarting(false)
      busy.current = false
    }
  }

  const { program, day } = next
  const inWeek = programWeek(program, next.kind === 'today')
  // Started today and still open on this device: it is running
  const live = next.kind === 'today' && loadDraft(localStorage, userId, next.workoutId) !== null
  // The first exercise that has a drawing stands for the day
  const movement = day.exercises.map((exercise) => movementFor(exercise.exercise_name)).find((id) => id !== null)
  const shown = day.exercises.length > 5 ? day.exercises.slice(0, 4) : day.exercises
  return (
    <Panel
      state={next.kind === 'next' ? 'ahead' : live ? 'live' : 'done'}
      kicker={[
        next.kind === 'today' ? t('next.today', { program: program.name }) : t('next.in', { program: program.name }),
        ...(inWeek ? [t('week.short', { week: inWeek.week, weeks: inWeek.weeks })] : []),
      ].join(' · ')}
      count={`${day.position}/${program.days.length}`}
      title={day.name}
      label={t('programs.dayTitle', { position: day.position, name: day.name })}
      titleId={titleId}
      movement={movement ?? 'deadlift'}
    >
      <ol className="session-ledger">
        {shown.map((exercise, index) => (
          <li key={index}>
            <span>{exercise.exercise_name}</span>
            <span className="num">{formatPlanned(exercise.sets, exercise.reps, exercise.weight_kg, unit)}</span>
          </li>
        ))}
        {shown.length < day.exercises.length && (
          <li>
            <span>{t('next.more', { count: day.exercises.length - shown.length })}</span>
          </li>
        )}
      </ol>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {/* Named by what it shows; the day comes from the panel's title */}
      {next.kind === 'today' ? (
        <button type="button" className="slab" aria-describedby={titleId} onClick={() => onOpen(next.workoutId, live)}>
          {live ? t('next.continue') : t('next.open')}
          <Icon name="arrow" />
        </button>
      ) : (
        <button
          type="button"
          className="slab"
          disabled={starting}
          aria-describedby={titleId}
          onClick={() => void start(program.id, day)}
        >
          {starting ? t('programs.starting') : t('next.start')}
          <Icon name="arrow" />
        </button>
      )}
    </Panel>
  )
}
