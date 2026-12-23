import { useCallback, useEffect, useRef, useState } from 'react'
import MenuLibrary from './MenuLibrary'
import { EstimateNote, EstimateTag } from './Estimate'
import { FoodIcon } from './FoodIcon'
import {
  createFood,
  deleteFood,
  deleteFoodOnLeave,
  describeError,
  fetchFoods,
  setFavourite,
  updateFood,
} from './api'
import type { Food, FoodInput } from './api'
import CatalogFoodPicker from './CatalogFoodPicker'
import Glyph from './Glyph'
import Icon from './Icon'
import MacroBar from './MacroBar'
import FoodPortions from './FoodPortions'
import type { PortionsDraft } from './FoodPortions'
import { formatDecimal } from './format'
import { displayName, matchesFilter } from './logging'
import { useI18n } from './i18n/context'
import type { MessageKey } from './i18n/i18n'
import { SavedMealsCard } from './SavedMeals'
import Toast from './Toast'
import type { ToastMessage } from './Toast'
import { WIDE, useMediaQuery } from './useMediaQuery'

// Form inputs hold text; convert to numbers only on submit
type FoodFields = Record<keyof FoodInput, string>
type NutrientKey = Exclude<keyof FoodInput, 'name'>

// The backend's MAX_CALORIES_PER_100G (app/schemas.py). Pure fat is about
// 900, but USDA rounds per food: lard is 902, and a copy of it from the
// catalog must stay editable (the browser blocks a submit over max).
const MAX_CALORIES_PER_100G = 950

const NUTRIENT_FIELDS: { key: NutrientKey; label: MessageKey; max: number }[] = [
  { key: 'calories_per_100g', label: 'foods.calories', max: MAX_CALORIES_PER_100G },
  { key: 'protein_per_100g', label: 'foods.protein', max: 100 },
  { key: 'carbs_per_100g', label: 'foods.carbs', max: 100 },
  { key: 'fat_per_100g', label: 'foods.fat', max: 100 },
]

function toFields(food?: FoodInput): FoodFields {
  return {
    name: food?.name ?? '',
    calories_per_100g: food ? String(food.calories_per_100g) : '',
    protein_per_100g: food ? String(food.protein_per_100g) : '',
    carbs_per_100g: food ? String(food.carbs_per_100g) : '',
    fat_per_100g: food ? String(food.fat_per_100g) : '',
  }
}

function toInput(fields: FoodFields): FoodInput {
  return {
    name: fields.name,
    calories_per_100g: Number(fields.calories_per_100g),
    protein_per_100g: Number(fields.protein_per_100g),
    carbs_per_100g: Number(fields.carbs_per_100g),
    fat_per_100g: Number(fields.fat_per_100g),
  }
}

/**
 * Add or edit form. Shows the API's error if onSubmit throws. With
 * onDelete, an edit form also offers Delete (or says why it cannot).
 */
function FoodForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  onDelete,
  inDiary = false,
  draft,
  onDraft,
  focusName = false,
}: {
  initial?: FoodInput
  submitLabel: string
  onSubmit: (food: FoodInput) => Promise<void>
  onCancel?: () => void
  onDelete?: () => void
  inDiary?: boolean
  // What was typed before this form last went (kept by the page)
  draft?: FoodFields
  onDraft?: (fields: FoodFields) => void
  focusName?: boolean
}) {
  const { t } = useI18n()
  const [fields, setFields] = useState(() => draft ?? toFields(initial))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function setField(key: keyof FoodInput, value: string) {
    const next = { ...fields, [key]: value }
    setFields(next)
    onDraft?.(next)
  }

  async function handleSubmit() {
    setError(null)
    setBusy(true)
    try {
      await onSubmit(toInput(fields))
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="food-form"
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <label>
        {t('foods.name')}
        <input
          value={fields.name}
          onChange={(event) => setField('name', event.target.value)}
          // Opened with "+ New food" beside the list: straight to typing
          autoFocus={focusName}
          required
          maxLength={100}
        />
      </label>
      <fieldset className="nutrients">
        <legend className="muted">{t('foods.per100g')}</legend>
        {NUTRIENT_FIELDS.map(({ key, label, max }) => (
          <label key={key}>
            {t(label)}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={max}
              step="any"
              required
              value={fields[key]}
              onChange={(event) => setField(key, event.target.value)}
            />
          </label>
        ))}
      </fieldset>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? t('common.saving') : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
        {onDelete &&
          (inDiary ? (
            <span className="muted small push-end">{t('foods.inDiary')}</span>
          ) : (
            <button type="button" className="link danger push-end" onClick={onDelete}>
              {t('common.delete')}
            </button>
          ))}
      </div>
    </form>
  )
}

type Panel = 'new' | 'catalog' | null

export default function FoodsPage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const [foods, setFoods] = useState<Food[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [filter, setFilter] = useState('')
  // At most one of "New food" and "From the catalog" open, above the list
  const [panel, setPanel] = useState<Panel>(null)
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  // Each message a new id, so the timer restarts even for the same text
  const toastSeq = useRef(0)
  // A deletion waits as long as its Undo shows; the food is hidden meanwhile
  const pending = useRef<Food | null>(null)
  const [hiddenId, setHiddenId] = useState<number | null>(null)
  // On a phone, one of the two lists at a time
  const [showSaved, setShowSaved] = useState(false)
  // On a computer the list and what is open sit side by side: one thing
  // open at a time, in the plate beside the list
  const wide = useMediaQuery(WIDE)
  const detailRef = useRef<HTMLHeadingElement>(null)
  const rowRefs = useRef(new Map<number, HTMLButtonElement>())
  const focusRow = useRef<number | null>(null)
  const focusNew = useRef(false)
  const filterRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLButtonElement>(null)
  // What is open now, for a save that ends after another food was opened
  const open = useRef<{ id: number | null; panel: Panel }>({ id: null, panel: null })
  useEffect(() => {
    open.current = { id: editingId, panel }
  }, [editingId, panel])
  // What was typed and not saved: a form that goes (the window crosses the
  // width where the list and the food sit side by side, another food is
  // opened) comes back as it was. Keyed by the food's id, or 'new'.
  const [drafts, setDrafts] = useState<Record<string, FoodFields>>({})
  const [portionDrafts, setPortionDrafts] = useState<Record<number, PortionsDraft>>({})
  const [catalogText, setCatalogText] = useState('')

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

  /** Send the deletion that waited, if any (Undo not used). */
  const commitDelete = useCallback(async () => {
    const food = pending.current
    if (!food) return
    pending.current = null
    try {
      await deleteFood(token, food.id)
    } catch (err) {
      setError(`${food.name}: ${describeError(err)}`)
    } finally {
      setHiddenId(null)
      setVersion((v) => v + 1)
    }
  }, [token])

  // Leaving does not cancel a deletion: another tab of the app, a reload or
  // closing the browser tab sends it at once, in a request that outlives
  // the page (a plain fetch would be cancelled with it)
  useEffect(() => {
    function leave() {
      const food = pending.current
      pending.current = null
      if (food) deleteFoodOnLeave(token, food.id)
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [token])

  const toastDone = useCallback(() => {
    setToast(null)
    void commitDelete()
  }, [commitDelete])

  function saveDraft(key: string, fields: FoodFields) {
    setDrafts((current) => ({ ...current, [key]: fields }))
  }

  function dropDraft(key: string) {
    setDrafts((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  // A successful change makes an older list error (e.g. a failed delete)
  // stale. One that ends after its form went (another food opened) neither
  // closes what is open now nor loses its error: that shows over the list.
  async function handleCreate(food: FoodInput) {
    let created: Food
    try {
      created = await createFood(token, food)
    } catch (err) {
      if (open.current.panel === 'new') throw err
      setError(`${food.name}: ${describeError(err)}`)
      return
    }
    setError(null)
    dropDraft('new')
    if (open.current.panel === 'new') closeNew()
    toastSeq.current += 1
    setToast({ id: toastSeq.current, text: t('foods.added', { name: created.name }) })
    reload()
  }

  async function handleUpdate(food: Food, input: FoodInput) {
    try {
      await updateFood(token, food.id, input)
    } catch (err) {
      if (open.current.id === food.id) throw err
      setError(`${displayName(food, locale)}: ${describeError(err)}`)
      return
    }
    setError(null)
    dropDraft(`food-${food.id}`)
    if (open.current.id === food.id) closeFood(food.id)
    reload()
  }

  /** Close "New food"; focus goes back to its button. */
  function closeNew() {
    setPanel((current) => (current === 'new' ? null : current))
    focusNew.current = true
  }

  /** Open a food to change it; beside the list, focus goes to it. */
  function openFood(id: number) {
    setEditingId(id)
    if (wide) {
      setPanel(null)
      requestAnimationFrame(() => detailRef.current?.focus())
    }
  }

  /** Close it; focus goes back to its row. */
  function closeFood(id: number) {
    setEditingId((current) => (current === id ? null : current))
    focusRow.current = id
  }

  async function toggleFavourite(food: Food) {
    setError(null)
    try {
      await setFavourite(token, food.id, !food.favourite)
      reload()
    } catch (err) {
      setError(`${food.name}: ${describeError(err)}`)
    }
  }

  /** No dialog: the food goes from the list, with Undo while the message shows. */
  function handleDelete(food: Food) {
    // An earlier deletion still waiting goes now
    void commitDelete()
    setError(null)
    setEditingId(null)
    pending.current = food
    setHiddenId(food.id)
    toastSeq.current += 1
    setToast({
      id: toastSeq.current,
      text: t('foods.removed', { name: displayName(food, locale) }),
      undo: async () => {
        pending.current = null
        setHiddenId(null)
      },
    })
  }

  function togglePanel(next: Exclude<Panel, null>) {
    setPanel((current) => (current === next ? null : next))
    if (wide) setEditingId(null)
  }

  // Once, right after a close: back on the row that was open or, if the
  // filter hides it, on the filter; back on "+ New food" after it closes
  useEffect(() => {
    const id = focusRow.current
    if (id !== null) {
      focusRow.current = null
      const row = rowRefs.current.get(id)
      if (row) row.focus()
      else filterRef.current?.focus()
    }
    if (focusNew.current) {
      focusNew.current = false
      newRef.current?.focus()
    }
  })

  const shown = foods?.filter((food) => food.id !== hiddenId && matchesFilter(displayName(food, locale), filter)) ?? null

  const editing = foods?.find((food) => food.id === editingId && food.id !== hiddenId) ?? null

  function editForm(food: Food) {
    return (
      <>
        <FoodForm
          key={food.id}
          initial={food}
          submitLabel={t('common.save')}
          onSubmit={(input) => handleUpdate(food, input)}
          onCancel={() => {
            dropDraft(`food-${food.id}`)
            closeFood(food.id)
          }}
          onDelete={() => handleDelete(food)}
          inDiary={Boolean(food.last_logged)}
          draft={drafts[`food-${food.id}`]}
          onDraft={(fields) => saveDraft(`food-${food.id}`, fields)}
        />
        {/* Named amounts, to log "2 slices" on Today */}
        <FoodPortions
          key={`portions-${food.id}`}
          token={token}
          food={food}
          onChanged={reload}
          draft={portionDrafts[food.id]}
          onDraft={(draft) => setPortionDrafts((current) => ({ ...current, [food.id]: draft }))}
        />
      </>
    )
  }

  const newFood = (
    <FoodForm
      submitLabel={t('foods.add')}
      onSubmit={handleCreate}
      onCancel={() => {
        dropDraft('new')
        closeNew()
      }}
      draft={drafts.new}
      onDraft={(fields) => saveDraft('new', fields)}
      focusName={wide}
    />
  )
  // The fastest way in: a food from the catalog, as the user's own copy
  const catalogPicker = (
    <CatalogFoodPicker token={token} onAdded={reload} embedded focus={!wide} initialText={catalogText} onText={setCatalogText} />
  )

  const savedMeals = (
    <div>
    <SavedMealsCard
      token={token}
      version={version}
      onToast={(message, restores = []) => {
        if (message === null) {
          // Only a saved meal's own Undo: a food's deletion keeps its own
          setToast((current) => (current?.tag === 'saved-meal' ? null : current))
          return
        }
        // A food deletion still waiting goes now: its Undo is replaced. An
        // Undo that would put that food back in a meal could not work then
        const waiting = pending.current?.id
        void commitDelete()
        toastSeq.current += 1
        setToast({
          id: toastSeq.current,
          tag: 'saved-meal',
          text: message.text,
          undo: waiting !== undefined && restores.includes(waiting) ? undefined : message.undo,
        })
      }}
    />
    <MenuLibrary token={token} onSaved={reload} />
    </div>
  )

  return (
    <div className={wide ? 'page foods-layout' : 'page'}>
      {!wide && (
        <nav className="sub-tabs" aria-label={t('nav.foods')}>
          <button type="button" aria-current={showSaved ? undefined : 'page'} onClick={() => setShowSaved(false)}>
            {t('foods.yours')}
          </button>
          <button type="button" aria-current={showSaved ? 'page' : undefined} onClick={() => setShowSaved(true)}>
            {t('menu.tab')}
          </button>
        </nav>
      )}
      <section className="foods-card" hidden={!wide && showSaved}>
        <div className="page-head">
          <h2>{t('nav.foods')}</h2>
          <button
            ref={newRef}
            type="button"
            aria-label={t('foods.new')}
            aria-expanded={panel === 'new'}
            onClick={() => togglePanel('new')}
          >
            <Icon name="plus" />
            {t('common.new')}
          </button>
        </div>
        {/* Nothing to filter yet (or the list did not come): the way in comes first */}
        {foods?.length !== 0 && !(foods === null && error) && (
          <label className="search-field">
            <span className="visually-hidden">{t('foods.filter')}</span>
            <Icon name="search" />
            <input
              ref={filterRef}
              type="search"
              value={filter}
              placeholder={t('foods.filter')}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
        )}
        <div className="foods-tools">
          {foods && foods.length > 0 && (
            <span className="muted small">{t('foods.countPer100g', { count: foods.length })}</span>
          )}
          {/* On a computer the catalog waits beside the list */}
          {!wide && (
            <button
              type="button"
              className="secondary"
              aria-expanded={panel === 'catalog'}
              onClick={() => togglePanel('catalog')}
            >
              {t('foods.fromCatalog')}
            </button>
          )}
        </div>

        {!wide && panel === 'new' && (
          <div className="panel">
            <h3><Glyph name="foods" />{t('foods.addTitle')}</h3>
            {newFood}
          </div>
        )}
        {!wide && panel === 'catalog' && catalogPicker}

        {error && <p className="error">{error}</p>}
        {foods === null && error && (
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
        {foods === null && !error && <p className="muted">{t('app.loading')}</p>}
        {foods?.length === 0 && panel === null && (
          <div className="dash-card nothing-yet">
            <Glyph name="foods" />
            <p>{t('foods.none')}</p>
          </div>
        )}
        {shown && shown.length === 0 && foods && foods.length > 0 && (
          <p className="muted">{t('foods.noMatch', { q: filter.trim() })}</p>
        )}
        {shown?.some((food) => food.estimated) && <EstimateNote />}
        {shown && shown.length > 0 && (
          <ul className="rows food-list">
            {shown.map((food) =>
              !wide && food.id === editingId ? (
                <li key={food.id} className="food-editing">
                  {editForm(food)}
                </li>
              ) : (
                <li key={food.id} className={food.id === editingId ? 'selected' : undefined}>
                  {/* The whole row opens the food for editing */}
                  <button
                    type="button"
                    className="food-open"
                    aria-current={food.id === editingId ? 'true' : undefined}
                    ref={(element) => {
                      if (element) rowRefs.current.set(food.id, element)
                      else rowRefs.current.delete(food.id)
                    }}
                    onClick={() => openFood(food.id)}
                  >
                    <FoodIcon group={food.food_group} />
                    <span className="grow">
                      <span className="visually-hidden">{t('common.edit')}: </span>
                      <strong>{displayName(food, locale)}</strong>
                      {food.estimated && <EstimateTag />}
                      <span className="muted small food-macros">
                        {t('foods.macros', {
                          protein: formatDecimal(food.protein_per_100g),
                          carbs: formatDecimal(food.carbs_per_100g),
                          fat: formatDecimal(food.fat_per_100g),
                        })}
                      </span>
                      <MacroBar
                        protein={food.protein_per_100g}
                        carbs={food.carbs_per_100g}
                        fat={food.fat_per_100g}
                      />
                    </span>
                    <span className="food-kcal">
                      <span className="kcal">{formatDecimal(food.calories_per_100g)}</span>
                      <span className="muted small"> kcal</span>
                      <span className="visually-hidden"> {t('foods.per100g')}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="icon star"
                    aria-label={t('foods.favourite', { name: displayName(food, locale) })}
                    aria-pressed={food.favourite === true}
                    onClick={() => void toggleFavourite(food)}
                  >
                    <Icon name="star" filled={food.favourite === true} />
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
      {/* The saved meals: under the list on a phone; on a computer under
          what is open, in the column that stays in view */}
      {wide ? (
        <div className="foods-side">
        <aside className="foods-detail" aria-labelledby="foods-detail-title">
          {editing ? (
            <>
              <p className="overline">{t('foods.editTitle')}</p>
              <h2 id="foods-detail-title" ref={detailRef} tabIndex={-1}>
                {displayName(editing, locale)}
              </h2>
              {editForm(editing)}
            </>
          ) : panel === 'new' ? (
            <>
              <h2 id="foods-detail-title"><Glyph name="foods" />{t('foods.addTitle')}</h2>
              {newFood}
            </>
          ) : (
            <>
              <h2 id="foods-detail-title" className="visually-hidden">
                {t('foods.fromCatalog')}
              </h2>
              {catalogPicker}
            </>
          )}
        </aside>
        {savedMeals}
        </div>
      ) : (
        <div hidden={!showSaved}>{savedMeals}</div>
      )}
      <Toast message={toast} onDone={toastDone} />
    </div>
  )
}
