import { useEffect, useId, useRef, useState } from 'react'
import { describeError, fetchProgram, fetchPrograms, fetchWorkouts, startWorkout } from './api'
import type { Program, ProgramDay } from './api'
import { localDateString } from './format'
import { useI18n } from './i18n/context'
import { dayAfter, programToFollow } from './nextDay'

// The day to start, or today's workout from the program, to open again
type Next =
  | { kind: 'next'; program: Program; day: ProgramDay }
  | { kind: 'today'; program: Program; day: ProgramDay; workoutId: number }
  // Loaded, and no program to follow
  | { kind: 'none' }

/**
 * "Next in <program>: Day 2 · Pull, 5 exercises, Start workout": the day
 * after the one last done (nextDay.ts), started for today in one tap. Once
 * today's is started, "Today from <program>: Day 1 · Legs, Open workout",
 * so a second tap does not start another. With no program to follow, the
 * two ways to begin training. Nothing while it loads or when the lookup
 * fails: a shortcut, Programs still has every day.
 */
export default function NextProgramDay({
  token,
  onStarted,
  onOpenWorkouts,
  onOpenPrograms,
}: {
  token: string
  onOpenWorkouts: () => void
  onOpenPrograms: () => void
  onStarted: (workoutId: number) => void
}) {
  const { t } = useI18n()
  const titleId = useId()
  const [next, setNext] = useState<Next | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped after a failed start: the day may be gone, so look again
  const [version, setVersion] = useState(0)
  const busy = useRef(false)

  useEffect(() => {
    let cancelled = false
    const today = localDateString()
    Promise.all([fetchWorkouts(token), fetchPrograms(token)])
      .then(async ([workouts, programs]): Promise<Next | null> => {
        const follow = programToFollow(workouts, programs, today)
        if (!follow) return { kind: 'none' }
        const program = await fetchProgram(token, follow.programId)
        const done = program.days.find((day) => day.id === follow.lastDayId)
        if (follow.todayWorkoutId !== null && done) {
          return { kind: 'today', program, day: done, workoutId: follow.todayWorkoutId }
        }
        const day = dayAfter(program, follow.lastDayId)
        return day ? { kind: 'next', program, day } : { kind: 'none' }
      })
      .then((found) => {
        if (!cancelled) setNext(found)
      })
      .catch(() => {
        if (!cancelled) setNext(null)
      })
    return () => {
      cancelled = true
    }
  }, [token, version])

  if (!next) return null
  if (next.kind === 'none') {
    return (
      <section className="card next-day-none" aria-labelledby={titleId}>
        <h3 id={titleId} className="overline">
          {t('next.training')}
        </h3>
        <p>{t('next.noProgram')}</p>
        <div className="actions">
          <button type="button" onClick={onOpenPrograms}>
            {t('next.choosePrograms')}
          </button>
          <button type="button" className="secondary" onClick={onOpenWorkouts}>
            {t('next.openWorkouts')}
          </button>
        </div>
      </section>
    )
  }

  async function start(program: Program, day: ProgramDay) {
    if (busy.current) return
    busy.current = true
    setStarting(true)
    setError(null)
    try {
      const workout = await startWorkout(token, program.id, day.id, localDateString())
      onStarted(workout.id)
    } catch (err) {
      setError(describeError(err))
      setStarting(false)
      setVersion((v) => v + 1)
    } finally {
      busy.current = false
    }
  }

  const { program, day } = next
  return (
    <section className="card next-day" aria-labelledby={titleId}>
      <p className="overline">
        {next.kind === 'today' ? t('next.today', { program: program.name }) : t('next.in', { program: program.name })}
      </p>
      <h3 id={titleId}>{t('programs.dayTitle', { position: day.position, name: day.name })}</h3>
      <p className="muted small">{t('next.exercises', { count: day.exercises.length })}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {/* Named by what it shows; the day comes from the card's title */}
      {next.kind === 'today' ? (
        <button type="button" aria-describedby={titleId} onClick={() => onStarted(next.workoutId)}>
          {t('next.open')}
        </button>
      ) : (
        <button
          type="button"
          disabled={starting}
          aria-describedby={titleId}
          onClick={() => void start(program, day)}
        >
          {starting ? t('programs.starting') : t('programs.start')}
        </button>
      )}
    </section>
  )
}
