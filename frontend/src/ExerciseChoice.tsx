import { useEffect, useId, useRef, useState } from 'react'
import { CATALOG_PAGE_SIZE, describeError, fetchCatalogExercise, fetchExercisesFor, searchCatalogExercises } from './api'
import type { CatalogExercise, Exercise } from './api'
import { catalogLanguage, catalogName, searchText } from './catalog'
import { SEARCH_DELAY_MS, details, takeCatalogExercise } from './catalogExercise'
import { foldName, matchOwn, sortOutCatalog } from './exerciseSearch'
import Movement from './Movement'
import { similarTo } from './similar'
import { useI18n } from './i18n/context'
import { MAX_NAME_LENGTH, NEW_EXERCISE } from './workoutForm'

/** How many of the user's own exercises show at once */
const OWN_SHOWN = 8

/**
 * An exercise block's exercise, chosen by searching: the user's own first,
 * then the catalog, and last a new exercise by the name typed (only when
 * picked, never by leaving text in the box). Once chosen it shows as its
 * name, with Change to search again.
 */
export default function ExerciseChoice({
  token,
  own,
  exercise,
  newName,
  error,
  onChoose,
  onPickFromCatalog,
  showMovement = false,
}: {
  token: string
  /** The user's own exercises, as the editor knows them */
  own: Exercise[]
  /** The block's choice: an id, '' for none yet, or NEW_EXERCISE */
  exercise: string
  newName: string
  /** What is wrong with the choice, from the last Save; null for nothing */
  error: string | null
  /** One of theirs, or a new exercise by name (exercise NEW_EXERCISE) */
  onChoose: (exercise: string, newName: string) => void
  /** The user's copy of a catalog exercise, to add to their list and use */
  onPickFromCatalog: (exercise: Exercise) => void
  /** The drawn movement open from the start, where there is room for it */
  showMovement?: boolean
}) {
  const { t, locale } = useI18n()
  const chosen = own.find((item) => String(item.id) === exercise) ?? null
  const isNew = exercise === NEW_EXERCISE && newName.trim() !== ''
  const [changing, setChanging] = useState(false)
  const searching = changing || (!chosen && !isNew)
  const [text, setText] = useState('')
  const q = searchText(text)
  const language = catalogLanguage(locale)
  const [found, setFound] = useState<{ q: string; items: CatalogExercise[] } | null>(null)
  // A failed search, said only while the box still holds what failed
  const [searchError, setSearchError] = useState<{ q: string; text: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null)
  // Where focus goes once the view switches: the box, or Change
  const focusNext = useRef<'input' | 'change' | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  const errorId = useId()
  const yoursId = useId()
  const catalogId = useId()
  const insteadId = useId()
  // The parent's latest callback: a catalog copy comes back after renders,
  // when the block's index or sets may have changed
  const pickLatest = useRef(onPickFromCatalog)
  useEffect(() => {
    pickLatest.current = onPickFromCatalog
  })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // The block's choice changed from outside (a block above removed, a draft
  // restored): this block's search and message were about another one
  const [seen, setSeen] = useState(exercise)
  const [expected, setExpected] = useState<string | null>(null)
  if (exercise !== seen) {
    setSeen(exercise)
    setExpected(null)
    if (exercise !== expected) {
      setChanging(false)
      setText('')
      setNotice(null)
    }
  }

  // An id the list no longer has (deleted meanwhile): not a choice any more
  useEffect(() => {
    if (exercise !== '' && exercise !== NEW_EXERCISE && own.length > 0 && !chosen) onChoose('', '')
  }, [exercise, own, chosen, onChoose])

  // After every render: the switch that asked for it has happened
  useEffect(() => {
    if (focusNext.current === 'input') input.current?.focus()
    if (focusNext.current === 'change') change.current?.focus()
    focusNext.current = null
  })

  useEffect(() => {
    if (!searching || q === '') return
    let cancelled = false
    const timer = window.setTimeout(() => {
      searchCatalogExercises(token, q, language)
        .then((items) => {
          if (cancelled) return
          setFound({ q, items })
          setSearchError(null)
        })
        .catch((err) => {
          if (!cancelled) setSearchError({ q, text: describeError(err) })
        })
    }, SEARCH_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [token, q, language, searching])

  // Changing one from the catalog: what else trains the same muscle
  const [similar, setSimilar] = useState<{ of: number; items: CatalogExercise[] } | null>(null)
  const catalogOf = chosen?.catalog_exercise_id ?? null
  useEffect(() => {
    if (!changing || catalogOf === null) return
    let cancelled = false
    fetchCatalogExercise(token, catalogOf)
      .then(async (itself) => {
        const muscle = itself.primary_muscles[0]
        if (!muscle) return
        const items = similarTo(itself, await fetchExercisesFor(token, muscle))
        if (!cancelled) setSimilar({ of: catalogOf, items })
      })
      // Only a suggestion: the search is there
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [token, changing, catalogOf])
  const instead = changing && q === '' && similar !== null && similar.of === catalogOf ? similar.items : []

  function choose(next: string, name: string) {
    // One choice at a time: a catalog copy on its way wins, not a later tap
    if (picking) return
    setExpected(next)
    onChoose(next, name)
    setChanging(false)
    setText('')
    focusNext.current = 'change'
  }

  async function chooseCatalog(item: CatalogExercise) {
    if (picking) return
    setNotice(null)
    setPicking(true)
    try {
      const { exercise: mine, said } = await takeCatalogExercise(token, item, locale, own)
      // The block was removed meanwhile: nothing left to choose for
      if (!alive.current) return
      setExpected(String(mine.id))
      pickLatest.current(mine)
      setNotice({ error: false, text: t(said, { name: mine.name }) })
      setChanging(false)
      setText('')
      focusNext.current = 'change'
    } catch (err) {
      setNotice({ error: true, text: describeError(err) })
    } finally {
      setPicking(false)
    }
  }

  const name = chosen ? chosen.name : newName.trim()
  // A catalog exercise they already have shows once, as theirs: also when
  // their copy has another name than the one the search found
  const sorted =
    searching && q !== '' && found?.q === q ? sortOutCatalog(own, found.items, (item) => catalogName(item, locale)) : null
  const items = sorted ? sorted.others : null
  const byName = searching ? matchOwn(own, q) : []
  // Those the catalog found always show: else a copy under another name
  // could sit past the first few, hidden among "more of yours"
  const viaCatalog = sorted ? sorted.theirs.filter((item) => !byName.includes(item)) : []
  const mine = [...byName, ...viaCatalog]
  const shownMine = [...byName.slice(0, Math.max(0, OWN_SHOWN - viaCatalog.length)), ...viaCatalog].slice(0, OWN_SHOWN)
  const ownFolded = new Set(own.map((item) => foldName(item.name.trim())))
  const inCatalog = found?.q === q && found.items.some((item) => foldName(catalogName(item, locale)) === foldName(q))
  const canCreate = q !== '' && !ownFolded.has(foldName(q)) && !inCatalog
  const failed = searchError?.q === q ? searchError.text : null

  const catalogRow = (item: CatalogExercise) => (
    <li key={item.id}>
      <button
        type="button"
        className="choice"
        // Not disabled: focus stays on it while it is copied
        aria-disabled={picking || undefined}
        onClick={() => void chooseCatalog(item)}
      >
        <strong>{catalogName(item, locale)}</strong>
        <span className="muted">{details(item, t)}</span>
      </button>
    </li>
  )

  return (
    <div className="exercise-choice">
      {!searching ? (
        <>
          <div className="exercise-chosen">
            <span className="grow">
              <span className="field-label">{t('exercise.label')}</span>
              <strong>{name}</strong>
              {isNew && <span className="muted"> {t('exercise.newTag')}</span>}
            </span>
            <button
              ref={change}
              type="button"
              className="link"
              aria-describedby={error ? errorId : undefined}
              aria-label={t('exercise.changeName', { name })}
              onClick={() => {
                setNotice(null)
                setChanging(true)
                focusNext.current = 'input'
              }}
            >
              {t('exercise.change')}
            </button>
          </div>
          <Movement key={name} exercise={name} startOpen={showMovement} />
        </>
      ) : (
        <>
          <label>
            {t('exercise.label')}
            <input
              ref={input}
              type="search"
              value={text}
              placeholder={t('exercise.searchPlaceholder')}
              enterKeyHint="search"
              maxLength={MAX_NAME_LENGTH}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape' && changing && !picking) {
                  setChanging(false)
                  setText('')
                  focusNext.current = 'change'
                }
                if (event.key === 'Enter') {
                  // Never the form's Save from here; one match of theirs by
                  // name is picked (not by the catalog's answer, which comes
                  // later: Enter would pick or not depending on timing)
                  event.preventDefault()
                  if (q !== '' && byName.length === 1) choose(String(byName[0].id), '')
                }
              }}
            />
          </label>
          <div className="choices">
            {instead.length > 0 && (
              <>
                <h3 className="choices-head" id={insteadId}>
                  {t('exercise.instead')}
                </h3>
                <ul aria-labelledby={insteadId}>{instead.map(catalogRow)}</ul>
              </>
            )}
            {shownMine.length > 0 && (
              <>
                <h3 className="choices-head" id={yoursId}>
                  {t('log.yours')}
                </h3>
                <ul aria-labelledby={yoursId}>
                  {shownMine.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="choice"
                        aria-disabled={picking || undefined}
                        onClick={() => {
                          if (picking) return
                          setNotice(null)
                          choose(String(item.id), '')
                        }}
                      >
                        {item.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {mine.length > shownMine.length && (
              <p className="muted">{t('exercise.moreOwn', { count: mine.length - shownMine.length })}</p>
            )}
            {q !== '' && failed && <p className="error">{failed}</p>}
            {q !== '' && !items && !failed && <p className="muted">{t('catalog.searching')}</p>}
            {items && items.length > 0 && (
              <>
                <h3 className="choices-head" id={catalogId}>
                  {t('log.catalog')}
                </h3>
                <ul aria-labelledby={catalogId}>
                  {items.map(catalogRow)}
                </ul>
              </>
            )}
            {found?.q === q && found.items.length === CATALOG_PAGE_SIZE && (
              <p className="muted">{t('catalog.more', { count: CATALOG_PAGE_SIZE })}</p>
            )}
            {canCreate && (
              <button
                type="button"
                className="choice create"
                aria-disabled={picking || undefined}
                onClick={() => {
                  if (picking) return
                  setNotice(null)
                  choose(NEW_EXERCISE, q)
                }}
              >
                {t('exercise.createNamed', { name: q })}
              </button>
            )}
            {q === '' && own.length === 0 && <p className="muted">{t('exercise.typeToFind')}</p>}
          </div>
          {changing && (
            <button
              type="button"
              className="link"
              aria-disabled={picking || undefined}
              onClick={() => {
                if (picking) return
                setChanging(false)
                setText('')
                focusNext.current = 'change'
              }}
            >
              {t('exercise.keep', { name })}
            </button>
          )}
        </>
      )}
      {error && (
        <p className="error" id={errorId}>
          {error}
        </p>
      )}
      {/* Always in the page, so what it says is read out when it changes */}
      <p className={notice?.error ? 'error' : 'notice'} role="status">
        {notice?.text ?? ''}
      </p>
    </div>
  )
}
