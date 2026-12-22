import { describe, expect, it } from 'vitest'
import { clearSummaryShown, markSummaryShown, summaryShown } from './summaryShown'

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  }
}

describe('summaries already shown', () => {
  it('remembers a workout per account', () => {
    const store = memoryStore()

    markSummaryShown(store, 1, 7)

    expect(summaryShown(store, 1, 7)).toBe(true)
    expect(summaryShown(store, 1, 8)).toBe(false)
    expect(summaryShown(store, 2, 7)).toBe(false)
  })

  it('keeps only the latest 50', () => {
    const store = memoryStore()

    for (let id = 1; id <= 51; id++) markSummaryShown(store, 1, id)

    expect(summaryShown(store, 1, 1)).toBe(false)
    expect(summaryShown(store, 1, 2)).toBe(true)
    expect(summaryShown(store, 1, 51)).toBe(true)
  })

  it('forgets an account, and reads anything broken as nothing', () => {
    const store = memoryStore()
    markSummaryShown(store, 1, 7)
    clearSummaryShown(store, 1)
    store.setItem('haki_summary_shown_2', '{not json')

    expect(summaryShown(store, 1, 7)).toBe(false)
    expect(summaryShown(store, 2, 7)).toBe(false)
  })

  it('does not throw when the device refuses', () => {
    const store = {
      ...memoryStore(),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    }

    expect(() => markSummaryShown(store, 1, 7)).not.toThrow()
  })
})
