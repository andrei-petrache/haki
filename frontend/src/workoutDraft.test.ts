import { describe, expect, it } from 'vitest'
import type { Workout } from './api'
import {
  clearDraft,
  clearDrafts,
  draftFields,
  latestDraft,
  loadDraft,
  saveDraft,
} from './workoutDraft'
import type { WorkoutDraft } from './workoutDraft'

function memoryStore(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  }
}

const workout = { id: 7, performed_on: '2026-12-20', note: null, exercises: [] } as unknown as Workout

function draft(initial: Workout | null = null, savedAt = '2026-12-21T10:00:00.000Z'): WorkoutDraft {
  return {
    version: 1,
    initial,
    fields: {
      performedOn: '2026-12-21',
      note: '',
      exercises: [{ exercise: '3', newName: '', sets: [{ reps: '5', weight: '70' }] }],
    },
    done: [[true]],
    unit: 'kg',
    savedAt,
  }
}

describe('workout drafts on the device', () => {
  it('keeps one per workout and account and gives it back', () => {
    const store = memoryStore()

    expect(saveDraft(store, 1, draft())).toBe(true)
    saveDraft(store, 1, draft(workout))

    expect(loadDraft(store, 1, null)).toEqual(draft())
    expect(loadDraft(store, 1, 7)?.initial?.id).toBe(7)
    expect(loadDraft(store, 2, null)).toBeNull()
  })

  it('finds the account’s latest', () => {
    const store = memoryStore()
    saveDraft(store, 1, draft(null, '2026-12-21T09:00:00.000Z'))
    saveDraft(store, 1, draft(workout, '2026-12-21T11:00:00.000Z'))
    saveDraft(store, 2, draft(null, '2026-12-21T12:00:00.000Z'))

    expect(latestDraft(store, 1)?.initial?.id).toBe(7)
    expect(latestDraft(store, 3)).toBeNull()
  })

  it('clears one workout’s, or all of an account’s', () => {
    const store = memoryStore()
    saveDraft(store, 1, draft())
    saveDraft(store, 1, draft(workout))
    saveDraft(store, 2, draft())

    clearDraft(store, 1, null)
    expect(loadDraft(store, 1, null)).toBeNull()
    expect(loadDraft(store, 1, 7)).not.toBeNull()

    clearDrafts(store, 1)
    expect(latestDraft(store, 1)).toBeNull()
    expect(loadDraft(store, 2, null)).not.toBeNull()
  })

  it('reads the holes JSON leaves for sets not ticked as not done', () => {
    const store = memoryStore()
    const ticks: boolean[] = []
    ticks[2] = true
    saveDraft(store, 1, { ...draft(), done: [ticks] })

    expect(loadDraft(store, 1, null)?.done).toEqual([[false, false, true]])
  })

  it('keeps when the sets were ticked, and reads drafts from before without them', () => {
    const store = memoryStore()
    const ticks = { first: '2026-12-21T10:00:00.000Z', last: '2026-12-21T10:40:00.000Z' }
    saveDraft(store, 1, { ...draft(), ticks })
    saveDraft(store, 2, draft())

    expect(loadDraft(store, 1, null)?.ticks).toEqual(ticks)
    expect(loadDraft(store, 2, null)?.ticks).toBeUndefined()
  })

  it('ignores what does not read back as this version wrote it', () => {
    const store = memoryStore()
    const broken = (change: object) => JSON.stringify({ ...draft(), ...change })

    store.setItem('haki_workout_draft_1_new', '{not json')
    store.setItem('haki_workout_draft_2_new', broken({ version: 0 }))
    store.setItem('haki_workout_draft_3_new', broken({ initial: { id: 'x' } }))
    store.setItem('haki_workout_draft_4_new', broken({ done: [null] }))
    store.setItem('haki_workout_draft_5_new', broken({ unit: 'stone' }))
    store.setItem(
      'haki_workout_draft_6_new',
      broken({ fields: { performedOn: '2026-12-21', note: '', exercises: [{ exercise: '3', newName: '', sets: [{ reps: 5 }] }] } }),
    )
    store.setItem('haki_workout_draft_7_new', broken({ ticks: { first: 1 } }))

    for (const owner of [1, 2, 3, 4, 5, 6, 7]) expect(loadDraft(store, owner, null)).toBeNull()
  })

  it('says false instead of throwing when the device refuses', () => {
    const store = memoryStore()
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }

    expect(saveDraft(store, 1, draft())).toBe(false)
  })
})

describe('a draft in another unit', () => {
  it('stays as typed in the same unit', () => {
    const kept = draft()

    expect(draftFields(kept, 'kg')).toBe(kept.fields)
  })

  it('converts typed kilograms to pounds, keeping the exact kilograms', () => {
    const fields = draftFields(draft(), 'lb')

    expect(fields.exercises[0].sets[0]).toEqual({ reps: '5', weight: '154.32', savedKg: 70 })
  })

  it('converts pounds back to the kilograms they stood for', () => {
    const inLb: WorkoutDraft = {
      ...draft(),
      unit: 'lb',
      fields: {
        ...draft().fields,
        exercises: [
          {
            exercise: '3',
            newName: '',
            sets: [
              { reps: '5', weight: '154.32', savedKg: 70 },
              { reps: '5', weight: '225' },
              { reps: '5', weight: '' },
            ],
          },
        ],
      },
    }

    const sets = draftFields(inLb, 'kg').exercises[0].sets

    expect(sets[0]).toEqual({ reps: '5', weight: '70', savedKg: 70 })
    expect(sets[1].weight).toBe(String(sets[1].savedKg))
    expect(sets[1].savedKg).toBeCloseTo(102.06, 2)
    expect(sets[2]).toEqual({ reps: '5', weight: '' })
  })
})
