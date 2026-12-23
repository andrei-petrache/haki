import type { Progress, WorkoutSummary } from './api'
import { formatShortDay } from './format'
import { useI18n } from './i18n/context'
import type { Next } from './useTraining'

/** Twelve cuts, one a week, the oldest first: struck when it had a workout. */
export function WeekCuts({ weeks }: { weeks: Progress['weeks'] }) {
  return (
    <span className="week-cuts" aria-hidden="true">
      {weeks.map((week) => (
        <span key={week.week_start} className={week.workouts > 0 ? 'on' : undefined} />
      ))}
    </span>
  )
}

/** The three newest workouts, by the program day's name when it has one. */
export function RecentWorkouts({
  workouts,
  next,
  onOpen,
}: {
  workouts: WorkoutSummary[]
  next: Next
  onOpen: (workoutId: number) => void
}) {
  const { t } = useI18n()
  if (workouts.length === 0) return null
  const days = next.kind === 'none' ? [] : next.program.days
  return (
    <section className="recent" aria-labelledby="recent-title">
      <h2 id="recent-title" className="overline">
        {t('recent.title')}
      </h2>
      <ul role="list">
        {workouts.slice(0, 3).map((workout) => (
          <li key={workout.id}>
            <button type="button" onClick={() => onOpen(workout.id)}>
              <strong>
                {days.find((day) => day.id === workout.program_day_id)?.name ??
                  t('next.exercises', { count: workout.exercise_count })}
              </strong>
              <span className="muted">{formatShortDay(workout.performed_on)}</span>
              <span className="num">{t('count.sets', { count: workout.set_count })}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
