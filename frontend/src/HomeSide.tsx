import Icon from './Icon'
import RankEmblem from './RankEmblem'
import type { Progress, WorkoutSummary } from './api'
import { formatShortDay } from './format'
import { useI18n } from './i18n/context'
import { RANKS, rankOf } from './rank'
import { useProgress } from './useProgress'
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

/** The rank so far and what the next one takes; opens Progress. */
export function RankCard({ token, onOpen }: { token: string; onOpen: () => void }) {
  const { t } = useI18n()
  const loaded = useProgress(token)
  // A shortcut: Progress itself says when it cannot load
  if (loaded.kind !== 'ok') return null
  const { level, next } = rankOf(loaded.progress.weeks)
  return (
    <button type="button" className="rank-card" onClick={onOpen}>
      <RankEmblem level={level} />
      <span className="rank-text">
        <span className="overline">{t('rank.title')}</span>
        <strong>{level === null ? t('rank.none') : t(RANKS[level].name)}</strong>
        <WeekCuts weeks={loaded.progress.weeks} />
        <span className="muted small">
          {next ? t('rank.next', { count: next.missing, rank: t(RANKS[next.level].name) }) : t('rank.top')}
        </span>
      </span>
      <Icon name="right" />
    </button>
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
