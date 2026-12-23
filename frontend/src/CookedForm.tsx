import { useRef, useState } from 'react'
import { createEntry, createFood, deleteMealEntry, describeError } from './api'
import type { Food, MealEntry, MealType } from './api'
import { cookedFood } from './cooked'
import { formatKcal } from './format'
import { useI18n } from './i18n/context'

/**
 * Cooked for more than one meal: the ingredients logged in this meal become
 * a dish, by the weight of the full pot, and the diary keeps only the portion
 * eaten. The dish stays among the user's foods for the next portions.
 */
export default function CookedForm({
  token,
  day,
  meal,
  entries,
  onDone,
  onClose,
}: {
  token: string
  day: string
  meal: MealType
  entries: MealEntry[]
  onDone: (message: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [cooked, setCooked] = useState('')
  const [portion, setPortion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // What an earlier try already did, so that a second one only goes on
  const made = useRef<{ food: Food; logged: boolean } | null>(null)
  const [begun, setBegun] = useState(false)
  const removed = useRef(new Set<MealEntry>())

  const eaten = Number(portion)
  const food = cookedFood(name.trim(), entries, Number(cooked))
  const valid = food !== null && eaten > 0 && eaten <= Number(cooked)

  async function handleSubmit() {
    if (!food) return setError(t('cooked.impossible'))
    if (!valid) return setError(t('cooked.tooMuch'))
    setBusy(true)
    setError(null)
    try {
      made.current ??= { food: await createFood(token, food), logged: false }
      const dish = made.current
      setBegun(true)
      if (!dish.logged) {
        await createEntry(token, { food_id: dish.food.id, eaten_on: day, meal_type: meal, grams: eaten })
        dish.logged = true
      }
      // Last, so that a lost connection never loses what was eaten
      for (const entry of entries) {
        if (removed.current.has(entry)) continue
        await deleteMealEntry(token, entry)
        removed.current.add(entry)
      }
      onDone(t('cooked.done', { name: dish.food.name, grams: portion }))
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  // Past the first step the amounts are the ones sent
  const fixed = busy || begun
  return (
    <form
      className="copy-form"
      aria-label={t('cooked.title')}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <p className="muted">{t('cooked.how')}</p>
      <label>
        {t('cooked.name')}
        <input required autoFocus maxLength={100} disabled={fixed} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        {t('cooked.weight')}
        <input type="number" inputMode="decimal" required min={1} step="any" disabled={fixed} value={cooked} onChange={(event) => setCooked(event.target.value)} />
      </label>
      <label>
        {t('cooked.portion')}
        <input type="number" inputMode="decimal" required min={1} max={5000} step="any" disabled={fixed} value={portion} onChange={(event) => setPortion(event.target.value)} />
      </label>
      {valid && (
        <p role="status">
          <strong>{t('cooked.worth', { kcal: formatKcal((food.calories_per_100g * eaten) / 100) })}</strong>
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={busy || name.trim() === ''}>
          {busy ? t('common.saving') : t('common.save')}
        </button>
        <button type="button" className="link" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
