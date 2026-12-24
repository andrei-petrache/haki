import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ApiError,
  createExercise,
  createWorkout,
  deleteWorkout,
  fetchWorkout,
  describeError,
  fetchExercises,
  fetchProgram,
  saveExerciseRest,
  updateWorkout,
} from './api'
import type { Exercise, PlannedExercise, ProgramDay, Workout, WorkoutSet } from './api'
import { isBarbell } from './plates'
import { PlatesLine } from './PlatesLine'
import { formatWeightIn, localDateString } from './format'
import { liveRecordIndex, useExerciseHistory } from './history'
import DayChoice from './DayChoice'
import { withoutKeys } from './formErrors'
import Icon from './Icon'
import { useI18n } from './i18n/context'
import { weightFieldText, weightToSend } from './units'
import type { WeightUnit } from './units'
import ExerciseChoice from './ExerciseChoice'
import { RestBar, RestStart } from './RestTimer'
import { clearStarted, isJustStarted } from './justStarted'
import { isNetworkError, newKey } from './outbox'
import { OWN_RESTS, WARMUP_REST, formatClock, restStore } from './restTimer'
import { leadingWarmups, warmupSet, workingIndex, workingSets } from './warmup'
import { nextWeight } from './progression'
import { useWakeLock } from './useWakeLock'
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
  filledIn,
  untouchedPlan,
} from './workoutRows'
import { WIDE, useMediaQuery } from './useMediaQuery'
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
  withoutSkipped,
  workoutToFields,
} from './workoutForm'
import type { ExerciseFields, FormErrors, SetFields, WorkoutFields } from './workoutForm'

const WAIT_MS = 15_000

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
  record,
  token,
  onPickFromCatalog,
  lastSets,
  planned,
  done,
  onToggleDone,
  onAddWarmup,
  onRest,
  showMovement,
}: {
  index: number
  item: ExerciseFields
  catalog: Exercise[]
  errors: FormErrors
  onChange: (item: ExerciseFields) => void
  onRemove: () => void
  onRemoveSet: (setIndex: number) => void
  unit: WeightUnit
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
  onAddWarmup: () => void
  /** The exercise's own rest, in seconds; null for the usual one */
  onRest: (seconds: number | null) => void
  showMovement: boolean
}) {
  const { t } = useI18n()
  const firstOpen = firstOpenRow(done, item.sets.length)
  const known = catalog.find((exercise) => String(exercise.id) === item.exercise)
  const onBar = isBarbell(known)
  const rest = known?.rest_seconds ?? null
  // The sets that count have begun: too late to warm up
  const begun = item.sets.some((set, i) => !set.warmup && done[i])
  // Offered until a set is ticked, and only over the weights now in the rows
  const heavier = begun ? null : nextWeight(planned, lastSets, unit)
  const goHeavier = heavier && workingSets(item.sets).every((set) => Number(set.weight.replace(',', '.')) < Number(weightFieldText(heavier.to, unit)))

  // The set just ticked, whose row answers the press: not the ones already
  // done when a draft opens again
  const [struck, setStruck] = useState<number | null>(null)

  function setSet(setIndex: number, change: Partial<SetFields>) {
    // A record that moves while typing is not stamped in again
    setStruck(null)
    // A plan with no weight: the one typed holds for the sets still to do
    const was = item.sets[setIndex].weight
    const follows = (set: SetFields, i: number) =>
      planned?.weight_kg === 0 && !item.sets[setIndex].warmup && !set.warmup && i > setIndex && !done[i] && set.weight === was
    onChange({
      ...item,
      sets: item.sets.map((set, i) => {
        if (i === setIndex) return { ...set, ...change }
        return change.weight !== undefined && follows(set, i) ? { ...set, weight: change.weight } : set
      }),
    })
  }

  return (
    <fieldset
      className={`exercise-block${item.sets.length > 0 && firstOpen === -1 ? ' complete' : ''}`}
      tabIndex={-1}
    >
      <legend className="visually-hidden">{t('workouts.exerciseN', { n: index + 1 })}</legend>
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
            showMovement={showMovement}
          />
        </div>
        <button type="button" className="icon remove-block" aria-label={t('workouts.removeExercise')} title={t('workouts.removeExercise')} onClick={onRemove}>
          <Icon name="close" />
        </button>
      </div>

      {heavier && goHeavier && (
        <button
          type="button"
          className="go-heavier"
          onClick={() => {
            const weight = weightFieldText(heavier.to, unit)
            onChange({ ...item, sets: item.sets.map((set) => (set.warmup ? set : { ...set, weight, savedKg: heavier.to })) })
          }}
        >
          <span>{t('progression.why', { weight: formatWeightIn(heavier.from, unit) })}</span>
          <strong>{t('progression.try', { weight: formatWeightIn(heavier.to, unit) })}</strong>
        </button>
      )}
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
        const note = rowNote(setIndex, isDone, firstOpen, !set.warmup && untouchedPlan(set, planned, unit))
        const place = workingIndex(item.sets, setIndex)
        const lastText = set.warmup ? t('warmup.label') : lastSetText(lastSets, place, unit)
        // Shown in the blank fields; the tick takes it (see toggleDone)
        const suggestion = isDone ? null : suggestedSet(item.sets, setIndex, lastSets, unit)
        return (
          // Rows have no state of their own (the inputs are controlled), so the
          // index is a safe key even when a row in the middle is removed
          // The one to do now is blown up in a live session (see train.css)
          <div key={setIndex} className={`set-row-wrap${setIndex === firstOpen ? ' now' : ''}`}>
            <div className={`set-row${isDone ? ' done' : ''}${isDone && struck === setIndex ? ' struck' : ''}${note === 'plan' ? ' plan' : ''}${set.warmup ? ' warmup' : ''}`}>
              <button
                type="button"
                className="set-n"
                aria-pressed={set.warmup ?? false}
                aria-label={t('warmup.mark', { set: setIndex + 1, exercise: index + 1 })}
                title={t('warmup.label')}
                onClick={() => setSet(setIndex, { warmup: !set.warmup })}
              >
                {set.warmup ? t('warmup.short') : place + 1}
              </button>
              <span className="set-last">
                <span className="cell-label">{t('workouts.colLast')}</span>
                {lastText ?? '—'}
                {note && <span className={`set-note ${note}`}>{t(note === 'next' ? 'workouts.next' : 'workouts.fromPlan')}</span>}
              </span>
              <WeightInput
                compact
                value={set.weight}
                placeholder={suggestion?.weight ?? '0'}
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
                  placeholder={suggestion?.reps ?? '0'}
                  onChange={(event) => setSet(setIndex, { reps: event.target.value })}
                />
              </label>
              {([-1, 1] as const).map((by) => {
                const reps = Number(set.reps.trim() === '' ? suggestion?.reps : set.reps) || 0
                const of = t('workouts.setOf', { set: setIndex + 1, exercise: index + 1 })
                return (
                  <button
                    key={by}
                    type="button"
                    className={by < 0 ? 'icon reps-less' : 'icon reps-more'}
                    aria-label={t(by < 0 ? 'reps.less' : 'reps.more', { of })}
                    disabled={by < 0 ? reps <= 1 : reps >= MAX_REPS}
                    onClick={() => setSet(setIndex, { reps: String(reps + by) })}
                  >
                    <Icon name={by < 0 ? 'minus' : 'plus'} />
                  </button>
                )
              })}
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
                <Icon name="check" />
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
                <Icon name="close" />
              </button>
            </div>
            {setIndex === firstOpen && onBar && (
              <PlatesLine weight={set.weight.trim() === '' ? suggestion?.weight : set.weight} unit={unit} />
            )}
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
      <div className="actions set-actions">
        <button
          type="button"
          className="link"
          disabled={item.sets.length >= MAX_SETS}
          onClick={() => onChange({ ...item, sets: [...item.sets, emptySet()] })}
        >
          {t('workouts.addSet')}
        </button>
        {!begun && (
          <button type="button" className="link" disabled={item.sets.length >= MAX_SETS} onClick={onAddWarmup}>
            {t('warmup.add')}
          </button>
        )}
        {item.sets.length > 1 && (
          <button type="button" className="link" onClick={() => onRemoveSet(item.sets.length - 1)}>
            {t('session.removeLast')}
          </button>
        )}
      </div>
      {known && (
        <label className="own-rest">
          <span>{t('rest.own')}</span>
          <select value={rest ?? ''} onChange={(event) => onRest(event.target.value === '' ? null : Number(event.target.value))}>
            <option value="">{t('rest.usual')}</option>
            {[...new Set([...OWN_RESTS, ...(rest ? [rest] : [])])].sort((a, b) => a - b).map((seconds) => (
              <option key={seconds} value={seconds}>
                {formatClock(seconds)}
              </option>
            ))}
          </select>
        </label>
      )}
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
  onDropped,
  weightUnit,
  owner,
  draft = null,
  running = false,
}: {
  token: string
  initial: Workout | null
  /**
   * Saved: the workout as the server has it, and the timing for its
   * summary, or null when this save gets none (a later edit)
   */
  onSaved: (saved: Workout, summary: SessionTiming | null) => void
  onCancel: () => void
  /** Given up right after its start: the workout is gone */
  onDropped?: () => void
  weightUnit: WeightUnit
  /** The account whose draft this editor keeps on the device */
  owner: number
  /** The same workout as typed before, to carry on from (see workoutDraft) */
  draft?: WorkoutDraft | null
  /** Just started: kept as a draft at once, so that Today shows it running */
  running?: boolean
}) {
  const { t } = useI18n()
  const wide = useMediaQuery(WIDE)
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
  const opened = useRef<string | null>(draft || running ? '' : null)
  // Whether this editor carries on from a draft, as it was opened
  const [restored] = useState(draft !== null)
  // The program day this workout was started from, for its plan
  const [planDay, setPlanDay] = useState<ProgramDay | null>(null)
  // The exercise on screen in a live session; null follows the work: the
  // first one with a set still open
  const [chosenAt, setChosenAt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  // Set synchronously, unlike busy: a double click must not save twice
  const saving = useRef(false)
  // Saved without a connection: it goes by itself once there is one
  const [waiting, setWaiting] = useState(false)
  // Of the new workout as last sent: an answer lost on the way makes no second one
  const sent = useRef<{ body: string; key: string } | null>(null)
  const form = useRef<HTMLFormElement>(null)
  // Rows a tick filled from a suggestion, by setKey: as they were, as filled
  const tickFilled = useRef(new Map<string, { before: SetFields; after: SetFields }>())

  useWakeLock(!initial || running || draft !== null)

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

  /**
   * Discard: this workout's draft goes, and the editor closes. One only just
   * started from a program goes too, unless it was saved elsewhere meanwhile.
   */
  async function discard() {
    clearDraft(localStorage, owner, workoutId)
    if (!initial || !isJustStarted(initial.id)) return onCancel()
    if (saving.current) return
    saving.current = true
    setBusy(true)
    try {
      const now = await fetchWorkout(token, initial.id)
      if (JSON.stringify(now.exercises) !== JSON.stringify(initial.exercises)) return onCancel()
      await deleteWorkout(token, initial.id)
      clearStarted(initial.id)
      restStore.stop()
      ;(onDropped ?? onCancel)()
    } catch (err) {
      setSaveError(describeError(err))
    } finally {
      saving.current = false
      setBusy(false)
    }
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
    // A set done: the rest between sets starts, as long as last time, or
    // the exercise's own if it has one, and short after a warm-up
    if (now) {
      const own = catalog?.find((exercise) => String(exercise.id) === item?.exercise)?.rest_seconds
      restStore.startLast(undefined, own ?? null, row?.warmup ? WARMUP_REST : undefined)
    }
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

  /** One more warm-up after those there, before the first set that counts. */
  function addWarmup(index: number) {
    const item = fields?.exercises[index]
    if (!item) return
    const place = leadingWarmups(item.sets)
    const first = item.sets[place]
    const weight = first ? filledSet(first, suggestedSet(item.sets, place, lastSetsOf(item), weightUnit)).weight : ''
    // Rows move down, and each keeps its own tick
    tickFilled.current.clear()
    setDone((old) => {
      const next = fields.exercises.map((_, i) => [...(old[i] ?? [])])
      if (next[index].length > place) next[index].splice(place, 0, false)
      return next
    })
    setExercise(index, { ...item, sets: item.sets.toSpliced(place, 0, warmupSet(place, weight, weightUnit)) })
  }

  /** Kept with the exercise at once, for every workout; shown before the answer. */
  function setRest(item: ExerciseFields, seconds: number | null) {
    const id = Number(item.exercise)
    const before = catalog?.find((exercise) => exercise.id === id)?.rest_seconds ?? null
    const show = (rest: number | null) =>
      setCatalog((old) => old && old.map((exercise) => (exercise.id === id ? { ...exercise, rest_seconds: rest } : exercise)))
    show(seconds)
    setSaveError(null)
    saveExerciseRest(token, id, seconds).catch((err) => {
      show(before)
      setSaveError(describeError(err))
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
      !set.warmup &&
      setError(set, weightUnit) === null &&
      ((doneRows[setIndex] ?? false) || !untouchedPlan(set, planned, weightUnit))
        ? { reps: Number(set.reps), weight_kg: weightToSend(set.weight, weightUnit, set.savedKg) }
        : null,
    )
    return liveRecordIndex(typed, history.best)
  }

  function setExercise(index: number, next: ExerciseFields) {
    // Swapped while training: the other exercise's weights say nothing about
    // this one, so the sets still to do wait for their own. Correcting a
    // saved workout keeps them.
    const before = fields?.exercises[index].exercise ?? ''
    const item =
      live && before !== '' && next.exercise !== before
        ? { ...next, sets: next.sets.map((set, i) => (done[index]?.[i] ? set : { ...set, weight: '' })) }
        : next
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
    setChosenAt(null)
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

  /** To another exercise: alone on screen in a live session, else scrolled to. */
  function goTo(index: number) {
    setChosenAt(index)
    if (form.current?.classList.contains('live')) {
      window.scrollTo({ top: 0 })
      return
    }
    const block = form.current?.querySelectorAll<HTMLElement>('.exercise-block')[index]
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    block?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    // So a keyboard or a screen reader goes on from there too
    block?.focus({ preventScroll: true })
  }

  function keyFor(body: string): string {
    if (sent.current?.body !== body) sent.current = { body, key: newKey() }
    return sent.current.key
  }

  async function handleSave(typed: WorkoutFields, loaded: Exercise[]) {
    if (saving.current) return
    let known = loaded
    // Ending early asks nothing about the sets that were not done
    // Only for one just started: the sets of a workout saved before are real
    const started = initial && isJustStarted(initial.id) ? workoutToFields(initial, weightUnit).exercises : []
    const doneOnly = withoutSkipped(typed, done, (index, setIndex) => {
      const { exercise, sets } = typed.exercises[index]
      // A warm-up not ticked was not done, unless it was saved before
      if (sets[setIndex].warmup) return !initial || isJustStarted(initial.id)
      const place = workingIndex(sets, setIndex)
      const asStarted = started.find((item) => item.exercise === exercise)?.sets[place]
      return asStarted !== undefined && filledIn(workingSets(sets), place, asStarted)
    })
    // What is still wrong is shown on the form as it is, by its own rows
    const current = Object.keys(validateWorkout(doneOnly, undefined, weightUnit)).length === 0 ? doneOnly : typed
    const found = validateWorkout(current, undefined, weightUnit)
    setErrors(found)
    setSaveError(null)
    if (Object.keys(found).length > 0) {
      // Save is in reach from anywhere: show what stopped it
      const wrong = current.exercises.findIndex((_, index) =>
        Object.keys(found).some((key) => key === exerciseKey(index) || key.startsWith(`${exerciseKey(index)}.`)),
      )
      if (wrong >= 0) setChosenAt(wrong)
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
        : await createWorkout(token, input, keyFor(JSON.stringify(input)))
      clearDraft(localStorage, owner, workoutId)
      if (initial) clearStarted(initial.id)
      // Over: no set left to rest for
      restStore.stop()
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
      setWaiting(false)
    } catch (err) {
      const offline = isNetworkError(err)
      setWaiting(offline)
      if (!offline) setSaveError(describeError(err))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const saveAgain = useEffectEvent(() => {
    if (fields && catalog) void handleSave(fields, catalog)
  })
  useEffect(() => {
    if (!waiting) return
    const again = () => saveAgain()
    window.addEventListener('online', again)
    // Phones do not always say when the signal is back
    const timer = window.setInterval(again, WAIT_MS)
    return () => {
      window.removeEventListener('online', again)
      window.clearInterval(timer)
    }
  }, [waiting])

  /** What an exercise of the form is called, for the steps and the dock. */
  function nameOf(item: ExerciseFields): string {
    const known = catalog?.find((exercise) => String(exercise.id) === item.exercise)
    return known?.name ?? (item.newName.trim() || t('exercise.label'))
  }

  const title = initial ? t('workouts.edit') : t('workouts.new')

  if (!fields || !catalog) {
    return (
      <section className="session">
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

  const openIn = (index: number) => firstOpenRow(done[index] ?? [], fields.exercises[index].sets.length)
  // Training now, one exercise at a time; a workout already logged is
  // corrected as one list instead
  const live = !initial || running || doneSets > 0 || stillAsStarted(initial, planDay)
  const firstWithWork = fields.exercises.findIndex((_, index) => openIn(index) !== -1)
  const at = Math.min(chosenAt ?? Math.max(0, firstWithWork), Math.max(0, fields.exercises.length - 1))
  const openSet = fields.exercises.length > 0 ? openIn(at) : -1
  // After this one, or back to one skipped before it
  const later = fields.exercises.findIndex((_, index) => index > at && openIn(index) !== -1)
  const upNext = later !== -1 ? later : firstWithWork
  const tickOpenSet = () => {
    // The next set's row takes the place of this one: the same spot for the thumb
    window.setTimeout(() => form.current?.querySelector('.set-row-wrap.now')?.scrollIntoView({ block: 'center' }), 60)
    // Stays on this exercise when its last set is done: the dock goes on
    setChosenAt(at)
    toggleDone(at, openSet)
  }

  return (
    <form
      ref={form}
      className={live ? 'session live' : 'session'}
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
          <button type="submit" className="secondary" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </button>
        </div>
        {waiting && (
          <p className="session-waiting" role="status">
            {t('session.waiting')}
          </p>
        )}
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
                className={`session-step${item.sets.length > 0 && doneOf(index) === item.sets.length ? ' complete' : ''}`}
                aria-label={t('session.goTo', { n: index + 1, done: doneOf(index), count: item.sets.length })}
                aria-current={live && index === at ? 'step' : undefined}
                onClick={() => goTo(index)}
              >
                <span className="step-name">{nameOf(item)}</span>
                <span className="step-sets" aria-hidden="true">
                  {item.sets.map((_, set) => (
                    <span key={set} className={done[index]?.[set] ? 'on' : undefined} />
                  ))}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <FieldError errors={errors} field={DATE_KEY} />
      {restored && !live && <p className="muted draft-note">{t('workouts.draftKept')}</p>}
      {(() => {
        const plans = plannedForBlocks(fields.exercises, planDay)
        return fields.exercises.map((item, index) => live && index !== at ? null : (
        <ExerciseBlock
          key={blockKeys[index] ?? `new-${index}`}
          lastSets={lastSetsOf(item)}
          planned={plans[index]}
          done={done[index] ?? []}
          onToggleDone={(setIndex) => toggleDone(index, setIndex)}
          onAddWarmup={() => addWarmup(index)}
          onRest={(seconds) => setRest(item, seconds)}
          showMovement={live && wide}
          index={index}
          item={item}
          catalog={catalog}
          errors={errors}
          onChange={(changed) => setExercise(index, changed)}
          onRemove={() => removeExercise(index)}
          onRemoveSet={(setIndex) => removeSet(index, setIndex)}
          unit={weightUnit}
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
          setChosenAt(fields.exercises.length)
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
        <button type="button" className="link" onClick={() => void discard()} disabled={busy}>
          {t('workouts.discard')}
        </button>
      </div>

      {live && (
        <div className="session-dock">
          <RestBar />
          {/* Keys: one button turned from "set done" into "finish" during its
              own click would save the workout with that click */}
          {openSet !== -1 ? (
            <button key="set" type="button" className="slab" disabled={!fields.exercises[at]?.exercise && !fields.exercises[at]?.newName} onClick={tickOpenSet}>
              {fields.exercises[at].sets[openSet].warmup
                ? t('warmup.done')
                : t('session.setDone', { n: String(workingIndex(fields.exercises[at].sets, openSet) + 1) })}
              <Icon name="check" />
            </button>
          ) : upNext !== -1 ? (
            <button key="next" type="button" className="slab" onClick={() => goTo(upNext)}>
              <span className="slab-text">{t('session.nextUp', { name: nameOf(fields.exercises[upNext]) })}</span>
              <Icon name="arrow" />
            </button>
          ) : (
            <button key="finish" type="submit" className="slab" disabled={busy}>
              {busy ? t('common.saving') : t('session.finish')}
              <Icon name="arrow" />
            </button>
          )}
        </div>
      )}
    </form>
  )
}
