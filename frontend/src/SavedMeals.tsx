import { useEffect, useRef, useState } from 'react'
import {
  createSavedMeal,
  deleteSavedMeal,
  describeError,
  fetchSavedMeals,
  replaceSavedMeal,
  saveMealFromDay,
} from './api'
import Glyph from './Glyph'
import type { MealType, SavedMeal, SavedMealItem } from './api'
import Icon from './Icon'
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
  // A change's message with Undo, and the foods that Undo would put back;
  // null takes the last change's Undo away when a new change starts
  onToast: (message: Omit<ToastMessage, 'id'> | null, restores?: number[]) => void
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
  // Bumped when a change or an Undo starts and when it ends: a list read
  // under an older count may predate it, and would put the old meal back
  const changes = useRef(0)

  useEffect(() => {
    let cancelled = false
    const started = changes.current
    fetchSavedMeals(token)
      .then((list) => {
        if (cancelled) return
        if (changes.current !== started) {
          reload()
          return
        }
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

  /** The list with one meal as the API last gave it, by name as the API sorts them. */
  function put(meal: SavedMeal) {
    setMeals((current) =>
      [...(current ?? []).filter((m) => m.id !== meal.id), meal].sort((a, b) => a.name.localeCompare(b.name)),
    )
  }

  /** Run a change; its errors show in the open meal, which stays open. */
  async function change(work: () => Promise<void>) {
    setFormError(null)
    setError(null)
    // An older change's Undo would put back what this one changes
    onToast(null)
    setBusy(true)
    changes.current += 1
    try {
      await work()
    } catch (err) {
      setFormError(describeError(err))
    } finally {
      changes.current += 1
      setBusy(false)
    }
  }

  /**
   * What Undo does: put it back as it was; the list shows what the API
   * answers. Not read again: a failed Undo's error stays until the next change.
   */
  function undoWith(work: () => Promise<SavedMeal>) {
    return async () => {
      setBusy(true)
      changes.current += 1
      try {
        put(await work())
      } catch (err) {
        setError(describeError(err))
      } finally {
        changes.current += 1
        setBusy(false)
      }
    }
  }

  /** The foods in `before` that `after` has not: what an Undo brings back. */
  function restored(before: SavedMeal, after: SavedMeal | null): number[] {
    const kept = new Set(after?.items.map((item) => item.food_id) ?? [])
    return before.items.flatMap((item) => (item.food_id !== null && !kept.has(item.food_id) ? [item.food_id] : []))
  }

  function rename(meal: SavedMeal) {
    const next = name.trim()
    return change(async () => {
      // The answer goes in at once: the next tap works on it, not on the old list
      put(await replaceSavedMeal(token, meal.id, toSavedMealInput(meal, next)))
      close(meal.id)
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
      const after = await replaceSavedMeal(token, meal.id, toSavedMealInput(rest))
      put(after)
      // The row stays open; focus goes to its head, as the × it was on is gone
      focusAfter.current = meal.id
      onToast(
        {
          text: t('saved.itemRemoved', { item, name: meal.name }),
          undo: undoWith(() => replaceSavedMeal(token, meal.id, toSavedMealInput(meal))),
        },
        restored(meal, after),
      )
    })
  }

  function remove(meal: SavedMeal) {
    return change(async () => {
      await deleteSavedMeal(token, meal.id)
      setMeals((current) => current?.filter((m) => m.id !== meal.id) ?? null)
      setOpenId(null)
      focusAfter.current = 'title'
      // Made again: the same name and items, under a new id
      onToast(
        {
          text: t('saved.removed', { name: meal.name }),
          undo: undoWith(() => createSavedMeal(token, toSavedMealInput(meal))),
        },
        restored(meal, null),
      )
    })
  }

  return (
    <section className="saved-meals" aria-labelledby="saved-meals-title">
      <div className="card-head">
        <h2 id="saved-meals-title" ref={titleRef} tabIndex={-1}>
          <Glyph name="star" />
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
                  ref={(element) => {
                    if (element) rowRefs.current.set(meal.id, element)
                    else rowRefs.current.delete(meal.id)
                  }}
                  onClick={() => (isOpen ? close(meal.id) : open(meal))}
                >
                  <span className="grow">
                    <strong>{meal.name}</strong>{' '}
                    <span className="muted small food-macros">{items}</span>
                  </span>{' '}
                  <span className="food-kcal">
                    <span className="kcal">{formatKcal(meal.totals.calories)}</span>
                    <span className="muted small"> kcal</span>
                  </span>
                  <Icon name="down" />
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
                            <span>{formatDecimal(item.calories)} kcal</span>
                            {/* The last one stays: deleting the meal takes it */}
                            {meal.items.length > 1 && (
                              <button
                                type="button"
                                className="icon"
                                aria-label={t('saved.removeItem', { item: itemName, name: meal.name })}
                                disabled={busy}
                                onClick={() => void removeItem(meal, index)}
                              >
                                <Icon name="close" />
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
