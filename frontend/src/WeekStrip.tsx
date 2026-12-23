import Icon from './Icon'
import { formatKcal, formatShortDay, localDateString, parseDay, shiftDate } from './format'
import { useI18n } from './i18n/context'
import { mondayOf } from './week'
import { useWeek } from './useWeek'

/**
 * The shown day's week, Monday to Sunday: a tap changes the day. Each column
 * fills up to the day's calories against its target, and a cut across the
 * date marks a day with a workout.
 */
export default function WeekStrip({
  token,
  day,
  version,
  onChange,
}: {
  token: string
  day: string
  version: number
  onChange: (day: string) => void
}) {
  const { t, locale } = useI18n()
  const monday = mondayOf(day)
  const today = localDateString()
  const loaded = useWeek(token, monday, version)
  const known = loaded.kind === 'ok' ? loaded.week.days : null
  const letter = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })

  return (
    <div className="week-strip" role="group" aria-label={t('strip.label')}>
      <button type="button" className="icon" aria-label={t('week.previous')} onClick={() => onChange(shiftDate(day, -7))}>
        <Icon name="left" />
      </button>
      {Array.from({ length: 7 }, (_, i) => {
        const date = shiftDate(monday, i)
        const data = known?.find((item) => item.date === date)
        const part = data?.logged ? Math.min(1, data.kcal / (data.target_kcal ?? Math.max(data.kcal, 1))) : 0
        const words = [
          date === today ? `${t('today.today')}, ${formatShortDay(date)}` : formatShortDay(date),
          ...(data?.logged ? [`${formatKcal(data.kcal)} kcal`] : []),
          ...(data && data.workouts > 0 ? [t('strip.trained')] : []),
        ]
        return (
          <button
            key={date}
            type="button"
            className={['strip-day', date === today && 'now', date > today && 'ahead'].filter(Boolean).join(' ')}
            aria-pressed={date === day}
            aria-label={words.join(', ')}
            onClick={() => onChange(date)}
          >
            <span className="strip-letter">{letter.format(parseDay(date))}</span>
            <span className={data && data.workouts > 0 ? 'strip-date trained' : 'strip-date'}>{parseDay(date).getDate()}</span>
            <span className="strip-fill">
              <span style={{ transform: `scaleX(${part})` }} />
            </span>
          </button>
        )
      })}
      <button type="button" className="icon" aria-label={t('week.next')} onClick={() => onChange(shiftDate(day, 7))}>
        <Icon name="right" />
      </button>
    </div>
  )
}
