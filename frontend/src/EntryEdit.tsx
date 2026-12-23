import { useEffect, useRef, useState } from 'react'
import { describeError } from './api'
import type { MealEntry, MealEntryUpdate, MealType } from './api'
import { formatKcal } from './format'
import { useI18n } from './i18n/context'
import { MAX_GRAMS, kcalFor, rescaledKcal, stepGrams } from './logging'
import Icon from './Icon'
import MealPicker from './MealPicker'

/**
 * A logged food's amount and meal, changed where it is listed: the same
 * stepper as logging, the four meals, and Save saying the kcal it will
 * count. Escape or Cancel leaves it as it was. Errors (a meal full, the
 * entry gone, no connection) stay here, said at once.
 */
export default function EntryEdit({
  id,
  entry,
  name,
  per100g,
  onSave,
  onCancel,
}: {
  id?: string
  /** A food entry: grams not null */
  entry: MealEntry & { grams: number }
  name: string
  /** Its food's kcal per 100 g, as the server counts; else scaled from the entry */
  per100g?: number
  /** Resolves once saved; rejects with what to say */
  onSave: (change: MealEntryUpdate) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [grams, setGrams] = useState(entry.grams)
  const [meal, setMeal] = useState<MealType>(entry.meal_type)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const valid = Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS
  const unchanged = grams === entry.grams && meal === entry.meal_type
  const kcal = per100g === undefined ? rescaledKcal(entry.calories, entry.grams, grams) : kcalFor(per100g, grams)
  // A blank field counts as 0 for the stepper
  const step = (direction: 1 | -1) => setGrams((g) => stepGrams(Number.isFinite(g) ? g : 0, direction))

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  async function save() {
    if (!valid || busy) return
    if (unchanged) return onCancel()
    setError(null)
    setBusy(true)
    try {
      // PUT replaces the portion: kept while the grams are, else the amount is in grams now
      await onSave({ grams, meal_type: meal, portion: grams === entry.grams ? (entry.portion ?? null) : null })
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  return (
    <form
      id={id}
      className="entry-edit"
      // The check is valid's: above 0, at most MAX_GRAMS, any decimals
      noValidate
      aria-label={t('edit.title', { food: name })}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          // While saving, its answer (an error included) is still to come
          if (!busy) onCancel()
        }
      }}
    >
      <div className="stepper">
        <button
          type="button"
          className="icon"
          aria-label={t('log.less', { name })}
          onClick={() => step(-1)}
        >
          <Icon name="minus" />
        </button>
        <label>
          <span className="visually-hidden">{t('log.grams', { name })}</span>
          <input
            ref={input}
            type="number"
            inputMode="decimal"
            min={0.1}
            max={MAX_GRAMS}
            step="any"
            value={Number.isFinite(grams) ? grams : ''}
            onChange={(event) => setGrams(event.target.value === '' ? NaN : Number(event.target.value))}
          />
        </label>
        <span className="muted">g</span>
        <button
          type="button"
          className="icon"
          aria-label={t('log.more', { name })}
          onClick={() => step(1)}
        >
          <Icon name="plus" />
        </button>
      </div>
      <MealPicker meal={meal} onChange={setMeal} label="edit.mealGroup" />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={busy || !valid}>
          {valid ? t('edit.save', { kcal: formatKcal(kcal) }) : t('common.save')}
        </button>
        <button type="button" className="link" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}
