/**
 * Workouts being typed, kept on this device until saved or discarded: a
 * tab switch, a reload or the phone dropping the page in the background
 * must not lose the sets typed so far.
 *
 * One draft per workout and account: haki_workout_draft_<owner>_<id>, or
 * _new for a workout not saved yet, so a draft is never overwritten by
 * another workout's. Each holds the form as typed, which sets are ticked,
 * the saved workout it edits (null for a new one), the weight unit its
 * weights are typed in (a unit changed meanwhile in the profile converts
 * them instead of misreading them) and when the first and last sets were
 * ticked, for the summary after Save. A draft that does not read back as
 * this version wrote it is ignored, never shown half broken.
 */
import type { Workout } from './api'
import type { SessionTimes } from './sessionSummary'
import { weightFieldText, weightToSend } from './units'
import type { WeightUnit } from './units'
import type { WorkoutFields } from './workoutForm'

const PREFIX = 'haki_workout_draft_'
const VERSION = 1

export type WorkoutDraft = {
  version: typeof VERSION
  /** The saved workout being edited, as it was opened; null for a new one */
  initial: Workout | null
  fields: WorkoutFields
  /** Sets ticked as done, by exercise block */
  done: boolean[][]
  /** The unit the weights in fields are typed in */
  unit: WeightUnit
  /** When it was last changed, ISO 8601 */
  savedAt: string
  /** When the first and the last set were ticked done; missing in older drafts */
  ticks?: SessionTimes | null
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

function ownerPrefix(owner: number): string {
  return `${PREFIX}${owner}_`
}

function keyOf(owner: number, workoutId: number | null): string {
  return `${ownerPrefix(owner)}${workoutId ?? 'new'}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

const isString = (value: unknown): value is string => typeof value === 'string'

function isSet(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.reps) &&
    isString(value.weight) &&
    (value.savedKg === undefined || value.savedKg === null || typeof value.savedKg === 'number')
  )
}

function isBlock(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.exercise) &&
    isString(value.newName) &&
    Array.isArray(value.sets) &&
    value.sets.every(isSet)
  )
}

function isTicks(value: unknown): boolean {
  return value === undefined || value === null || (isRecord(value) && isString(value.first) && isString(value.last))
}

function isDraft(data: unknown): data is WorkoutDraft {
  if (!isRecord(data)) return false
  const { fields, initial, done } = data
  return (
    isTicks(data.ticks) &&
    data.version === VERSION &&
    isString(data.savedAt) &&
    (data.unit === 'kg' || data.unit === 'lb') &&
    Array.isArray(done) &&
    // null: a hole JSON wrote for a set not ticked, read back as false
    done.every((row) => Array.isArray(row) && row.every((value) => value === null || typeof value === 'boolean')) &&
    (initial === null || (isRecord(initial) && typeof initial.id === 'number')) &&
    isRecord(fields) &&
    isString(fields.performedOn) &&
    isString(fields.note) &&
    Array.isArray(fields.exercises) &&
    fields.exercises.every(isBlock)
  )
}

function read(store: Store, key: string): WorkoutDraft | null {
  try {
    const data: unknown = JSON.parse(store.getItem(key) ?? 'null')
    if (!isDraft(data)) return null
    return { ...data, done: data.done.map((row) => row.map((value) => value === true)) }
  } catch {
    return null
  }
}

function ownerKeys(store: Store, owner: number): string[] {
  const keys: string[] = []
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key?.startsWith(ownerPrefix(owner))) keys.push(key)
    }
  } catch {
    // Storage off: no drafts
  }
  return keys
}

/** The draft of this workout (null: a new one), or null. */
export function loadDraft(store: Store, owner: number, workoutId: number | null): WorkoutDraft | null {
  return read(store, keyOf(owner, workoutId))
}

/** The account's most recently changed draft on this device, or null. */
export function latestDraft(store: Store, owner: number): WorkoutDraft | null {
  let latest: WorkoutDraft | null = null
  for (const key of ownerKeys(store, owner)) {
    const draft = read(store, key)
    if (draft && (!latest || draft.savedAt > latest.savedAt)) latest = draft
  }
  return latest
}

/** Keeps the draft; false when the device refuses (storage full or off). */
export function saveDraft(store: Store, owner: number, draft: WorkoutDraft): boolean {
  try {
    store.setItem(keyOf(owner, draft.initial?.id ?? null), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function clearDraft(store: Store, owner: number, workoutId: number | null): void {
  try {
    store.removeItem(keyOf(owner, workoutId))
  } catch {
    // Nothing kept, nothing to clear
  }
}

/** Every draft of the account gone from this device (its deletion). */
export function clearDrafts(store: Store, owner: number): void {
  for (const key of ownerKeys(store, owner)) {
    try {
      store.removeItem(key)
    } catch {
      // Nothing kept, nothing to clear
    }
  }
}

/**
 * The draft's form in the unit used now: weights typed in another unit are
 * converted, their exact kilograms kept in savedKg, never read as if typed
 * in this one. Blank or unreadable weights stay as typed.
 */
export function draftFields(draft: WorkoutDraft, unit: WeightUnit): WorkoutFields {
  if (draft.unit === unit) return draft.fields
  return {
    ...draft.fields,
    exercises: draft.fields.exercises.map((item) => ({
      ...item,
      sets: item.sets.map((set) => {
        const text = set.weight.trim()
        if (text === '' || !Number.isFinite(Number(text))) return set
        const kg = weightToSend(text, draft.unit, set.savedKg)
        return { ...set, weight: weightFieldText(kg, unit), savedKg: kg }
      }),
    })),
  }
}
