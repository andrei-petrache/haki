import { useEffect, useRef, useState } from 'react'
import {
  ApiError,
  createExercise,
  createWorkout,
  describeError,
  fetchExercises,
  fetchProgram,
  updateWorkout,
} from './api'
import type { Exercise, PlannedExercise, ProgramDay, Workout, WorkoutSet } from './api'
import { formatDay, formatSet, localDateString } from './format'
import { liveRecordIndex, useExerciseHistory } from './history'
import DayChoice from './DayChoice'
import { withoutKeys } from './formErrors'
import { useI18n } from './i18n/context'
import { weightToSend } from './units'
import type { WeightUnit } from './units'
import ExerciseChoice from './ExerciseChoice'
import { RestStart } from './RestTimer'
import { restStore } from './restTimer'
import { stillAsStarted, withTick } from './sessionSummary'
import { markSummaryShown, summaryShown } from './summaryShown'
import type { SessionTimes, SessionTiming } from './sessionSummary'
import {
  filledSet,
  firstOpenRow,
  lastSetText,
  plannedForBlocks,
  rowNote,
  suggestedSet,
  untouchedPlan,
} from './workoutRows'
import WeightInput from './WeightInput'
import { clearDraft, draftFields, saveDraft } from './workoutDraft'
import type { WorkoutDraft } from './workoutDraft'
import {
  DATE_KEY,
  EXERCISES_KEY,
  MAX_EXERCISES,
  MAX_NOTE_LENGTH,
  MAX_REPS,
  MAX_SETS,
  NOTE_KEY,
  clearExerciseErrors,
  clearRemovedExercise,
  emptyExercise,
  emptySet,
  exerciseKey,
  exercisesToCreate,
  newWorkoutFields,
  setError,
  setKey,
  setsKey,
  toWorkoutInput,
  validateWorkout,
  workoutToFields,
} from './workoutForm'
import type { ExerciseFields, FormErrors, SetFields, WorkoutFields } from './workoutForm'

function sameSet(a: SetFields, b: SetFields): boolean {
  return a.reps === b.reps && a.weight === b.weight && (a.savedKg ?? null) === (b.savedKg ?? null)
}

function byName(a: Exercise, b: Exercise): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

function FieldError({ errors, field, alert = false }: { errors: FormErrors; field: string; alert?: boolean }) {
  if (!errors[field]) return null
  // alert: said at once, e.g. a tick refused on a row still missing a value
  return (
    <p className="error" role={alert ? 'alert' : undefined}>
      {errors[field]}
    </p>
  )
}

function ExerciseBlock({
  index,
  item,
  catalog,
  errors,
  onChange,
  onRemove,
  onRemoveSet,
  unit,
  last,
  record,
  token,
  onPickFromCatalog,
  lastSets,
  planned,
  done,
  onToggleDone,
}: {
  index: number
  item: ExerciseFields
  catalog: Exercise[]
  errors: FormErrors
  onChange: (item: ExerciseFields) => void
  onRemove: () => void
  onRemoveSet: (setIndex: number) => void
  unit: WeightUnit
  /** What the history says about last time, ready to show; null for nothing */
  last: string | null
  /** The set that would be a new record, as typed so far; null for none */
  record: number | null
  token: string
  /** The row now uses this exercise, picked from the catalog */
  onPickFromCatalog: (exercise: Exercise) => void
  /** Last time's sets of this exercise, for the "last time" column */
  lastSets: WorkoutSet[] | null
  /** What the program day plans for this block, if it was started from one */
  planned: PlannedExercise | null
  /** Which rows are ticked as done (this visit only) */
  done: boolean[]
  onToggleDone: (setIndex: number) => void
}) {
  const { t } = useI18n()
  const firstOpen = firstOpenRow(done, item.sets.length)

  // The set just ticked, whose row answers the press: not the ones already
  // done when a draft opens again
  const [struck, setStruck] = useState<number | null>(null)

  function setSet(setIndex: number, change: Partial<SetFields>) {
    // A record that moves while typing is not stamped in again
    setStruck(null)
    onChange({
      ...item,
      sets: item.sets.map((set, i) => (i === setIndex ? { ...set, ...change } : set)),
    })
  }

  return (
    <fieldset
      className={`exercise-block${item.sets.length > 0 && firstOpen === -1 ? ' complete' : ''}`}
      tabIndex={-1}
    >
      <legend className="muted">{t('workouts.exerciseN', { n: index + 1 })}</legend>
      <div className="exercise-head">
        <div className="grow">
          <ExerciseChoice
            token={token}
            own={catalog}
            exercise={item.exercise}
            newName={item.newName}
            error={errors[exerciseKey(index)] ?? null}
            onChoose={(exercise, newName) => onChange({ ...item, exercise, newName })}
            onPickFromCatalog={onPickFromCatalog}
          />
        </div>
        <button type="button" className="icon remove-block" aria-label={t('workouts.removeExercise')} title={t('workouts.removeExercise')} onClick={onRemove}>
          ×
        </button>
      </div>
      {last && <p className="muted last-time">{last}</p>}

      {item.sets.length > 0 && (
        <div className="set-table-head" aria-hidden="true">
          <span>{t('workouts.colSet')}</span>
          <span>{t('workouts.colLast')}</span>
          <span>{unit}</span>
          <span>{t('workouts.colReps')}</span>
          <span />
        </div>
      )}
      {item.sets.map((set, setIndex) => {
        const isDone = done[setIndex] ?? false
        const note = rowNote(setIndex, isDone, firstOpen, untouchedPlan(set, planned, unit))
        const lastText = lastSetText(lastSets, setIndex, unit)
        // Shown in the blank fields; the tick takes it (see toggleDone)
        const suggestion = isDone ? null : suggestedSet(item.sets, setIndex, lastSets, unit)
        return (
          // Rows have no state of their own (the inputs are controlled), so the
          // index is a safe key even when a row in the middle is removed
          // The first row carries the cells' labels on a phone, where the
          // column heads are hidden: a head for the rows below it
          <div key={setIndex} className={`set-row-wrap${setIndex === 0 ? ' labelled' : ''}`}>
            <div className={`set-row${isDone ? ' done' : ''}${isDone && struck === setIndex ? ' struck' : ''}${note === 'plan' ? ' plan' : ''}`}>
              <span className="set-n">{setIndex + 1}</span>
              <span className="set-last">
                <span className="cell-label">{t('workouts.colLast')}</span>
                {lastText ?? '—'}
                {note && <span className={`set-note ${note}`}>{t(note === 'next' ? 'workouts.next' : 'workouts.fromPlan')}</span>}
              </span>
              <WeightInput
                compact
                value={set.weight}
                placeholder={suggestion?.weight}
                unit={unit}
                of={t('workouts.setOf', { set: setIndex + 1, exercise: index + 1 })}
                onChange={(weight) => setSet(setIndex, { weight })}
              />
              <label className="set-reps">
                <span className="cell-label">{t('workouts.reps')}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_REPS}
                  step={1}
                  value={set.reps}
                  placeholder={suggestion?.reps}
                  onChange={(event) => setSet(setIndex, { reps: event.target.value })}
                />
              </label>
              <button
                type="button"
                className="tick"
                aria-pressed={isDone}
                aria-label={t('workouts.done', { set: setIndex + 1, exercise: index + 1 })}
                onClick={() => {
                  setStruck(setIndex)
                  onToggleDone(setIndex)
                }}
              >
                ✓
              </button>
              <button
                type="button"
                className="icon set-remove"
                aria-label={t('workouts.removeSet', { set: setIndex + 1, exercise: index + 1 })}
                onClick={() => {
                  setStruck(null)
                  onRemoveSet(setIndex)
                }}
              >
                ×
              </button>
            </div>
            <FieldError errors={errors} field={setKey(index, setIndex)} alert />
            {record === setIndex && (
              <p className={isDone && struck === setIndex ? 'record-line struck' : 'record-line'}>
                <span className="record">{t('history.record')}</span>
              </p>
            )}
          </div>
        )
      })}
      <FieldError errors={errors} field={setsKey(index)} />
      <button
        type="button"
        className="link"
        disabled={item.sets.length >= MAX_SETS}
        onClick={() => onChange({ ...item, sets: [...item.sets, emptySet()] })}
      >
        {t('workouts.addSet')}
      </button>
    </fieldset>
  )
}

/**
 * New workout (initial is null) or edit of a saved one.
 *
 * Save validates first and sends nothing if anything is wrong. Only then does
 * it create the new exercises, one at a time, and finally the workout.
 */
export default function WorkoutEditor({
  token,
  initial,
  onSaved,
  onCancel,
  weightUnit,
  owner,
  draft = null,
}: {
  token: string
  initial: Workout | null
  /**
   * Saved: the workout as the server has it, and the timing for its
   * summary, or null when this save gets none (a later edit)
   */
  onSaved: (saved: Workout, summary: SessionTiming | null) => void
  onCancel: () => void
  weightUnit: WeightUnit
  /** The account whose draft this editor keeps on the device */
  owner: number
  /** The same workout as typed before, to carry on from (see workoutDraft) */
  draft?: WorkoutDraft | null
}) {
  const { t } = useI18n()
  const [catalog, setCatalog] = useState<Exercise[] | null>(null)
  // A key per block that stays with it when a block above is removed, so
  // what a block holds itself (its search, its message) does not move to
  // the one taking its place
  const [blockKeys, setBlockKeys] = useState<number[]>([])
  const [fields, setFields] = useState<WorkoutFields | null>(() =>
    draft ? draftFields(draft, weightUnit) : initial ? workoutToFields(initial, weightUnit) : null,
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  // Sets ticked as done, by block: kept with the draft, not saved
  const [done, setDone] = useState<boolean[][]>(() => draft?.done ?? [])
  // When the first and the last set were ticked, for the time the summary
  // shows: kept with the draft, not saved
  const [ticks, setTicks] = useState<SessionTimes | null>(() => draft?.ticks ?? null)
  // The form as it opened (null until loaded): a draft is kept only once
  // something changed; one carried on from is kept from the start
  const opened = useRef<string | null>(draft ? '' : null)
  // Whether this editor carries on from a draft, as it was opened
  const [restored] = useState(draft !== null)
  // The program day this workout was started from, for its plan
  const [planDay, setPlanDay] = useState<ProgramDay | null>(null)
  const [busy, setBusy] = useState(false)
  // Set synchronously, unlike busy: a double click must not save twice
  const saving = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  // Rows a tick filled from a suggestion, by setKey: as they were, as filled
  const tickFilled = useRef(new Map<string, { before: SetFields; after: SetFields }>())

  // The head is not fixed while typing on a phone: bring its error in view,
  // once, not on every letter typed after it
  useEffect(() => {
    const head = form.current?.querySelector('.session-head')
    // A fixed head already shows it; scrolling would only lose the place
    if (!saveError || !head || getComputedStyle(head).position !== 'static') return
    head.querySelector('.error')?.scrollIntoView({ block: 'nearest' })
  }, [saveError])

  useEffect(() => {
    let cancelled = false
    fetchExercises(token)
      .then((list) => {
        if (cancelled) return
        setCatalog(list)
        // A new workout needs the catalog to know its first block's default
        setFields((current) => current ?? newWorkoutFields(localDateString()))
      })
      .catch((err) => {
        if (!cancelled) setSaveError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token])

  // Alongside the form, never in its way: a failure only hides "last time".
  // The workout being edited is not its own "last time": only earlier ones count.
  const histories = useExerciseHistory(
    token,
    fields ? fields.exercises.map((item) => Number(item.exercise)) : [],
    initial ? initial.id : null,
  )

  const workoutId = initial?.id ?? null
  // Every change is kept on this device until Save or Discard: a tab
  // switch, a reload or the phone dropping the page loses nothing. Not while
  // saving; after a failed save (busy again false) it catches up.
  useEffect(() => {
    if (!fields || busy) return
    if (opened.current === null) {
      opened.current = JSON.stringify(fields)
      return
    }
    const untouched = JSON.stringify(fields) === opened.current && !done.some((row) => row.some(Boolean))
    if (untouched) clearDraft(localStorage, owner, workoutId)
    else
      saveDraft(localStorage, owner, {
        version: 1,
        initial,
        fields,
        done,
        unit: weightUnit,
        savedAt: new Date().toISOString(),
        ticks,
      })
  }, [fields, done, ticks, initial, workoutId, owner, weightUnit, busy])

  /** Discard: this workout's draft goes, and the editor closes. */
  function discard() {
    clearDraft(localStorage, owner, workoutId)
    onCancel()
  }

  // Started from a program: its day, to show the plan beside what was done
  useEffect(() => {
    const programId = initial?.program_id
    const dayId = initial?.program_day_id
    if (!programId || !dayId) return
    let cancelled = false
    fetchProgram(token, programId)
      .then((program) => {
        if (!cancelled) setPlanDay(program.days.find((day) => day.id === dayId) ?? null)
      })
      // No plan shown, the workout itself still works
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [token, initial])

  function toggleDone(block: number, setIndex: number) {
    const now = !(done[block]?.[setIndex] ?? false)
    const key = setKey(block, setIndex)
    const item = fields?.exercises[block]
    const row = item?.sets[setIndex]
    // Done as suggested: blank fields take last time's values (or the row
    // above's); a row still missing something says so and stays open
    if (now && item && row) {
      const filled = filledSet(row, suggestedSet(item.sets, setIndex, lastSetsOf(item), weightUnit))
      const problem = setError(filled, weightUnit)
      if (problem) {
        setErrors((old) => ({ ...old, [key]: problem }))
        return
      }
      if (!sameSet(filled, row)) {
        tickFilled.current.set(key, { before: row, after: filled })
        setExercise(block, { ...item, sets: item.sets.map((set, i) => (i === setIndex ? filled : set)) })
      }
    }
    // Unticked as the tick left it: the values it filled in go again, so a
    // wrong tick saves nothing the user did not type
    if (!now) {
      const fill = tickFilled.current.get(key)
      tickFilled.current.delete(key)
      if (item && row && fill && sameSet(row, fill.after)) {
        setExercise(block, { ...item, sets: item.sets.map((set, i) => (i === setIndex ? fill.before : set)) })
      }
    }
    // A set done: the rest between sets starts, as long as last time
    if (now) restStore.startLast()
    if (now) setTicks((old) => withTick(old, new Date()))
    // The last tick taken back: the time starts again from the next one
    else if (done.every((sets, b) => (sets ?? []).every((ticked, i) => !ticked || (b === block && i === setIndex))))
      setTicks(null)
    setDone((old) => {
      const next = old.map((row) => [...row])
      while (next.length <= block) next.push([])
      // No holes before it (set 3 ticked first): JSON would keep them as null
      while (next[block].length < setIndex) next[block].push(false)
      next[block][setIndex] = now
      return next
    })
  }

  function lastSetsOf(item: ExerciseFields): WorkoutSet[] | null {
    return histories.get(Number(item.exercise))?.last?.sets ?? null
  }

  function lastText(item: ExerciseFields): string | null {
    const last = histories.get(Number(item.exercise))?.last
    if (!last) return null
    return t('history.lastTime', {
      day: formatDay(last.performed_on),
      sets: last.sets.map((set) => formatSet(set.reps, set.weight_kg, weightUnit)).join(', '),
    })
  }

  /** A catalog pick: the user's copy joins the choices, and the row uses it. */
  function pickFromCatalog(index: number, exercise: Exercise) {
    setCatalog((current) =>
      current && current.some((known) => known.id === exercise.id)
        ? current
        : [...(current ?? []), exercise].sort(byName),
    )
    if (fields) setExercise(index, { ...fields.exercises[index], exercise: String(exercise.id), newName: '' })
  }

  /**
   * Which set of a row, as typed, would beat the history's best: live, while
   * typing. A set still as the program planned it counts only once ticked
   * done: the plan alone is not a record.
   */
  function recordIndex(item: ExerciseFields, planned: PlannedExercise | null, doneRows: boolean[]): number | null {
    const history = histories.get(Number(item.exercise))
    if (!history) return null
    const typed = item.sets.map((set, setIndex) =>
      setError(set, weightUnit) === null &&
      ((doneRows[setIndex] ?? false) || !untouchedPlan(set, planned, weightUnit))
        ? { reps: Number(set.reps), weight_kg: weightToSend(set.weight, weightUnit, set.savedKg) }
        : null,
    )
    return liveRecordIndex(typed, history.best)
  }

  function setExercise(index: number, item: ExerciseFields) {
    // The error of what changed goes away; the rest wait for the next Save
    if (fields) setErrors((old) => clearExerciseErrors(old, index, fields.exercises[index], item))
    setFields(
      (current) =>
        current && {
          ...current,
          exercises: current.exercises.map((old, i) => (i === index ? item : old)),
        },
    )
  }

  /** What is left has no tick: the time starts again from the next one. */
  function keepTicks(left: boolean[][]) {
    if (!left.some((row) => (row ?? []).some(Boolean))) setTicks(null)
  }

  function removeSet(index: number, setIndex: number) {
    const item = fields?.exercises[index]
    if (!item) return
    // Rows move up, and each keeps its own tick
    tickFilled.current.clear()
    const left = done.map((row, i) => (i === index ? row.filter((_, n) => n !== setIndex) : row))
    setDone(left)
    keepTicks(left)
    setExercise(index, { ...item, sets: item.sets.filter((_, n) => n !== setIndex) })
  }

  function removeExercise(index: number) {
    // Rows move up: what a tick filled is no longer known by place
    tickFilled.current.clear()
    setBlockKeys((old) => old.filter((_, i) => i !== index))
    setErrors((old) => clearRemovedExercise(old, index))
    const left = done.filter((_, i) => i !== index)
    setDone(left)
    keepTicks(left)
    setFields(
      (current) =>
        current && {
          ...current,
          exercises: current.exercises.filter((_, i) => i !== index),
        },
    )
  }

  /** To an exercise further up or down, its title under the fixed head. */
  function goTo(index: number) {
    const block = form.current?.querySelectorAll<HTMLElement>('.exercise-block')[index]
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    block?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    // So a keyboard or a screen reader goes on from there too
    block?.focus({ preventScroll: true })
  }

  async function handleSave(current: WorkoutFields, loaded: Exercise[]) {
    if (saving.current) return
    let known = loaded
    const found = validateWorkout(current, undefined, weightUnit)
    setErrors(found)
    setSaveError(null)
    if (Object.keys(found).length > 0) {
      // Save is in reach from anywhere: show what stopped it
      window.setTimeout(() => form.current?.querySelector('.error')?.scrollIntoView({ block: 'center' }), 0)
      return
    }

    saving.current = true
    setBusy(true)
    try {
      for (const name of exercisesToCreate(current, known)) {
        try {
          const created = await createExercise(token, name)
          // Into the catalog right away: if a later step fails, a retry
          // reuses it instead of creating it again (a 409)
          known = [...known, created].sort(byName)
          setCatalog(known)
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) throw err
          // Created meanwhile elsewhere (e.g. another tab): once reloaded,
          // the next Save matches the name to it
          setCatalog(await fetchExercises(token))
          setSaveError(t('exercise.exists', { name }))
          return
        }
      }
      const input = toWorkoutInput(current, known, weightUnit)
      const saved = initial
        ? await updateWorkout(token, initial.id, input)
        : await createWorkout(token, input)
      clearDraft(localStorage, owner, workoutId)
      // A summary for the save that first logs the session: a new workout,
      // or one Start made from a program day that still holds just its plan
      // on the server and whose summary this device has not shown (a session
      // done exactly to plan looks the same). Later edits go straight to
      // the workout.
      const firstLog =
        !initial || (stillAsStarted(initial, planDay) && !summaryShown(localStorage, owner, initial.id))
      if (initial && firstLog) markSummaryShown(localStorage, owner, initial.id)
      const ticked = done.flat().filter(Boolean).length
      onSaved(saved, firstLog ? { ticks, ticked } : null)
    } catch (err) {
      setSaveError(describeError(err))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const title = initial ? t('workouts.edit') : t('workouts.new')

  if (!fields || !catalog) {
    return (
      <section className="card">
        <h2>{title}</h2>
        {saveError ? (
          <p className="error">{saveError}</p>
        ) : (
          <p className="muted">{t('app.loading')}</p>
        )}
        {/* Leaving while it cannot load (offline) keeps the draft for later */}
        <button type="button" className="link" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </section>
    )
  }

  // Blocks added (or the form loaded) get new keys; removed ones lose theirs
  if (blockKeys.length !== fields.exercises.length) {
    const kept = blockKeys.slice(0, fields.exercises.length)
    let next = kept.length > 0 ? Math.max(...kept) + 1 : 0
    while (kept.length < fields.exercises.length) kept.push(next++)
    setBlockKeys(kept)
  }

  const doneOf = (index: number) => (done[index] ?? []).slice(0, fields.exercises[index].sets.length).filter(Boolean).length
  const doneSets = fields.exercises.reduce((sum, _, index) => sum + doneOf(index), 0)
  const allSets = fields.exercises.reduce((sum, item) => sum + item.sets.length, 0)

  return (
    <form
      ref={form}
      className="card session"
      // Our own validation shows each error next to its row
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void handleSave(fields, catalog)
      }}
    >
      <div className="session-head">
        <div className="editor-head">
          <div>
            <h2>{planDay ? planDay.name || t('programs.dayTitle', { position: planDay.position, name: '' }) : title}</h2>
            <div className="session-when">
              {/* The day as words, under the title: a tap opens the date picker */}
              <DayChoice
                day={fields.performedOn}
                fieldLabel={t('workouts.date')}
                onChange={(day) => {
                  setErrors((old) => withoutKeys(old, DATE_KEY))
                  setFields({ ...fields, performedOn: day })
                }}
              />
              {doneSets > 0 && <p className="session-count">{t('session.count', { done: doneSets, count: allSets })}</p>}
            </div>
          </div>
          <button type="submit" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </button>
        </div>
        {saveError && (
          <p className="error" role="alert">
            {saveError}
          </p>
        )}
        {fields.exercises.length > 1 && (
          <div className="session-steps" role="group" aria-label={t('session.steps')}>
            {fields.exercises.map((item, index) => (
              <button
                key={blockKeys[index] ?? `new-${index}`}
                type="button"
                className={`chip session-step${item.sets.length > 0 && doneOf(index) === item.sets.length ? ' complete' : ''}`}
                aria-label={t('session.goTo', { n: index + 1, done: doneOf(index), count: item.sets.length })}
                onClick={() => goTo(index)}
              >
                {index + 1}
                <progress max={Math.max(item.sets.length, 1)} value={doneOf(index)} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
      <FieldError errors={errors} field={DATE_KEY} />
      {restored && <p className="muted draft-note">{t('workouts.draftKept')}</p>}
      {(() => {
        const plans = plannedForBlocks(fields.exercises, planDay)
        return fields.exercises.map((item, index) => (
        <ExerciseBlock
          key={blockKeys[index] ?? `new-${index}`}
          lastSets={lastSetsOf(item)}
          planned={plans[index]}
          done={done[index] ?? []}
          onToggleDone={(setIndex) => toggleDone(index, setIndex)}
          index={index}
          item={item}
          catalog={catalog}
          errors={errors}
          onChange={(changed) => setExercise(index, changed)}
          onRemove={() => removeExercise(index)}
          onRemoveSet={(setIndex) => removeSet(index, setIndex)}
          unit={weightUnit}
          last={lastText(item)}
          record={recordIndex(item, plans[index], done[index] ?? [])}
          token={token}
          onPickFromCatalog={(exercise) => pickFromCatalog(index, exercise)}
        />
        ))
      })()}
      <FieldError errors={errors} field={EXERCISES_KEY} />
      <button
        type="button"
        className="secondary add-exercise"
        disabled={fields.exercises.length >= MAX_EXERCISES}
        onClick={() => {
          setErrors((old) => withoutKeys(old, EXERCISES_KEY))
          setFields({ ...fields, exercises: [...fields.exercises, emptyExercise()] })
        }}
      >
        {t('workouts.addExercise')}
      </button>

      <RestStart />
      <label className="session-note">
        {t('workouts.note')}
        <textarea
          rows={2}
          maxLength={MAX_NOTE_LENGTH}
          value={fields.note}
          onChange={(event) => {
            setErrors((old) => withoutKeys(old, NOTE_KEY))
            setFields({ ...fields, note: event.target.value })
          }}
        />
      </label>
      <FieldError errors={errors} field={NOTE_KEY} />

      <div className="actions">
        <button type="button" className="link" onClick={discard}>
          {t('workouts.discard')}
        </button>
      </div>
    </form>
  )
}
