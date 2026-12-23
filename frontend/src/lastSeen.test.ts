import { expect, test } from 'vitest'
import { forget, isKept, keep, recall } from './lastSeen'

function memory() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size
    },
  }
}

test('body weight, consents and what comes from them never stay on the device', () => {
  expect(['/auth/me', '/exercises', '/workouts/5', '/entries?date=2026-12-23'].every(isKept)).toBe(true)
  expect(
    ['/auth/me/consents', '/auth/me/export', '/weights', '/weight', '/targets/current?date=x', '/progress/muscles', '/foods/search?q=a'].some(isKept),
  ).toBe(false)
})

test('one account never sees what another left, the oldest go first, logout leaves nothing', () => {
  const store = memory()
  for (let i = 0; i < 90; i++) keep(store, '1', `/workouts/${i}`, { i }, i + 1)

  expect(store.length).toBe(80)
  expect(recall(store, '1', '/workouts/89')).toEqual({ i: 89 })
  expect(recall(store, '1', '/workouts/0')).toBeUndefined()
  expect(recall(store, '2', '/workouts/89')).toBeUndefined()

  store.setItem('other', 'stays')
  forget(store)
  expect(store.length).toBe(1)
})
