import { useEffect, useRef, useState } from 'react'
import {
  createSavedMeal,
  deleteSavedMeal,
  describeError,
  fetchSavedMeals,
  replaceSavedMeal,
  saveMealFromDay,
} from './api'
import type { MealType, SavedMeal, SavedMealItem } from './api'
import { EstimateTag } from './Estimate'
import { formatDecimal, formatKcal } from './format'
import { useI18n } from './i18n/context'
import { MEAL_LABELS, entryName } from './logging'
import { portionLabel } from './portions'
import { toSavedMealInput } from './savedMeals'
import type { ToastMessage } from './Toast'

/** The longest name the API takes. */
const MAX_NAME = 100

/**
 * Keep one meal of the shown day under a name, to log it again in one tap.
 * The meal's name is offered, selected, so typing replaces it.
 */
export function SaveMealForm({
  token,
  day,
  meal,
  onSaved,
  onClose,
}: {
  token: string
  day: string
  meal: MealType
  onSaved: (saved: SavedMeal) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(() => t(MEAL_LABELS[meal]))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const title = t('saved.formTitle', { meal: t(MEAL_LABELS[meal]) })

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    try {
      onSaved(await saveMealFromDay(token, { name: name.trim(), from_day: day, from_meal: meal }))
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="save-meal-form"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <label>
        {t('saved.name')}
        <input
          required
          autoFocus
          maxLength={MAX_NAME}
          value={name}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div className="actions">
        <button type="submit" disabled={busy || name.trim() === ''}>
          {busy ? t('common.saving') : t('common.save')}
        </button>
        <button type="button" className="link" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

/** What one item is: "2 eggs", "150 g", or a quick add. */
function itemAmount(item: SavedMealItem, quickLabel: string, locale: Parameters<typeof portionLabel>[2]): string {
  if (item.quick || item.grams === null) return quickLabel
  if (item.portion) return portionLabel(item.portion, item.portion.count, locale)
  return `${formatDecimal(item.grams)} g`
}

/**
 * The saved meals on Foods: open one to see what is in it, rename it, take
 * an item out, or delete it. Each change offers Undo through onToast.
 */
export function SavedMealsCard({
  token,
  version,
  onToast,
}: {
  token: string
  // Bumped when the foods change: a saved meal shows its foods as they are now
  version: number
  onToast: (message: Omit<ToastMessage, 'id'>) => void
}) {
  const { t, locale } = useI18n()
  const [meals, setMeals] = useState<SavedMeal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [own, setOwn] = useState(0)
  const reload = () => setOwn((v) => v + 1)
  const rowRefs = useRef(new Map<number, HTMLButtonElement>())
  const titleRef = useRef<HTMLHeadingElement>(null)
  // Once, after a close: the row it closed to, or the title when it went
  const focusAfter = useRef<number | 'title' | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchSavedMeals(token)
      .then((list) => {
        if (cancelled) return
        setMeals(list)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, version, own])

  useEffect(() => {
    const target = focusAfter.current
    if (target === null) return
    focusAfter.current = null
    if (target === 'title') titleRef.current?.focus()
    else (rowRefs.current.get(target) ?? titleRef.current)?.focus()
  })

  function open(meal: SavedMeal) {
    setOpenId(meal.id)
    setName(meal.name)
    setFormError(null)
  }

  function close(id: number) {
    setOpenId(null)
    setFormError(null)
    focusAfter.current = id
  }

  /** Run a change; its errors show in the open meal, which stays open. */
  async function change(work: () => Promise<void>) {
    setFormError(null)
    setBusy(true)
    try {
      await work()
    } catch (err) {
      setFormError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  /** What Undo does: put it back as it was, then show the list again. */
  function undoWith(work: () => Promise<unknown>) {
    return async () => {
      try {
        await work()
      } catch (err) {
        setError(describeError(err))
      }
      reload()
    }
  }

  function rename(meal: SavedMeal) {
    const next = name.trim()
    return change(async () => {
      await replaceSavedMeal(token, meal.id, toSavedMealInput(meal, next))
      close(meal.id)
      reload()
      onToast({
        text: t('saved.renamed', { name: next }),
        undo: undoWith(() => replaceSavedMeal(token, meal.id, toSavedMealInput(meal))),
      })
    })
  }

  function removeItem(meal: SavedMeal, index: number) {
    const item = entryName(meal.items[index], locale)
    return change(async () => {
      const rest = { ...meal, items: meal.items.filter((_, i) => i !== index) }
      await replaceSavedMeal(token, meal.id, toSavedMealInput(rest))
      reload()
      onToast({
        text: t('saved.itemRemoved', { item, name: meal.name }),
        undo: undoWith(() => replaceSavedMeal(token, meal.id, toSavedMealInput(meal))),
      })
    })
  }

  function remove(meal: SavedMeal) {
    return change(async () => {
      await deleteSavedMeal(token, meal.id)
      setOpenId(null)
      focusAfter.current = 'title'
      reload()
      // Made again: the same name and items, under a new id
      onToast({
        text: t('saved.removed', { name: meal.name }),
        undo: undoWith(() => createSavedMeal(token, toSavedMealInput(meal))),
      })
    })
  }

  return (
    <section className="card saved-meals" aria-labelledby="saved-meals-title">
      <div className="card-head">
        <h2 id="saved-meals-title" ref={titleRef} tabIndex={-1}>
          {t('saved.title')}
        </h2>
        {meals && meals.length > 0 && <span className="muted kcal">{meals.length}</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {meals === null && error && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setError(null)
            reload()
          }}
        >
          {t('app.tryAgain')}
        </button>
      )}
      {meals === null && !error && <p className="muted">{t('app.loading')}</p>}
      {meals?.length === 0 && <p className="muted">{t('saved.none')}</p>}
      {meals && meals.length > 0 && (
        <ul className="rows saved-list">
          {meals.map((meal) => {
            const isOpen = meal.id === openId
            const items = t('today.items', { count: meal.items.length })
            return (
              <li key={meal.id} className={isOpen ? 'saved-open' : undefined}>
                <button
                  type="button"
                  className="food-open"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `saved-meal-${meal.id}` : undefined}
                  aria-label={`${t('saved.change', { name: meal.name })}, ${items}, ${formatKcal(meal.totals.calories)} kcal`}
                  ref={(element) => {
                    if (element) rowRefs.current.set(meal.id, element)
                    else rowRefs.current.delete(meal.id)
                  }}
                  onClick={() => (isOpen ? close(meal.id) : open(meal))}
                >
                  <span className="grow">
                    <strong>{meal.name}</strong>
                    <span className="muted small food-macros">{items}</span>
                  </span>
                  <span className="food-kcal">
                    <span className="kcal">{formatKcal(meal.totals.calories)}</span>
                    <span className="muted small"> kcal</span>
                  </span>
                </button>
                {isOpen && (
                  <div id={`saved-meal-${meal.id}`} className="saved-detail">
                    <form
                      className="save-meal-form"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void rename(meal)
                      }}
                    >
                      <label>
                        {t('saved.name')}
                        <input
                          required
                          maxLength={MAX_NAME}
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                        />
                      </label>
                      <div className="actions">
                        <button type="submit" disabled={busy || name.trim() === '' || name.trim() === meal.name}>
                          {busy ? t('common.saving') : t('common.save')}
                        </button>
                        <button type="button" className="link" onClick={() => close(meal.id)}>
                          {t('common.cancel')}
                        </button>
                      </div>
                    </form>
                    {formError && <p className="error">{formError}</p>}
                    <ul className="rows saved-items">
                      {meal.items.map((item, index) => {
                        const itemName = entryName(item, locale)
                        return (
                          <li key={`${item.quick ? 'q' : 'f'}-${item.food_id ?? item.food_name}-${index}`}>
                            <span className="grow">
                              {itemName}{' '}
                              <span className="muted nowrap">{itemAmount(item, t('quick.label'), locale)}</span>
                              {item.estimated && (
                                <>
                                  {' '}
                                  <EstimateTag />
                                </>
                              )}
                            </span>
                            <span>{formatKcal(item.calories)} kcal</span>
                            {/* The last one stays: deleting the meal takes it */}
                            {meal.items.length > 1 && (
                              <button
                                type="button"
                                className="icon"
                                aria-label={t('saved.removeItem', { item: itemName, name: meal.name })}
                                disabled={busy}
                                onClick={() => void removeItem(meal, index)}
                              >
                                ×
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    <p className="muted small">{t('saved.followsFood')}</p>
                    <button
                      type="button"
                      className="link danger"
                      disabled={busy}
                      onClick={() => void remove(meal)}
                    >
                      {t('saved.deleteMeal')}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
