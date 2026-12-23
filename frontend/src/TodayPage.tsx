import { useCallback, useEffect, useRef, useState } from 'react'
import { portionLabel } from './portions'
import { createPortal } from 'react-dom'
import { EstimateTag } from './Estimate'
import {
  ApiError,
  MEAL_TYPES,
  copyMeal,
  fetchSavedMeals,
  logSavedMeal,
  deleteSavedMeal,
  createEntry,
  createQuickEntry,
  deleteMealEntry,
  entryKey,
  updateEntry,
  describeError,
  fetchEntries,
  fetchFoods,
  fetchRecentFoods,
  fetchSummary,
} from './api'
import type {
  DailySummary,
  Food,
  MealEntry,
  MealEntryInput,
  MealEntryUpdate,
  MealType,
  QuickEntryInput,
  SavedMeal,
} from './api'
import EntryEdit from './EntryEdit'
import CookedForm from './CookedForm'
import Icon from './Icon'
import { defaultCopyDay } from './copyTarget'
import FoodLogger from './FoodLogger'
import { SaveMealForm } from './SavedMeals'
import NextProgramDay from './NextProgramDay'
import { MEAL_LABELS, entryName, headline, keepOrder, mealForHour, targetReached } from './logging'
import DayChoice from './DayChoice'
import { REFUSED_KEY, dismissRefused, flushOutbox, loadOutbox, loadRefused, logOrQueue, newKey } from './outbox'
import { renewWhenDue } from './renewal'
import { tokenSubject } from './session'
import type { OutboxItem, Refused } from './outbox'
import Toast from './Toast'
import type { WeightUnit } from './units'
import WeekStrip from './WeekStrip'
import { WIDE, useMediaQuery } from './useMediaQuery'
import { DashActivity, DashBadge, DashHero, DashProgress, DashQuick, DashStats } from './Dashboard'
import Glyph from './Glyph'
import { Quests } from './HunterPanel'
import { useDash } from './useDash'
import { useHunter } from './useHunter'
import { useTraining } from './useTraining'
import { WeightCard, WeightView } from './Weight'
import type { ToastMessage } from './Toast'
import { formatDay, formatDecimal, formatKcal, localDateString, shiftDate } from './format'
import { useI18n } from './i18n/context'
import type { MessageKey } from './i18n/i18n'

type DayData = { summary: DailySummary; entries: MealEntry[] }

/** The shown day in words, which opens the date picker, and the way back to today. */
function DayPicker({ day, onChange }: { day: string; onChange: (day: string) => void }) {
  const { t } = useI18n()
  const today = localDateString()

  return (
    <div className="day-picker">
      {day !== today && (
        <button type="button" className="link back-to-today" onClick={() => onChange(today)}>
          {t('today.backToToday')}
        </button>
      )}
      <DayChoice day={day} onChange={onChange} fieldLabel={t('today.day')} />
    </div>
  )
}

/** The four meals and what each has so far: the chosen one is shown under them, and takes new entries. */
function MealTabs({
  meal,
  summary,
  onChange,
}: {
  meal: MealType
  summary: DailySummary | null
  onChange: (meal: MealType) => void
}) {
  const { t } = useI18n()
  return (
    <div className="meal-tabs" role="group" aria-label={t('log.mealGroup')}>
      {MEAL_TYPES.map((option) => (
        <button
          key={option}
          id={`meal-line-${option}`}
          type="button"
          aria-pressed={option === meal}
          onClick={() => onChange(option)}
        >
          <span>{t(MEAL_LABELS[option])}</span>
          <strong>{summary && summary.meals[option].calories > 0 ? formatKcal(summary.meals[option].calories) : '–'}</strong>
        </button>
      ))}
    </div>
  )
}

function SummaryCard({ summary, onSetTarget }: { summary: DailySummary; onSetTarget: () => void }) {
  const { t } = useI18n()
  const { totals, daily_calorie_target: target } = summary
  const head = headline(summary)
  const over = head.kind === 'over'
  // The target hit: the gauge lights up once
  const reached = targetReached(totals.calories, target)
  // Food logged on the shown day: the number pops.
  // Keyed by the count, so each one plays afresh; a new day plays none
  const [seen, setSeen] = useState({ day: summary.eaten_on, calories: totals.calories })
  const [bursts, setBursts] = useState(0)
  if (seen.day !== summary.eaten_on || seen.calories !== totals.calories) {
    if (seen.day === summary.eaten_on && totals.calories > seen.calories) setBursts(bursts + 1)
    setSeen({ day: summary.eaten_on, calories: totals.calories })
  }
  const label: MessageKey =
    head.kind === 'over' ? 'today.kcalOver' : head.kind === 'left' ? 'today.kcalLeft' : 'today.kcalEaten'

  // Where the day's calories came from: 4, 4 and 9 kcal a gram
  const macros: { id: string; label: MessageKey; grams: number; kcal: number }[] = [
    { id: 'protein', label: 'today.protein', grams: totals.protein, kcal: totals.protein * 4 },
    { id: 'carbs', label: 'today.carbs', grams: totals.carbs, kcal: totals.carbs * 4 },
    { id: 'fat', label: 'today.fat', grams: totals.fat, kcal: totals.fat * 9 },
  ]
  const fromMacros = macros.reduce((sum, macro) => sum + macro.kcal, 0)

  const offsets = macros.map((_, i) => macros.slice(0, i).reduce((sum, macro) => sum + macro.kcal, 0))
  const most = Math.max(1, ...MEAL_TYPES.map((meal) => summary.meals[meal].calories))

  return (
    <section className={over ? 'fuel over' : 'fuel'} aria-label={t('fuel.title')}>
      <header>
        <h2>
          <Glyph name="foods" />
          {t(summary.eaten_on === localDateString() ? 'dash.nutrition' : 'dash.nutritionDay')}
        </h2>
        {target === null ? (
          <button type="button" className="dash-all set-target" onClick={onSetTarget}>
            {t('today.setTarget')}
          </button>
        ) : (
          <span className="fuel-share">{t('dash.ofTarget', { percent: Math.round((100 * totals.calories) / target) })}</span>
        )}
      </header>
      <div className="fuel-body">
        <div className={reached ? 'donut reached' : 'donut'}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="51" className="donut-track" />
            {fromMacros > 0 &&
              macros.map(({ id, kcal }, i) => (
                <circle
                  key={id}
                  cx="60"
                  cy="60"
                  r="51"
                  pathLength="100"
                  className={`donut-${id}`}
                  strokeDasharray={`${Math.max(0, (100 * kcal) / fromMacros - 0.8)} 100`}
                  strokeDashoffset={(-100 * offsets[i]) / fromMacros}
                />
              ))}
          </svg>
          <p className="calories">
            <span key={bursts} className={bursts > 0 ? 'big pop' : 'big'}>
              {formatKcal(head.kcal)}
            </span>{' '}
            <span className="calories-of">{t(label)}</span>
          </p>
        </div>
        <dl className="fuel-macros">
          {macros.map(({ id, label: name, grams, kcal }) => (
            <div key={id} className={id}>
              <dt>{t(name)}</dt>
              <dd>
                {formatKcal(grams)}
                <small> g</small>
              </dd>
              <dd className="share">{fromMacros > 0 ? `${Math.round((kcal / fromMacros) * 100)}%` : '–'}</dd>
            </div>
          ))}
        </dl>
        <div className="meal-bars" aria-hidden="true">
          {MEAL_TYPES.map((meal) => (
            <span key={meal} className={meal}>
              <span style={{ height: `${Math.max(3, (100 * summary.meals[meal].calories) / most)}%` }} />
              <small>{t(MEAL_LABELS[meal]).charAt(0)}</small>
            </span>
          ))}
        </div>
      </div>
      {target !== null && (
        <>
          <div
            className="visually-hidden"
            role="progressbar"
            aria-label={t('today.caloriesEaten')}
            aria-valuemin={0}
            aria-valuemax={target}
            aria-valuenow={Math.round(totals.calories)}
          />
          <p className="fuel-of">
            <span>{t('fuel.eaten', { kcal: formatKcal(totals.calories) })}</span>
            <span>{t('fuel.target', { kcal: formatKcal(target) })}</span>
          </p>
        </>
      )}
    </section>
  )
}

/**
 * Copy one meal of the shown day to another meal or day, then say what
 * was copied where.
 */
function CopyMealForm({
  token,
  day,
  meal,
  onCopied,
  onClose,
}: {
  token: string
  day: string
  meal: MealType
  onCopied: (message: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [toDay, setToDay] = useState(() => defaultCopyDay(day, localDateString()))
  const [toMeal, setToMeal] = useState<MealType>(meal)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const same = toDay === day && toMeal === meal

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    try {
      const copied = await copyMeal(token, {
        from_day: day,
        from_meal: meal,
        to_day: toDay,
        to_meal: toMeal,
      })
      const where = { meal: t(MEAL_LABELS[toMeal]), day: formatDay(toDay) }
      onCopied(
        copied.length === 0
          ? t('today.nothingToCopy')
          : t('today.copied', { count: copied.length, ...where }),
      )
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="copy-form"
      aria-label={t('today.copyTitle', { meal: t(MEAL_LABELS[meal]) })}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <label>
        {t('today.copyToDay')}
        <input
          type="date"
          required
          value={toDay}
          // Clearing the field gives an empty string: keep the last day
          onChange={(event) => event.target.value && setToDay(event.target.value)}
        />
      </label>
      <label>
        {t('today.copyToMeal')}
        <select value={toMeal} onChange={(event) => setToMeal(event.target.value as MealType)}>
          {MEAL_TYPES.map((option) => (
            <option key={option} value={option}>
              {t(MEAL_LABELS[option])}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button type="submit" disabled={busy || same}>
          {busy ? t('today.copying') : t('today.copy')}
        </button>
        <button type="button" className="link" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
      {same && <p className="muted">{t('today.copySame')}</p>}
      {error && <p className="error">{error}</p>}
    </form>
  )
}

/** Optional macro field: empty means 0, as the API's default. */
function optionalGrams(value: string): number | undefined {
  return value === '' ? undefined : Number(value)
}

/**
 * Log something without a food: a restaurant dish, a snack with only a
 * label's kcal. Folded away until asked for; it works with no foods at all.
 */
function QuickAddForm({
  day,
  meal,
  onAdded,
  logQuick,
}: {
  day: string
  // The meal open on the page: the form starts there, as the logger does
  meal: MealType
  onAdded: () => void
  // Logs now, or (with no answer) keeps it on this device
  logQuick: (body: QuickEntryInput, name: string) => Promise<unknown>
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [mealType, setMealType] = useState<MealType>(meal)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!open) {
    return (
      <button
        type="button"
        className="secondary quick-open"
        onClick={() => {
          setMealType(meal)
          setOpen(true)
        }}
      >
        {t('quick.open')}
      </button>
    )
  }

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    try {
      await logQuick(
        {
          eaten_on: day,
          meal_type: mealType,
          calories: Number(calories),
          // Empty name: the server's default ("Quick add")
          ...(name.trim() && { name: name.trim() }),
          protein: optionalGrams(protein),
          carbs: optionalGrams(carbs),
          fat: optionalGrams(fat),
        },
        name.trim() || t('quick.open'),
      )
      // Keep the meal: the next one is often for the same meal
      setName('')
      setCalories('')
      setProtein('')
      setCarbs('')
      setFat('')
      onAdded()
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  const macros: [string, string, (value: string) => void][] = [
    [t('today.protein'), protein, setProtein],
    [t('today.carbs'), carbs, setCarbs],
    [t('today.fat'), fat, setFat],
  ]

  return (
    <form
      className="quick-form"
      aria-label={t('quick.title')}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <h2>{t('quick.title')}</h2>
      <p className="muted">{t('quick.optional')}</p>
      <div className="quick-fields">
        <label className="quick-name">
          {t('quick.name')}
          <input
            value={name}
            maxLength={100}
            placeholder={t('quick.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t('quick.calories')}
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={5000}
            step="any"
            required
            value={calories}
            onChange={(event) => setCalories(event.target.value)}
          />
        </label>
        <label>
          {t('today.meal')}
          <select
            value={mealType}
            onChange={(event) => setMealType(event.target.value as MealType)}
          >
            {MEAL_TYPES.map((meal) => (
              <option key={meal} value={meal}>
                {t(MEAL_LABELS[meal])}
              </option>
            ))}
          </select>
        </label>
        {macros.map(([label, value, setValue]) => (
          <label key={label}>
            {t('quick.macro', { macro: label })}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={500}
              step="any"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? t('today.adding') : t('today.add')}
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

/** An empty meal: yesterday's again in one tap, when there was one. */
function Yesterday({
  token,
  day,
  meal,
  onCopied,
}: {
  token: string
  day: string
  meal: MealType
  onCopied: (message: string) => void
}) {
  const { t, locale } = useI18n()
  const [entries, setEntries] = useState<MealEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const before = shiftDate(day, -1)

  useEffect(() => {
    let cancelled = false
    fetchEntries(token, before).then(
      (list) => {
        if (!cancelled) setEntries(list.filter((entry) => entry.meal_type === meal))
      },
      // Only a shortcut: without it the meal is just empty
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [token, before, meal])

  async function again() {
    setBusy(true)
    setError(null)
    try {
      const copied = await copyMeal(token, { from_day: before, from_meal: meal, to_day: day, to_meal: meal })
      onCopied(t('today.copied', { count: copied.length, meal: t(MEAL_LABELS[meal]), day: formatDay(day) }))
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  if (entries.length === 0) return <p className="muted meal-empty">{t('today.mealEmpty')}</p>
  return (
    <div className="meal-empty">
      <button type="button" className="yesterday" disabled={busy} onClick={() => void again()}>
        <strong>{t('today.asYesterday')}</strong>
        <span className="muted">{entries.map((entry) => entryName(entry, locale)).join(', ')}</span>
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

function EntryList({
  token,
  day,
  data,
  openMeal,
  deletingKey,
  editingKey,
  foods,
  onEdit,
  onSave,
  onDelete,
  onCopied,
  onSavedMeal,
}: {
  token: string
  day: string
  data: DayData
  // The meal shown in full, the one new entries go to
  openMeal: MealType
  deletingKey: string | null
  // The food entry whose amount and meal are being changed, in place
  editingKey: string | null
  // The user's foods, for an entry's kcal per 100 g (null: not loaded yet)
  foods: Food[] | null
  onEdit: (entry: MealEntry | null) => void
  onSave: (entry: MealEntry & { grams: number }, change: MealEntryUpdate) => Promise<void>
  onDelete: (entry: MealEntry) => void
  onCopied: (message: string) => void
  onSavedMeal: (saved: SavedMeal) => void
}) {
  const { t, locale } = useI18n()
  // One form at a time under a meal's title: copy it, or save it by a name
  const [copying, setCopying] = useState<MealType | null>(null)
  const [saving, setSaving] = useState<MealType | null>(null)
  const [cooking, setCooking] = useState<MealType | null>(null)
  const meal = openMeal
  const entries = data.entries.filter((entry) => entry.meal_type === meal)
  if (entries.length === 0) return <Yesterday key={`${day}-${meal}`} token={token} day={day} meal={meal} onCopied={onCopied} />

  return (
          <section className="meal" aria-label={t(MEAL_LABELS[meal])}>
            <ul className="rows">
              {entries.map((entry) => {
                const name = entryName(entry, locale)
                const grams = entry.grams
                const editing = editingKey === entryKey(entry)
                const label = (
                  <>
                    {name}{' '}
                    <span className="muted nowrap">
                      {grams === null
                        ? t('quick.label')
                        : entry.portion
                          ? portionLabel(entry.portion, entry.portion.count, locale)
                          : `${formatDecimal(grams)} g`}
                    </span>
                    {entry.estimated && (
                      <>
                        {' '}
                        <EstimateTag />
                      </>
                    )}
                  </>
                )
                return (
                  <li key={entryKey(entry)}>
                    {/* A food entry opens to change its grams and meal; a quick
                        one has no grams (deleting and adding it again does) */}
                    {grams === null ? (
                      <span className="grow">{label}</span>
                    ) : (
                      <button
                        id={`entry-open-${entryKey(entry)}`}
                        type="button"
                        className="grow entry-open"
                        aria-expanded={editing}
                        aria-controls={editing ? `entry-edit-${entryKey(entry)}` : undefined}
                        // The visible text, after the verb: voice control finds it by what it shows
                        aria-label={[
                          `${t('edit.open', { food: name })} ${
                            entry.portion ? portionLabel(entry.portion, entry.portion.count, locale) : `${formatDecimal(grams)} g`
                          }`,
                          ...(entry.estimated ? [t('estimate.tag')] : []),
                        ].join(', ')}
                        onClick={() => onEdit(editing ? null : entry)}
                      >
                        {label}
                      </button>
                    )}
                    {/* Right after the name, so Tab goes there next; CSS puts
                        it under the row */}
                    {editing && grams !== null && (
                      <EntryEdit
                        id={`entry-edit-${entryKey(entry)}`}
                        entry={{ ...entry, grams }}
                        name={name}
                        per100g={foods?.find((food) => food.id === entry.food_id)?.calories_per_100g}
                        onSave={(change) => onSave({ ...entry, grams }, change)}
                        onCancel={() => {
                          onEdit(null)
                          // Back to the name it opened from, not the page's top
                          const key = entryKey(entry)
                          requestAnimationFrame(() => document.getElementById(`entry-open-${key}`)?.focus())
                        }}
                      />
                    )}
                    <span>{formatKcal(entry.calories)} kcal</span>
                    <button
                      type="button"
                      className="icon"
                      aria-label={t('today.deleteEntry', { food: entryName(entry, locale) })}
                      disabled={deletingKey === entryKey(entry)}
                      onClick={() => onDelete(entry)}
                    >
                      <Icon name="close" />
                    </button>
                  </li>
                )
              })}
            </ul>
            {copying === meal ? (
              <CopyMealForm
                token={token}
                day={day}
                meal={meal}
                onCopied={(message) => {
                  setCopying(null)
                  onCopied(message)
                }}
                onClose={() => setCopying(null)}
              />
            ) : cooking === meal ? (
              <CookedForm
                token={token}
                day={day}
                meal={meal}
                entries={entries}
                onDone={(message) => {
                  setCooking(null)
                  onCopied(message)
                  // The form is gone and the meal shorter: stay with the meal
                  requestAnimationFrame(() => document.querySelector('section.meal')?.scrollIntoView({ block: 'center' }))
                }}
                onClose={() => setCooking(null)}
              />
            ) : saving === meal ? (
              <SaveMealForm
                token={token}
                day={day}
                meal={meal}
                onSaved={(saved) => {
                  setSaving(null)
                  onSavedMeal(saved)
                  requestAnimationFrame(() => document.getElementById(`save-meal-open-${meal}`)?.focus())
                }}
                onClose={() => {
                  setSaving(null)
                  // Back to the link it opened from
                  requestAnimationFrame(() => document.getElementById(`save-meal-open-${meal}`)?.focus())
                }}
              />
            ) : (
              <div className="meal-actions">
                <button
                  type="button"
                  className="link"
                  aria-label={t('today.copyTitle', { meal: t(MEAL_LABELS[meal]) })}
                  onClick={() => setCopying(meal)}
                >
                  {t('today.copyOpen')}
                </button>
                <button
                  id={`save-meal-open-${meal}`}
                  type="button"
                  className="link"
                  // The visible words first, for voice control
                  aria-label={t('saved.openNamed', { meal: t(MEAL_LABELS[meal]) })}
                  onClick={() => setSaving(meal)}
                >
                  {t('saved.open')}
                </button>
                <button type="button" className="link" onClick={() => setCooking(meal)}>
                  {t('cooked.open')}
                </button>
              </div>
            )}
          </section>
  )
}

export default function TodayPage({
  token,
  headerSlot,
  weightUnit,
  userId,
  onOpenWorkout,
  onNewWorkout,
  onOpenTab,
  onSwitchLanguage,
}: {
  onSwitchLanguage: () => void
  token: string
  // The next step is on another tab: a target in Profile, training to begin
  onNewWorkout: () => void
  onOpenTab: (tab: 'profile' | 'workouts' | 'programs' | 'progress') => void
  // A workout just started from the next program day: Workouts opens it
  /** In the Training tab: to train it now, or to read it */
  onOpenWorkout: (workoutId: number, train: boolean) => void
  // Whose entries the offline outbox holds: only theirs go with this token
  userId: number
  // Where the day picker goes: the app header, next to the wordmark
  headerSlot: HTMLElement | null
  weightUnit: WeightUnit
}) {
  const { t, locale } = useI18n()
  const [day, setDay] = useState(localDateString)
  const [foods, setFoods] = useState<Food[] | null>(null)
  const [recent, setRecent] = useState<Food[]>([])
  // Null until the first answer (or failure): the page waits for it, so
  // its chips do not push the others along under a thumb
  const [savedMeals, setSavedMeals] = useState<SavedMeal[] | null>(null)
  // One key per saved meal, day and meal, kept until a definite answer:
  // a tap again after a lost answer is the same request, not a second meal.
  // `after` is the last day load started before the failure: a load of that
  // day started later shows what is there, so a tap after it means another
  const logKeys = useRef(new Map<string, { day: string; key: string; after: number }>())
  // Day loads, counted as they start
  const loads = useRef(0)
  // A failed Undo: kept over the reload that follows, until the next change
  const [undoError, setUndoError] = useState<string | null>(null)
  // A saved meal being logged: its chips wait, so one tap logs it once
  const [loggingSaved, setLoggingSaved] = useState(false)
  const [data, setData] = useState<DayData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deletingKey, setDeletingKey] = useState<string | null>(null)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  // What gets focus once the day has loaded again, after a change is saved
  const focusAfterLoad = useRef<string | null>(null)
  useEffect(() => {
    const id = focusAfterLoad.current
    if (!id) return
    const target = document.getElementById(id)
    if (!target) return
    focusAfterLoad.current = null
    target.focus()
  }, [data])
  // What the last copy did; cleared when the shown day changes
  const [notice, setNotice] = useState<string | null>(null)
  // The meal new entries go to, and the one shown in full
  const [meal, setMeal] = useState<MealType>(() => mealForHour(new Date().getHours()))
  // "Added ... · Undo" after a one-tap or searched entry
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  // Bumped after every change, to re-run the effect that loads the day
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)
  // The weight's chart and list, instead of the day, until its back link
  const [showWeight, setShowWeight] = useState(false)
  // Bumped after a failed start, to look for the next day again
  const [starts, setStarts] = useState(0)
  const training = useTraining(token, starts)
  const hunter = useHunter(token, version)
  const dash = useDash(token, version)
  // The charts are drawn once, on opening the app, not on every way back here
  const [arriving, setArriving] = useState(true)
  // Entries logged with no connection, waiting on this device (outbox.ts)
  const [pending, setPending] = useState<OutboxItem[]>(() => loadOutbox(localStorage).filter((i) => i.owner === userId))
  // Those the server refused, shown until dismissed: not the page's error,
  // which the next load clears
  const [refused, setRefused] = useState<Refused[]>(() =>
    loadRefused(localStorage).filter((r) => r.item.owner === userId),
  )
  const refusedRef = useRef<HTMLDivElement>(null)
  // After a dismiss: the key whose button takes focus, or null for the list
  const focusAfterDismiss = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    const target = focusAfterDismiss.current
    if (target === undefined) return
    focusAfterDismiss.current = undefined
    const list = refusedRef.current
    const button = target === null ? null : list?.querySelector<HTMLButtonElement>(`li[data-key="${target}"] button`)
    ;(button ?? list)?.focus()
  }, [refused])
  // Another tab may refuse or dismiss one: show the same list here
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === REFUSED_KEY || event.key === null) {
        setRefused(loadRefused(localStorage).filter((r) => r.item.owner === userId))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [userId])
  const refreshPending = useCallback(() => {
    setPending(loadOutbox(localStorage).filter((i) => i.owner === userId))
    setRefused(loadRefused(localStorage).filter((r) => r.item.owner === userId))
  }, [userId])
  const sendItem = useCallback(
    (item: OutboxItem) =>
      item.kind === 'entry' ? createEntry(token, item.body, item.key) : createQuickEntry(token, item.body, item.key),
    [token],
  )
  const flushing = useRef(false)
  const flush = useCallback(async () => {
    if (flushing.current) return
    flushing.current = true
    try {
      // A due renewal first: the queue then goes out with a working session.
      // Refused (401): logged out already; the queue stays on the device
      if ((await renewWhenDue()).outcome === 'rejected') return
      const result = await flushOutbox(localStorage, userId, sendItem, tokenSubject(token))
      refreshPending()
      if (result.sent > 0) {
        setVersion((v) => v + 1)
        setToast({ id: Date.now(), text: t('offline.sent', { count: String(result.sent) }) })
      }
    } finally {
      flushing.current = false
    }
  }, [userId, sendItem, refreshPending, t, token])

  // On opening Today, and whenever the connection comes back
  useEffect(() => {
    void flush()
    const online = () => void flush()
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [flush])

  /** Log now; with no answer, keep it here and say so (the totals wait). */
  async function logOrKeep(kind: 'entry' | 'quick', body: MealEntryInput | QuickEntryInput, name: string) {
    setUndoError(null)
    const item = {
      key: newKey(),
      owner: userId,
      name,
      created_at: new Date().toISOString(),
      kind,
      body,
    } as OutboxItem
    const result = await logOrQueue(localStorage, item, sendItem)
    if ('queued' in result) {
      refreshPending()
      setToast({ id: Date.now(), text: t('offline.queued', { name }) })
    } else {
      // A connection again: anything still waiting goes now
      void flush()
    }
    return result
  }
  const logEntry = (body: MealEntryInput, name: string) => logOrKeep('entry', body, name)
  const logQuick = (body: QuickEntryInput, name: string) => logOrKeep('quick', body, name)

  // Reloaded after every change too: a chip shows how much was logged last time
  useEffect(() => {
    let cancelled = false
    fetchFoods(token)
      .then((list) => {
        if (!cancelled) setFoods(list)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, version])

  // The chips' order, fixed for this visit and day: a chip just used keeps
  // its place (its quantity updates); new foods go to the end
  const chipOrder = useRef<{ day: string; ids: number[] } | null>(null)

  // Reloaded after every change, for the quantities and new foods
  useEffect(() => {
    let cancelled = false
    fetchRecentFoods(token)
      .then((list) => {
        if (cancelled) return
        const order = chipOrder.current
        const kept = order && order.day === day ? keepOrder(list, order.ids) : list
        chipOrder.current = { day, ids: kept.map((food) => food.id) }
        setRecent(kept)
      })
      // Only a shortcut: without it the form still works, so no error shown
      .catch(() => {
        if (!cancelled) setRecent([])
      })
    return () => {
      cancelled = true
    }
  }, [token, version, day])

  // Reloaded after every change too: a saved meal shows its foods as they are now
  useEffect(() => {
    let cancelled = false
    fetchSavedMeals(token)
      .then((list) => {
        if (!cancelled) setSavedMeals(list)
      })
      // Only a shortcut, as the recent foods: the rest of the page works without it
      // A failed re-read keeps the chips it had
      .catch(() => {
        if (!cancelled) setSavedMeals((current) => current ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [token, version])

  /**
   * Log a saved meal into the chosen meal of the shown day, all of it or
   * nothing. The message offers Undo, which deletes the entries it made.
   */
  async function handleLogSaved(saved: SavedMeal) {
    const slot = `${saved.id}|${day}|${meal}`
    const key = logKeys.current.get(slot)?.key ?? newKey()
    logKeys.current.set(slot, { day, key, after: Infinity })
    setUndoError(null)
    setLoggingSaved(true)
    try {
      const entries = await logSavedMeal(token, saved.id, { eaten_on: day, meal_type: meal }, key)
      logKeys.current.delete(slot)
      reload()
      setToast({
        id: Date.now(),
        text: t('saved.logged', {
          name: saved.name,
          meal: t(MEAL_LABELS[meal]),
          items: t('today.items', { count: entries.length }),
        }),
        undo: async () => {
          // Each on its own: one that fails leaves the others removed. One
          // already gone (404) is done
          const results = await Promise.allSettled(entries.map((entry) => deleteMealEntry(token, entry)))
          const failed = results.flatMap((result) =>
            result.status === 'rejected' && !(result.reason instanceof ApiError && result.reason.status === 404)
              ? [result.reason]
              : [],
          )
          reload()
          if (failed.length > 0) {
            setUndoError(
              t('saved.undoPartial', {
                failed: String(failed.length),
                total: String(entries.length),
                message: describeError(failed[0]),
              }),
            )
          }
        },
      })
    } catch (err) {
      // A definite no (4xx): the next tap is a new request. No answer or a
      // 5xx: it may be logged already, and the same key makes a retry safe
      if (err instanceof ApiError && err.status < 500) logKeys.current.delete(slot)
      else logKeys.current.set(slot, { day, key, after: loads.current })
      setError(describeError(err))
    } finally {
      setLoggingSaved(false)
    }
  }

  useEffect(() => {
    // If the day changes before the answer arrives, ignore the stale answer
    let cancelled = false
    loads.current += 1
    const load = loads.current
    Promise.all([fetchSummary(token, day), fetchEntries(token, day)])
      .then(([summary, entries]) => {
        // A load cancelled (the day switched meanwhile) was never shown:
        // the user has not seen the day, so its kept keys stay
        if (cancelled) return
        // The day as it is now, seen after a lost answer: a saved meal's
        // tap from here is a new helping, not that request again
        for (const [slot, kept] of logKeys.current) {
          if (kept.day === day && load > kept.after) logKeys.current.delete(slot)
        }
        setData({ summary, entries })
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, day, version])

  /**
   * Delete at once, no confirm dialog: the message offers Undo, which logs
   * the same entry again (a quick entry with its own kcal and macros).
   */
  async function handleDelete(entry: MealEntry) {
    setUndoError(null)
    setDeletingKey(entryKey(entry))
    try {
      await deleteMealEntry(token, entry)
      reload()
      const food = entryName(entry, locale)
      const meal = t(MEAL_LABELS[entry.meal_type])
      setToast({
        id: Date.now(),
        text:
          entry.grams === null
            ? t('log.removedQuick', { food, meal })
            : t('log.removed', { food, grams: formatDecimal(entry.grams), meal }),
        undo: async () => {
          try {
            if (entry.grams === null || entry.food_id === null) {
              await createQuickEntry(token, {
                eaten_on: entry.eaten_on,
                meal_type: entry.meal_type,
                calories: entry.calories,
                name: entry.food_name,
                protein: entry.protein,
                carbs: entry.carbs,
                fat: entry.fat,
              })
            } else {
              await createEntry(token, {
                food_id: entry.food_id,
                eaten_on: entry.eaten_on,
                meal_type: entry.meal_type,
                grams: entry.grams,
                // As it was counted: "2 eggs" comes back as 2 eggs
                portion: entry.portion ?? null,
              })
            }
          } catch (err) {
            setError(describeError(err))
          }
          reload()
        },
      })
    } catch (err) {
      setError(describeError(err))
    } finally {
      setDeletingKey(null)
    }
  }

  /**
   * Change a food entry's grams and meal. The message offers Undo, which
   * puts back the amount and meal it had. Errors are the form's to say.
   */
  async function handleSave(entry: MealEntry & { grams: number }, change: MealEntryUpdate) {
    setUndoError(null)
    await updateEntry(token, entry.id, change)
    // Not the page's top: the same name, or the meal it moved to
    focusAfterLoad.current =
      change.meal_type === entry.meal_type ? `entry-open-${entryKey(entry)}` : `meal-line-${change.meal_type}`
    setEditingKey(null)
    reload()
    setToast({
      id: Date.now(),
      text: t('edit.saved', {
        food: entryName(entry, locale),
        grams: formatDecimal(change.grams),
        meal: t(MEAL_LABELS[change.meal_type]),
      }),
      undo: async () => {
        try {
          await updateEntry(token, entry.id, {
            grams: entry.grams,
            meal_type: entry.meal_type,
            portion: entry.portion ?? null,
          })
        } catch (err) {
          // Not reloaded: a reload would clear the error at once
          setError(describeError(err))
          return
        }
        reload()
      },
    })
  }

  // Data still showing the previous day counts as not loaded yet
  const current = data?.summary.eaten_on === day ? data : null
  // The page drawn once, when the day and the foods have both answered (or
  // failed): until then the cards would come one by one, each pushing the
  // ones below down under a thumb about to tap. After that, a new day only
  // swaps the day's own cards. A stalled connection neither answers nor
  // fails for long: after 3 s the cards show anyway, for logging offline.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 3000)
    return () => window.clearTimeout(timer)
  }, [])
  const ready = (current !== null && foods !== null && savedMeals !== null) || error !== null || waited
  const [opened, setOpened] = useState(false)
  // Set while rendering, as React suggests for state that follows other state
  if (ready && !opened) setOpened(true)
  const shown = opened || ready
  useEffect(() => {
    if (!shown || !arriving) return
    const timer = window.setTimeout(() => setArriving(false), 1300)
    return () => window.clearTimeout(timer)
  }, [shown, arriving])
  const wide = useMediaQuery(WIDE)
  const isToday = day === localDateString()

  // The weight's trend replaces Today until its back link
  if (showWeight) {
    return <WeightView token={token} unit={weightUnit} onBack={() => setShowWeight(false)} />
  }

  function changeDay(next: string) {
    setNotice(null)
    setUndoError(null)
    setEditingKey(null)
    focusAfterLoad.current = null
    // Another day has another page: from its top
    if (isToday !== (next === localDateString())) window.scrollTo(0, 0)
    setDay(next)
  }
  const picker = <DayPicker day={day} onChange={changeDay} />

  return (
    <div className={`page home${isToday ? ' dash-page' : ''}${arriving && !shown ? ' first' : ''}`}>
      <h1 className="visually-hidden">{t('nav.today')}</h1>
      <div className="home-top">
        {/* On a phone it sits in the header, beside the wordmark */}
        {headerSlot && !wide ? createPortal(picker, headerSlot) : picker}
        <WeekStrip token={token} day={day} version={version} onChange={changeDay} />
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p className="error">{error}</p>}
      {undoError && <p className="error">{undoError}</p>}
      {/* Always there, so a refusal that arrives is announced once, politely */}
      <div role="status" className="refused" ref={refusedRef} tabIndex={-1}>
        {refused.length > 0 && (
          <ul>
            {refused.map((r, index) => (
              <li key={r.item.key} data-key={r.item.key} className="error">
                {t('offline.refused', { name: r.item.name, message: r.message })}{' '}
                <button
                  type="button"
                  className="link"
                  aria-label={t('offline.dismissNamed', { name: r.item.name })}
                  onClick={() => {
                    dismissRefused(localStorage, r.item.key)
                    refreshPending()
                    // The button goes: focus to the next one's, or to the list
                    const next = refused[index + 1] ?? refused[index - 1]
                    focusAfterDismiss.current = next ? next.item.key : null
                  }}
                >
                  {t('offline.dismiss')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {(!current || !shown) && !error && <p className="muted">{t('app.loading')}</p>}

      {/* Mounted while hidden, so the cards below start loading at once */}
      <div className={`home-grid ${isToday ? 'dash' : 'other-day'}${arriving ? ' arriving' : ''}`} hidden={!shown}>
        {isToday && (
          <DashHero
            hunter={hunter}
            userId={userId}
            onOpenCharacter={() => onOpenTab('progress')}
            onOpenProfile={() => onOpenTab('profile')}
            onSwitchLanguage={onSwitchLanguage}
          />
        )}
        {isToday && (
          <DashStats
            dash={dash}
            unit={weightUnit}
            onOpenProgress={() => onOpenTab('progress')}
            onOpenWeight={() => (dash?.weights ? setShowWeight(true) : document.querySelector('.home-side')?.scrollIntoView())}
          />
        )}
        {isToday && (
          <div className="dash-right">
            {/* Only on today's page: it starts a workout for today */}
            <NextProgramDay
            token={token}
            unit={weightUnit}
            userId={userId}
            training={training}
            onOpen={onOpenWorkout}
            onStartFailed={() => setStarts((count) => count + 1)}
            onOpenWorkouts={() => onOpenTab('workouts')}
            onOpenPrograms={() => onOpenTab('programs')}
          />
            <DashBadge hunter={hunter} onOpen={() => onOpenTab('progress')} />
            <DashQuick
              onNewWorkout={onNewWorkout}
              onLogFood={() => document.getElementById('journal')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
              onOpen={onOpenTab}
            />
          </div>
        )}
        {isToday && <DashProgress dash={dash} unit={weightUnit} />}
        {isToday && <Quests hunter={hunter} />}
        {current ? (
          <SummaryCard summary={current.summary} onSetTarget={() => onOpenTab('profile')} />
        ) : (
          <div className="fuel" aria-hidden="true" />
        )}
        {isToday && training && training !== 'loading' && (
          <DashActivity
            workouts={training.workouts}
            next={training.next}
            summary={current?.summary ?? null}
            onOpenWorkout={(id) => onOpenWorkout(id, false)}
            onOpenAll={() => onOpenTab('workouts')}
          />
        )}
      </div>
      <div className="journal" id="journal" hidden={!shown}>
        <div className="home-food">
        <MealTabs
          meal={meal}
          summary={current?.summary ?? null}
          onChange={(next) => {
            setEditingKey(null)
            setMeal(next)
          }}
        />
        {foods && (
          <FoodLogger
            token={token}
            day={day}
            meal={meal}
            foods={foods}
            recent={recent}
            saved={savedMeals ?? []}
            loggingSaved={loggingSaved}
            onLogSaved={(saved) => void handleLogSaved(saved)}
            logEntry={logEntry}
            onLogged={(entry, name) => {
              reload()
              setToast({
                id: Date.now(),
                text: t('log.added', {
                  food: name,
                  grams: formatDecimal(entry.grams ?? 0),
                  meal: t(MEAL_LABELS[entry.meal_type]),
                }),
                undo: async () => {
                  try {
                    await deleteMealEntry(token, entry)
                  } catch (err) {
                    setError(describeError(err))
                  }
                  reload()
                },
              })
            }}
          />
        )}
        <PendingEntries items={pending.filter((item) => item.body.eaten_on === day)} />

        {current && (
          <EntryList
            token={token}
            day={day}
            data={current}
            openMeal={meal}
            foods={foods}
            deletingKey={deletingKey}
            editingKey={editingKey}
            onEdit={(entry) => setEditingKey(entry ? entryKey(entry) : null)}
            onSave={handleSave}
            onDelete={(entry) => {
              if (editingKey === entryKey(entry)) setEditingKey(null)
              void handleDelete(entry)
            }}
            onCopied={(message) => {
              setUndoError(null)
              setNotice(message)
              // The shown day changes when copied onto it; recents either way
              reload()
            }}
            onSavedMeal={(saved) => {
              setUndoError(null)
              reload()
              setToast({
                id: Date.now(),
                text: t('saved.saved', {
                  name: saved.name,
                  items: t('today.items', { count: saved.items.length }),
                  kcal: formatKcal(saved.totals.calories),
                }),
                undo: async () => {
                  try {
                    await deleteSavedMeal(token, saved.id)
                  } catch (err) {
                    // Gone already (404): what Undo wanted
                    if (!(err instanceof ApiError && err.status === 404)) setUndoError(describeError(err))
                  }
                  reload()
                },
              })
            }}
          />
        )}
        <QuickAddForm day={day} meal={meal} onAdded={reload} logQuick={logQuick} />
        </div>
        <div className="home-side">
          <WeightCard token={token} day={day} unit={weightUnit} onOpen={() => setShowWeight(true)} />
        </div>
      </div>
      <Toast message={toast} onDone={clearToast} />
    </div>
  )
}

/** What waits on this device for the shown day: not in the totals yet. */
function PendingEntries({ items }: { items: OutboxItem[] }) {
  const { t } = useI18n()
  if (items.length === 0) return null
  return (
    <section className="pending" aria-label={t('offline.pendingTitle')}>
      <h3>{t('offline.pendingTitle')}</h3>
      <ul className="rows">
        {items.map((item) => (
          <li key={item.key}>
            <span className="grow">{item.name}</span>
            <span className="muted small">
              {t(MEAL_LABELS[item.body.meal_type])}
              {item.kind === 'entry' ? ` · ${formatDecimal(item.body.grams)} g` : ` · ${formatKcal(item.body.calories)} kcal`}
            </span>
          </li>
        ))}
      </ul>
      <p className="muted small">{t('offline.pendingNote')}</p>
    </section>
  )
}
