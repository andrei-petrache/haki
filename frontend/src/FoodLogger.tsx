import { useEffect, useRef, useState } from 'react'
import {
  copyCatalogFood,
  createFood,
  describeError,
  fetchBarcode,
  fetchCatalogSources,
  fetchFeatures,
  searchFoods,
  searchProducts,
} from './api'
import type { EntryPortion, Food, FoodSearchResult, MealEntry, MealType, MealEntryInput, Portion, Product, SavedMeal } from './api'
import { catalogLanguage, sourceLabel } from './catalog'
import { foodPicks } from './foodPicks'
import { FoodIcon } from './FoodIcon'
import { formatDecimal, formatKcal } from './format'
import { EstimateMark, EstimateNote, EstimateTag } from './Estimate'
import { useI18n } from './i18n/context'
import Icon from './Icon'
import Scanner from './Scanner'
import { MAX_GRAMS, MEAL_LABELS, displayName, kcalFor, stepGrams } from './logging'
import {
  MAX_COUNT,
  entryPortion,
  gramsFor,
  lastAmount,
  offeredPortions,
  portionLabel,
  portionName,
  samePortion,
  startAmount,
  stepCount,
} from './portions'
import { typedAmount } from './typedAmount'
import type { TypedAmount } from './typedAmount'

/** Saved meals in the chip row; the others open under it. */
const MAX_SAVED_CHIPS = 3

/** Chips on Today's one row: favourites first, then recent foods. */
const MAX_CHIPS = 8

/** A food to log: the user's own, from the catalog, or a packaged product. */
type Candidate =
  | { origin: 'own'; food: Food | Extract<FoodSearchResult, { origin: 'own' }> }
  | { origin: 'catalog'; food: Extract<FoodSearchResult, { origin: 'catalog' }> }
  | { origin: 'product'; food: ProductFood }

/** A product as a row shows it, its brand in the name. */
type ProductFood = Product & { id: string; estimated?: false; food_group?: null; portions?: Portion[] }

function productFood(product: Product, locale: string): ProductFood {
  const name = (locale === 'ro' && product.name_ro) || product.name
  const { brand } = product
  const known = !brand || name.toLowerCase().includes(brand.toLowerCase())
  return { ...product, id: product.barcode, name: (known ? name : `${name} (${brand})`).slice(0, 100) }
}

function productInput({ barcode, name, ...food }: ProductFood) {
  return {
    name,
    calories_per_100g: food.calories_per_100g,
    protein_per_100g: food.protein_per_100g,
    carbs_per_100g: food.carbs_per_100g,
    fat_per_100g: food.fat_per_100g,
    barcode,
  }
}

function candidateKey(c: Candidate): string {
  return `${c.origin}-${c.food.id}`
}

/**
 * The stepper and Add for one food: in grams (by 10 g) or, for a food with
 * portions, in whole portions ("2 eggs") one tap away. It starts as last
 * time, else at 100 g. Add says how many kcal it logs.
 */
function LogRow({
  candidate,
  typed,
  busy,
  onAdd,
}: {
  candidate: Candidate
  /** The amount typed with the name in the search, if any */
  typed: TypedAmount | null
  busy: boolean
  onAdd: (grams: number, portion: EntryPortion | null) => void
}) {
  const { t, locale } = useI18n()
  const last = candidate.origin === 'own' ? candidate.food.last_logged : null
  const all = candidate.food.portions ?? []
  const [start] = useState(() => startAmount(all, last, typed))
  const portions = offeredPortions(all, start.portion)
  const [portion, setPortion] = useState<Portion | null>(start.portion)
  const [count, setCount] = useState(start.count)
  const [typedGrams, setGrams] = useState(start.grams)
  const name = candidate.origin === 'own' ? displayName(candidate.food, locale) : candidate.food.name
  const grams = portion ? gramsFor(portion, count) : typedGrams
  const valid =
    Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS && (!portion || (count > 0 && count <= MAX_COUNT))
  const amount = portion ? count : typedGrams

  function choose(next: Portion | null) {
    if (samePortion(next, portion)) return
    // To grams: what was counted; to a portion: one of it
    if (!next) setGrams(valid ? grams : 100)
    else setCount(1)
    setPortion(next)
  }

  return (
    <div className="log-row">
      {portions.length > 0 && (
        <div className="segmented portion-units" role="group" aria-label={t('log.unit', { name })}>
          <button type="button" aria-pressed={portion === null} onClick={() => choose(null)}>
            g
          </button>
          {portions.map((option, index) => (
            <button
              key={option.id ?? `catalog-${index}`}
              type="button"
              aria-pressed={samePortion(option, portion)}
              onClick={() => choose(option)}
            >
              {portionName(option, 1, locale)}
            </button>
          ))}
        </div>
      )}
      <div className="stepper">
        <button
          type="button"
          className="icon"
          aria-label={t('log.less', { name })}
          onClick={() => (portion ? setCount((c) => stepCount(c, -1)) : setGrams((g) => stepGrams(g, -1)))}
        >
          <Icon name="minus" />
        </button>
        <label>
          <span className="visually-hidden">
            {portion ? t('log.count', { name, portion: portionName(portion, 2, locale) }) : t('log.grams', { name })}
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={0.1}
            max={portion ? MAX_COUNT : MAX_GRAMS}
            step="any"
            value={Number.isFinite(amount) ? amount : ''}
            onChange={(event) => (portion ? setCount : setGrams)(Number(event.target.value))}
          />
        </label>
        <span className="muted unit">{portion ? portionName(portion, count, locale) : 'g'}</span>
        <button
          type="button"
          className="icon"
          aria-label={t('log.more', { name })}
          onClick={() => (portion ? setCount((c) => stepCount(c, 1)) : setGrams((g) => stepGrams(g, 1)))}
        >
          <Icon name="plus" />
        </button>
      </div>
      {portion && valid && <p className="muted small">{t('log.portionGrams', { grams: formatDecimal(grams) })}</p>}
      <button
        type="button"
        disabled={busy || !valid}
        onClick={() => onAdd(grams, portion ? entryPortion(portion, count) : null)}
      >
        {t('log.add', { kcal: formatKcal(kcalFor(candidate.food.calories_per_100g, valid ? grams : 0)) })}
      </button>
    </div>
  )
}

/**
 * Logging on Today: the meal new entries go to, one-tap chips for the
 * favourites and the recent foods (as much as last time), and one search
 * over the user's foods and the catalog (GET /foods/search). Every entry
 * made here is reported through onLogged, which offers Undo.
 */
export default function FoodLogger({
  token,
  day,
  meal,
  foods,
  recent,
  saved = [],
  loggingSaved = false,
  onLogSaved,
  onLogged,
  logEntry,
}: {
  token: string
  day: string
  meal: MealType
  foods: Food[]
  recent: Food[]
  // Saved meals, each logged whole in one tap into the chosen meal
  saved?: SavedMeal[]
  loggingSaved?: boolean
  onLogSaved?: (meal: SavedMeal) => void
  onLogged: (entry: MealEntry, name: string) => void
  // Logs now, or (with no answer) keeps it on this device: Today's outbox
  logEntry: (body: MealEntryInput, name: string) => Promise<{ entry: MealEntry } | { queued: unknown }>
}) {
  const { t, locale } = useI18n()
  const language = catalogLanguage(locale)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FoodSearchResult[] | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [open, setOpen] = useState<Candidate | null>(null)
  const [sources, setSources] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const section = useRef<HTMLElement>(null)
  // The field at the top, so what is found has the screen under it
  const toTop = () => window.setTimeout(() => section.current?.scrollIntoView({ block: 'start' }), 0)
  // Barcodes are looked up only where the server has that on
  const [canScan, setCanScan] = useState(false)
  useEffect(() => {
    fetchFeatures().then(
      (features) => setCanScan(features.barcode === true),
      () => {},
    )
  }, [])
  // Saved meals past the first few, shown under the row when asked for
  const [allSaved, setAllSaved] = useState(false)
  const { text: query, amount: typed } = typedAmount(q)
  const picks = foodPicks(foods, recent)
  const favouriteChips = picks.favourites.slice(0, MAX_CHIPS)
  // What is usually eaten at this meal comes first
  const atMeal = (food: Food) => (food.usual_meal === meal ? 0 : 1)
  const recentChips = picks.recent.toSorted((a, b) => atMeal(a) - atMeal(b)).slice(0, MAX_CHIPS - favouriteChips.length)
  const chips = [...favouriteChips, ...recentChips]

  // Search as the user types, a moment after they stop
  useEffect(() => {
    const query = typedAmount(q).text
    if (query === '') return
    let cancelled = false
    const timer = window.setTimeout(() => {
      Promise.all([searchFoods(token, query, language), searchProducts(token, query)])
        .then(([list, packaged]) => {
          if (cancelled) return
          setResults(list)
          setProducts(packaged)
        })
        .catch((err) => {
          if (!cancelled) setError(describeError(err))
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [token, q, language])

  // Source names for the credit line under catalog results (each result
  // says itself whether it is an estimate). Asked again a few times on
  // failure: until they come, the credit line shows nothing, not a raw key
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const load = (attempt: number) => {
      fetchCatalogSources(token)
        .then((list) => {
          if (!cancelled) setSources(Object.fromEntries(list.map((s) => [s.key, s.name])))
        })
        .catch(() => {
          if (!cancelled && attempt < 3) timer = window.setTimeout(() => load(attempt + 1), 3000 * (attempt + 1))
        })
    }
    load(0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [token])

  async function log(candidate: Candidate, grams: number, portion: EntryPortion | null = null) {
    setError(null)
    setBusy(true)
    try {
      const foodId =
        candidate.origin === 'own'
          ? candidate.food.id
          : candidate.origin === 'catalog'
            ? (await copyCatalogFood(token, candidate.food.id, language)).item.id
            : (await createFood(token, productInput(candidate.food))).id
      const name = candidate.origin === 'own' ? displayName(candidate.food, locale) : candidate.food.name
      const body: MealEntryInput = { food_id: foodId, eaten_on: day, meal_type: meal, grams }
      // Counted in a portion: the entry remembers it ("2 eggs"), grams still decide
      if (portion) body.portion = portion
      const result = await logEntry(body, name)
      setOpen(null)
      // Done with this search: the field empties, the results close
      if (query !== '') toTop()
      setQ('')
      setResults(null)
      // Queued offline: Today says so itself
      if ('entry' in result) onLogged(result.entry, name)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  /** A saved meal's chip: logs all of it at once, into the chosen meal. */
  function savedChip(meal: SavedMeal) {
    const kcal = formatKcal(meal.totals.calories)
    return (
      <button
        key={`saved-${meal.id}`}
        type="button"
        className="chip saved-chip"
        // The visible words first, for voice control
        aria-label={t('saved.chipLog', {
          name: meal.name,
          kcal,
          items: t('today.items', { count: meal.items.length }),
        })}
        disabled={busy || loggingSaved}
        onClick={() => onLogSaved?.(meal)}
      >
        <span className="chip-name">{meal.name}</span>
        <span className="chip-grams"> {kcal} kcal</span>
      </button>
    )
  }
  // A few in the row, in the API's order (by name); the rest one tap away
  const savedChips = saved.slice(0, MAX_SAVED_CHIPS)
  const moreSaved = saved.slice(MAX_SAVED_CHIPS)

  /** A chip: logs at once when there is a last time, else opens its stepper. */
  function chip(food: Food) {
    const name = displayName(food, locale)
    // As last time: "2 eggs" when counted so (at the portion's grams now), else the grams
    const last = food.last_logged ? lastAmount(food.portions ?? [], food.last_logged) : null
    const amount = last
      ? last.portion
        ? portionLabel(last.portion, last.portion.count, locale)
        : `${formatDecimal(last.grams)} g`
      : null
    return (
      <button
        key={food.id}
        type="button"
        className="chip"
        aria-label={[
          amount ? t('log.chipLog', { name, amount }) : name,
          ...(food.estimated ? [t('estimate.tag')] : []),
        ].join(', ')}
        disabled={busy}
        onClick={() =>
          last ? void log({ origin: 'own', food }, last.grams, last.portion) : setOpen({ origin: 'own', food })
        }
      >
        <span className="chip-name">{name}</span>
        {food.estimated && <EstimateMark />}
        {amount && <span className="chip-grams"> {amount}</span>}
      </button>
    )
  }

  const shown = query === '' ? null : results
  const own = shown?.filter((r): r is Extract<FoodSearchResult, { origin: 'own' }> => r.origin === 'own') ?? []
  const catalog =
    shown?.filter((r): r is Extract<FoodSearchResult, { origin: 'catalog' }> => r.origin === 'catalog') ?? []
  // Short source names, once the list of sources has loaded; the API's name for one the app does not know
  const credit = [
    ...new Set(catalog.flatMap((r) => (r.source_key in sources ? [sourceLabel({ key: r.source_key, name: sources[r.source_key] }, t)] : []))),
  ].join(', ')
  const first: Candidate | null = own[0]
    ? { origin: 'own', food: own[0] }
    : catalog[0]
      ? { origin: 'catalog', food: catalog[0] }
      : null
  const anyEstimate = shown?.some((r) => r.estimated === true) ?? false

  function resultRow(candidate: Candidate) {
    const key = candidateKey(candidate)
    const food = candidate.food
    const name = candidate.origin === 'own' ? displayName(food as Food, locale) : food.name
    const last = candidate.origin === 'own' ? candidate.food.last_logged : null
    const isOpen = open !== null && candidateKey(open) === key
    const estimated = food.estimated === true
    return (
      <li key={key} className={isOpen ? 'result open' : 'result'}>
        <button
          type="button"
          className="result-head"
          aria-expanded={isOpen}
          onClick={() => setOpen(isOpen ? null : candidate)}
        >
          <FoodIcon group={food.food_group} />
          <span className="result-text">
            <strong>{name}</strong>
            {estimated && <EstimateTag />}
            <span className="muted">
              {last
                ? t('log.lastTime', {
                    amount: last.portion
                      ? portionLabel(last.portion, last.portion.count, locale)
                      : `${formatDecimal(last.grams)}\u00a0g`,
                    kcal: formatKcal(kcalFor(food.calories_per_100g, last.grams)),
                  })
                : t('foods.row', {
                    kcal: formatDecimal(food.calories_per_100g),
                    protein: formatDecimal(food.protein_per_100g),
                    carbs: formatDecimal(food.carbs_per_100g),
                    fat: formatDecimal(food.fat_per_100g),
                  })}
            </span>
          </span>
        </button>
        {isOpen && (
          <LogRow candidate={candidate} typed={typed} busy={busy} onAdd={(grams, portion) => void log(candidate, grams, portion)} />
        )}
      </li>
    )
  }

  // A chip without a last time opens here, above the search
  // A scanned product opens there too
  const openPick = open && open.origin !== 'catalog' && !own.some((r) => r.id === open.food.id) ? open : null

  const offCredit = (
    <p className="muted small">
      {t('log.source', { source: '' })}
      <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
        Open Food Facts
      </a>{' '}
      (ODbL)
    </p>
  )

  return (
    <section ref={section} className="logger" aria-label={t('log.title', { meal: t(MEAL_LABELS[meal]) })}>
      <div className="search-line">
      <label className="search-field">
        <span className="visually-hidden">{t('log.search')}</span>
        <Icon name="search" />
        <input
          type="search"
          placeholder={t('log.to', { meal: t(MEAL_LABELS[meal]).toLowerCase() })}
          value={q}
          onChange={(event) => {
            if (query === '') toTop()
            setQ(event.target.value)
            setOpen(null)
            if (event.target.value.trim() === '') setResults(null)
          }}
          onKeyDown={(event) => {
            // The keyboard's search key opens the first one found
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || !first) return
            event.preventDefault()
            event.currentTarget.blur()
            setOpen(first)
          }}
        />
      </label>
      {canScan && (
        <button type="button" className="icon scan-open" aria-label={t('scan.open')} title={t('scan.open')} onClick={() => setScanning(true)}>
          <Icon name="scan" />
        </button>
      )}
      </div>
      {scanning && (
        <Scanner
          onClose={() => setScanning(false)}
          onCode={async (code) => {
            const found = await fetchBarcode(token, code)
            const mine = foods.find((food) => food.id === found.own_food?.id)
            const { calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, name } = found
            if (mine) setOpen({ origin: 'own', food: mine })
            else if (name && calories_per_100g !== null && protein_per_100g !== null && carbs_per_100g !== null && fat_per_100g !== null)
              setOpen({
                origin: 'product',
                food: productFood({ ...found, name, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g }, locale),
              })
            else throw new Error(t('scan.incomplete'))
            setQ('')
            setResults(null)
            setScanning(false)
            // Its amount is asked for lower down, past the chips
            window.setTimeout(() => document.querySelector('.logger .log-row')?.scrollIntoView({ block: 'center' }), 60)
          }}
        />
      )}

      {/* One row, scrolled sideways: saved meals, then favourites and recent
          foods (8 at most). Hidden while searching, so results start right
          under the field. */}
      {query === '' && (chips.length > 0 || saved.length > 0) && (
        <div className="chip-row">
          {saved.length > 0 && onLogSaved && (
            <div className="chip-group" role="group" aria-label={t('saved.title')}>
              {savedChips.map(savedChip)}
              {moreSaved.length > 0 && (
                <button
                  type="button"
                  className="chip saved-chip saved-more"
                  aria-expanded={allSaved}
                  aria-controls="saved-more"
                  onClick={() => setAllSaved((open) => !open)}
                >
                  {t('saved.more', { count: moreSaved.length })}
                </button>
              )}
            </div>
          )}
          {favouriteChips.length > 0 && (
            <div className="chip-group" role="group" aria-label={t('today.favouriteFoods')}>
              {favouriteChips.map(chip)}
            </div>
          )}
          {recentChips.length > 0 && (
            <div className="chip-group" role="group" aria-label={t('today.recentFoods')}>
              {recentChips.map(chip)}
            </div>
          )}
        </div>
      )}
      {query === '' && allSaved && moreSaved.length > 0 && (
        <div id="saved-more" className="saved-more-list" role="group" aria-label={t('saved.title')}>
          {moreSaved.map(savedChip)}
        </div>
      )}
      {query === '' && chips.some((food) => food.estimated) && (
        <p className="muted small chip-legend">
          ≈ {t('estimate.tag')}
        </p>
      )}
      {query === '' && openPick && <ul className="results">{resultRow(openPick)}</ul>}
      {query === '' && openPick?.origin === 'product' && offCredit}

      {error && <p className="error">{error}</p>}

      {query === '' && chips.length === 0 && <p className="muted small">{t('log.amountHint')}</p>}
      {query !== '' && shown === null && !error && <p className="muted">{t('catalog.searching')}</p>}
      {shown !== null && shown.length === 0 && products.length === 0 && <p className="muted">{t('log.none', { q: query })}</p>}
      {/* Above the lists, where it is seen without scrolling past 20 rows */}
      {anyEstimate && <EstimateNote />}
      {own.length > 0 && (
        <>
          <h3 className="results-title">{t('log.yours')}</h3>
          <ul className="results">{own.map((food) => resultRow({ origin: 'own', food }))}</ul>
        </>
      )}
      {catalog.length > 0 && (
        <>
          <h3 className="results-title">{t('log.catalog')}</h3>
          <ul className="results">{catalog.map((food) => resultRow({ origin: 'catalog', food }))}</ul>
          {credit && <p className="muted small">{t('log.source', { source: credit })}</p>}
        </>
      )}
      {shown !== null && products.length > 0 && (
        <>
          <h3 className="results-title">{t('log.products')}</h3>
          <ul className="results">
            {products.map((product) => resultRow({ origin: 'product', food: productFood(product, locale) }))}
          </ul>
          {offCredit}
        </>
      )}
    </section>
  )
}
