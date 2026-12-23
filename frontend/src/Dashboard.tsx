import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import Glyph from './Glyph'
import type { GlyphName } from './Glyph'
import Icon from './Icon'
import { MEAL_TYPES } from './api'
import type { BadgeId, DailySummary, Hunter, WorkoutSummary } from './api'
import avatar from './art/dash/avatar.webp'
import crest from './art/dash/crest.webp'
import medal from './art/dash/medal.webp'
import { change, linePoints, meanLogged } from './dashNumbers'
import { formatKcal, formatShortDay, localDateString, parseDay, shiftDate } from './format'
import { useI18n } from './i18n/context'
import { formatNumber } from './i18n/i18n'
import type { MessageKey } from './i18n/i18n'
import { MEAL_LABELS } from './logging'
import { MAX_NICKNAME, loadNickname, saveNickname } from './nickname'
import { RANKS, rankFor } from './rank'
import { kgToUnit } from './units'
import type { WeightUnit } from './units'
import type { Dash } from './useDash'
import type { Next } from './useTraining'

function greeting(hour: number): MessageKey {
  if (hour < 5 || hour >= 18) return 'dash.evening'
  return hour < 12 ? 'dash.morning' : 'dash.afternoon'
}

/** "Good evening, Andrei!"; without a name yet, the way to give one. */
function Greeting({ userId }: { userId: number }) {
  const { t } = useI18n()
  const [name, setName] = useState(() => loadNickname(localStorage, userId))
  const [typed, setTyped] = useState<string | null>(null)
  const hello = t(greeting(new Date().getHours()))
  return (
    <div className="dash-hello">
      <p className="dash-greeting">{name ? `${hello}, ${name}!` : `${hello}!`}</p>
      {typed !== null ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            saveNickname(localStorage, userId, typed)
            setName(typed.trim())
            setTyped(null)
          }}
        >
          <input
            aria-label={t('dash.name')}
            placeholder={t('dash.name')}
            autoFocus
            maxLength={MAX_NICKNAME}
            autoComplete="given-name"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <button type="submit">{t('dash.nameSave')}</button>
        </form>
      ) : (
        <p className="dash-sub">
          {t('dash.keepGoing')}{' '}
          {!name && (
            <button type="button" className="link" onClick={() => setTyped('')}>
              {t('dash.nameAsk')}
            </button>
          )}
        </p>
      )}
    </div>
  )
}

/** The night scene with who you are by now: name, rank, level, XP, streak, badges. */
export function DashHero({
  hunter,
  userId,
  onOpenCharacter,
  onOpenProfile,
  onSwitchLanguage,
}: {
  hunter: Hunter | null
  userId: number
  onOpenCharacter: () => void
  onOpenProfile: () => void
  onSwitchLanguage: () => void
}) {
  const { t, locale } = useI18n()
  const level = hunter ? rankFor(hunter.weeks_trained).level : null
  const steps = hunter ? hunter.badges.reduce((sum, badge) => sum + badge.step, 0) : 0
  return (
    <section className="dash-hero" aria-label={t('dash.status')}>
      <div className="dash-scene" aria-hidden="true" />
      <Greeting userId={userId} />
      <div className="dash-tools">
        <button type="button" className="dash-language" onClick={onSwitchLanguage} aria-label={t('dash.language')}>
          <Glyph name="globe" />
          {locale.toUpperCase()}
        </button>
        <button type="button" className="dash-avatar" onClick={onOpenProfile} aria-label={t('dash.profile')}>
          <img src={avatar} alt="" width="56" height="56" />
        </button>
      </div>
      <button type="button" className="dash-level" onClick={onOpenCharacter}>
        <img src={crest} alt="" width="132" height="136" />
        <span className="dash-level-id">
          <strong>
            <small>{t('dash.lv')}</small> {hunter?.level ?? '–'}
          </strong>
          <span className="dash-rank">
            {!hunter ? ' ' : level === null ? t('rank.none') : t('rank.name', { rank: RANKS[level].id })}
          </span>
        </span>
        <span className="dash-xp">
          <span>{hunter ? `${formatKcal(hunter.level_xp)} / ${formatKcal(hunter.level_goal)} XP` : ' '}</span>
          <span className="dash-bar">
            <span style={{ transform: `scaleX(${hunter ? hunter.level_xp / hunter.level_goal : 0})` }} />
          </span>
        </span>
      </button>
      <button type="button" className="dash-streak" onClick={onOpenCharacter}>
        <span className="streak">
          <Glyph name="flame" />
          <strong>{hunter ? t('dash.days', { count: hunter.streak }) : '–'}</strong>
          <span>{t('dash.streak')}</span>
        </span>
        <span className="won">
          <Glyph name="trophy" />
          <strong>{hunter ? steps : '–'}</strong>
          <span>{t('dash.badges')}</span>
        </span>
      </button>
    </section>
  )
}

/** A line over its own fading light, as wide as its place. */
function Area({ values, low, high }: { values: number[]; low?: number; high?: number }) {
  const id = useId()
  const line = linePoints(values.length === 1 ? [values[0], values[0]] : values, low, high)
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ')
  return (
    <svg className="area" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="currentColor" stopOpacity="0.42" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
      <polygon points={`0,104 ${line} 100,104`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function StatCard({
  id,
  icon,
  name,
  value,
  unit,
  delta,
  note,
  values,
  onOpen,
}: {
  id: string
  icon: GlyphName
  name: string
  value: string
  unit?: string
  /** Up or down, in words; colour says only what the arrow says */
  delta?: { up: boolean; text: string } | null
  note: string
  values: number[]
  onOpen: () => void
}) {
  return (
    <button type="button" className={`dash-card stat stat-${id}`} onClick={onOpen}>
      <span className="stat-name">
        <Glyph name={icon} />
        <span>{name}</span>
      </span>
      <span className="stat-value">
        <strong>
          {value}
          {unit && <small> {unit}</small>}
        </strong>
        {delta && (
          <span className={delta.up ? 'delta up' : 'delta down'}>
            <span aria-hidden="true">{delta.up ? '▲' : '▼'}</span> {delta.text}
          </span>
        )}
      </span>
      <span className="stat-note">{note}</span>
      {values.length > 0 && <Area values={values} />}
    </button>
  )
}

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatNumber(Math.abs(value))}`

/** Workouts, body weight, calories and the weight moved, each with where it is going. */
export function DashStats({
  dash,
  unit,
  onOpenProgress,
  onOpenWeight,
}: {
  dash: Dash | null
  unit: WeightUnit
  onOpenProgress: () => void
  onOpenWeight: () => void
}) {
  const { t } = useI18n()
  const weeks = dash?.progress?.weeks ?? []
  // This week is not over yet: only full weeks are held against each other
  const fullWeeks = weeks.slice(-9, -1)
  const recent = weeks.slice(-4)
  const percent = (values: number[]) => {
    const by = change(values)
    return by === null || by === 0 ? null : { up: by > 0, text: `${signed(by)}%` }
  }

  const weights = dash?.weights ?? null
  const latest = weights?.at(-1)
  const month = weights?.filter((point) => point.measured_on >= shiftDate(localDateString(), -30)) ?? []
  const byKg = latest && month.length > 1 ? Math.round(10 * (kgToUnit(latest.trend_kg, unit) - kgToUnit(month[0].trend_kg, unit))) / 10 : 0

  const days = dash?.days ?? []
  const thisWeek = days.slice(-7)
  const kcal = meanLogged(thisWeek)
  const before = meanLogged(days.slice(0, -7))
  const kcalBy = kcal !== null && before ? Math.round((100 * (kcal - before)) / before) : 0

  const volume = Math.round(kgToUnit(recent.reduce((sum, week) => sum + week.volume_kg, 0), unit))
  const weeksNote = t('dash.fourWeeks')
  return (
    <div className="dash-stats">
      <StatCard
        id="workouts"
        icon="workouts"
        name={t('nav.workouts')}
        value={dash ? String(recent.reduce((sum, week) => sum + week.workouts, 0)) : '–'}
        delta={percent(fullWeeks.map((week) => week.workouts))}
        note={weeksNote}
        values={weeks.map((week) => week.workouts)}
        onOpen={onOpenProgress}
      />
      <StatCard
        id="weight"
        icon="scale"
        name={t('weight.title')}
        value={latest ? formatNumber(Math.round(10 * kgToUnit(latest.weight_kg, unit)) / 10) : '–'}
        unit={latest ? unit : undefined}
        delta={byKg === 0 ? null : { up: byKg > 0, text: `${signed(byKg)} ${unit}` }}
        note={latest ? t('dash.thirtyDays') : t('dash.weightNone')}
        values={month.map((point) => point.trend_kg)}
        onOpen={onOpenWeight}
      />
      <StatCard
        id="calories"
        icon="flame"
        name={t('dash.calories')}
        value={kcal === null ? '–' : formatKcal(kcal)}
        unit={kcal === null ? undefined : 'kcal'}
        delta={kcalBy === 0 ? null : { up: kcalBy > 0, text: `${signed(kcalBy)}%` }}
        note={t('dash.perDay')}
        values={thisWeek.map((day) => day.kcal)}
        onOpen={onOpenProgress}
      />
      <StatCard
        id="volume"
        icon="plates"
        name={t('dash.volume')}
        value={dash ? formatKcal(volume) : '–'}
        unit={unit}
        delta={percent(fullWeeks.map((week) => week.volume_kg))}
        note={weeksNote}
        values={weeks.map((week) => week.volume_kg)}
        onOpen={onOpenProgress}
      />
    </div>
  )
}

const RANGES = [
  { days: 7, label: 'dash.1w' },
  { days: 30, label: 'dash.1m' },
  { days: 90, label: 'dash.3m' },
  { days: 365, label: 'dash.1y' },
] as const satisfies { days: number; label: MessageKey }[]

/** Body weight over time; without it, the weight moved in each of twelve weeks. */
export function DashProgress({ dash, unit }: { dash: Dash | null; unit: WeightUnit }) {
  const { t, locale } = useI18n()
  // Day before month in English too, as everywhere in the app
  const dateLocale = locale === 'en' ? 'en-GB' : locale
  const [range, setRange] = useState(30)
  const [touched, setTouched] = useState<number | null>(null)
  const weighed = dash?.weights && dash.weights.length > 1 ? dash.weights : null
  const all = weighed
    ? weighed.map((point) => ({ day: point.measured_on, value: kgToUnit(point.trend_kg, unit) }))
    : (dash?.progress?.weeks ?? []).map((week) => ({ day: week.week_start, value: kgToUnit(week.volume_kg, unit) }))
  const since = shiftDate(localDateString(), -range)
  const points = weighed ? all.filter((point) => point.day >= since) : all

  const values = points.map((point) => point.value)
  // Round steps around what there is: four lines, five labels at most
  const top = Math.max(...values, 1)
  const bottom = weighed ? Math.min(...values) : 0
  const step = weighed ? Math.max(1, Math.ceil((top - bottom + 1) / 3)) : niceStep(top / 3)
  const low = weighed ? Math.floor(bottom - 0.5) : 0
  const ticks = [3, 2, 1, 0].map((n) => low + n * step)
  const active = touched !== null && touched < points.length ? touched : points.length - 1
  const line = points.length > 0 ? linePoints(values, low, ticks[0]) : []
  // Above the line all along the bubble's width, so that it hides no point
  const tipX = line.length > 0 ? Math.min(88, Math.max(12, line[active][0])) : 0
  const tipY = Math.min(...line.filter(([x]) => Math.abs(x - tipX) <= 14).map(([, y]) => y))
  const labels = [...new Set([0, 1, 2, 3].map((n) => Math.round((n * (points.length - 1)) / 3)))]

  return (
    <section className="dash-card dash-progress" aria-labelledby="dash-progress">
      <header>
        <h2 id="dash-progress">
          <Glyph name="trend" />
          {weighed ? t('dash.progress') : t('dash.progressVolume')}
        </h2>
        {weighed && (
          <div className="dash-ranges" role="group" aria-label={t('dash.period')}>
            {RANGES.map(({ days, label }) => (
              <button
                key={days}
                type="button"
                aria-pressed={range === days}
                onClick={() => {
                  setRange(days)
                  setTouched(null)
                }}
              >
                {t(label)}
              </button>
            ))}
          </div>
        )}
      </header>
      {points.length === 0 || top === 0 ? (
        <p className="muted">{dash ? t('dash.progressNone') : t('app.loading')}</p>
      ) : (
        <div className="dash-chart">
          <div className="dash-ticks" aria-hidden="true">
            {ticks.map((tick) => (
              <span key={tick}>{`${formatKcal(tick)} ${unit}`}</span>
            ))}
          </div>
          <div
            className="dash-plot"
            role="img"
            aria-label={`${formatKcal(values[0])} ${unit} – ${formatKcal(values[values.length - 1])} ${unit}`}
            onPointerMove={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setTouched(Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (points.length - 1)))
            }}
            onPointerLeave={() => setTouched(null)}
          >
            <Area values={values} low={low} high={ticks[0]} />
            {points.length <= 14 &&
              line.map(([x, y], i) => <span key={points[i].day} className="dot" style={{ left: `${x}%`, top: `${y}%` }} />)}
            <span className="dot active" style={{ left: `${line[active][0]}%`, top: `${line[active][1]}%` }} />
            <span
              className="dash-tip"
              style={{ left: `${tipX}%`, top: `${Math.max(20, tipY)}%` }}
            >
              {`${weighed ? formatNumber(Math.round(10 * values[active]) / 10) : formatKcal(values[active])} ${unit}`}
              {touched !== null && <small>{formatShortDay(points[active].day)}</small>}
            </span>
          </div>
          <div className="dash-days" aria-hidden="true">
            {labels.map((i) => (
              <span key={i}>{parseDay(points[i].day).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' })}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** 1, 2 or 5 times a power of ten, at least this much. */
function niceStep(least: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, least)))
  return ([1, 2, 5, 10].find((by) => by * power >= least) ?? 10) * power
}

const BADGE_LOOK: Record<BadgeId, { name: MessageKey; icon: GlyphName }> = {
  workouts: { name: 'badge.workouts', icon: 'workouts' },
  volume: { name: 'badge.volume', icon: 'plates' },
  records: { name: 'badge.records', icon: 'trophy' },
  streak: { name: 'badge.streak', icon: 'flame' },
  weeks: { name: 'badge.weeks', icon: 'calendar' },
  meals: { name: 'badge.meals', icon: 'foods' },
}

/** The highest badge there is; before the first one, the nearest. */
export function DashBadge({ hunter, onOpen }: { hunter: Hunter | null; onOpen: () => void }) {
  const { t } = useI18n()
  if (!hunter) return <div className="dash-card dash-badge" aria-hidden="true" />
  const share = (badge: Hunter['badges'][number]) => (badge.next ? badge.value / badge.next : 1)
  const best = [...hunter.badges].sort((a, b) => b.step - a.step || share(b) - share(a))[0]
  const won = best.reached !== null
  return (
    <button type="button" className={won ? 'dash-card dash-badge' : 'dash-card dash-badge ahead'} onClick={onOpen}>
      <span className="dash-title">
        <Glyph name="trophy" />
        {t(won ? 'dash.bestBadge' : 'dash.firstBadge')}
      </span>
      <span className="dash-medal">
        <img src={medal} alt="" width="128" height="104" loading="lazy" />
        <Glyph name={BADGE_LOOK[best.id].icon} />
      </span>
      <strong>
        {t(BADGE_LOOK[best.id].name)}
        {best.reached !== null && `: ${formatKcal(best.reached)}`}
      </strong>
      <span className="dash-badge-next">
        {best.next === null
          ? t('badge.all')
          : t('badge.next', { value: formatKcal(best.value), next: formatKcal(best.next) })}
      </span>
    </button>
  )
}

/** The newest workouts and what was eaten today. */
export function DashActivity({
  workouts,
  next,
  summary,
  onOpenWorkout,
  onOpenAll,
}: {
  workouts: WorkoutSummary[]
  next: Next
  summary: DailySummary | null
  onOpenWorkout: (id: number) => void
  onOpenAll: () => void
}) {
  const { t } = useI18n()
  const today = localDateString()
  const words = { today: t('today.today'), yesterday: t('today.yesterday'), tomorrow: t('today.tomorrow') }
  const when = (day: string) => (day === today ? words.today : day === shiftDate(today, -1) ? words.yesterday : formatShortDay(day))
  const programDays = next.kind === 'none' ? [] : next.program.days
  const meals = summary ? MEAL_TYPES.filter((meal) => summary.meals[meal].calories > 0).slice(-2) : []
  const trained = workouts.slice(0, 4 - meals.length)
  const rows: { key: string; day: string; row: ReactNode }[] = [
    ...trained.map((workout) => ({
      key: `w${workout.id}`,
      day: workout.performed_on,
      row: (
        <button type="button" onClick={() => onOpenWorkout(workout.id)}>
          <Glyph name="workouts" />
          <span className="grow">
            {t('dash.workout')}
            <span className="muted">
              {' — '}
              {programDays.find((day) => day.id === workout.program_day_id)?.name ??
                t('next.exercises', { count: workout.exercise_count })}
            </span>
          </span>
          <span className="when">{when(workout.performed_on)}</span>
          <strong className="did">{t('count.sets', { count: workout.set_count })}</strong>
        </button>
      ),
    })),
    ...(summary ? meals : []).map((meal) => ({
      key: meal,
      day: today,
      row: (
        <div className="meal">
          <Glyph name="foods" />
          <span className="grow">
            {t('dash.meal')}
            <span className="muted">
              {' — '}
              {t(MEAL_LABELS[meal])}
            </span>
          </span>
          <span className="when">{when(today)}</span>
          <strong>{formatKcal(summary!.meals[meal].calories)} kcal</strong>
        </div>
      ),
    })),
  ].sort((a, b) => b.day.localeCompare(a.day))
  return (
    <section className="dash-card dash-activity" aria-labelledby="dash-activity">
      <header>
        <h2 id="dash-activity">
          <Glyph name="bolt" />
          {t('dash.activity')}
        </h2>
        <button type="button" className="dash-all" onClick={onOpenAll}>
          {t('dash.seeAll')}
          <Icon name="arrow" />
        </button>
      </header>
      {rows.length === 0 ? (
        <p className="muted">{t('dash.activityNone')}</p>
      ) : (
        <ul role="list">
          {rows.map(({ key, row }) => (
            <li key={key}>{row}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function DashQuick({
  onNewWorkout,
  onLogFood,
  onOpen,
}: {
  onNewWorkout: () => void
  onLogFood: () => void
  onOpen: (tab: 'programs' | 'progress') => void
}) {
  const { t } = useI18n()
  const actions: { icon: GlyphName; name: MessageKey; act: () => void }[] = [
    { icon: 'workouts', name: 'dash.quickWorkout', act: onNewWorkout },
    { icon: 'foods', name: 'dash.quickFood', act: onLogFood },
    { icon: 'progress', name: 'dash.quickProgress', act: () => onOpen('progress') },
    { icon: 'calendar', name: 'dash.quickPrograms', act: () => onOpen('programs') },
  ]
  return (
    <section className="dash-card dash-quick" aria-labelledby="dash-quick">
      <h2 id="dash-quick">
        <Glyph name="grid" />
        {t('dash.quick')}
      </h2>
      <div>
        {actions.map(({ icon, name, act }) => (
          <button key={name} type="button" onClick={act}>
            <Glyph name={icon} />
            {t(name)}
          </button>
        ))}
      </div>
    </section>
  )
}
