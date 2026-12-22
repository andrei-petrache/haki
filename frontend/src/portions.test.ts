import { describe, expect, it } from 'vitest'
import type { Portion } from './api'
import { entryPortion, findPortion, gramsFor, lastAmount, offeredPortions, portionLabel, samePortion, startAmount, stepCount } from './portions'

const egg: Portion = {
  id: null,
  name: 'egg',
  name_plural: 'eggs',
  name_ro: 'ou',
  name_plural_ro: 'ouă',
  grams: 50,
  estimated: false,
}
const slice: Portion = { id: 12, name: 'slice', name_plural: null, name_ro: null, name_plural_ro: null, grams: 32, estimated: false }

describe('portionLabel', () => {
  it('names one and several in English', () => {
    expect(portionLabel(egg, 1, 'en')).toBe('1 egg')

    expect(portionLabel(egg, 2, 'en')).toBe('2 eggs')
  })

  it('adds "de" in Romanian from 20 on, but not for 101', () => {
    expect(portionLabel(egg, 1, 'ro')).toBe('1 ou')
    expect(portionLabel(egg, 3, 'ro')).toBe('3 ouă')
    expect(portionLabel(egg, 20, 'ro')).toBe('20 de ouă')
    expect(portionLabel(egg, 101, 'ro')).toBe('101 ouă')
    expect(portionLabel(egg, 120, 'ro')).toBe('120 de ouă')
  })

  it('falls back to the English names when there is no Romanian one', () => {
    const cup = { ...egg, name: 'cup', name_plural: 'cups', name_ro: null, name_plural_ro: null }

    expect(portionLabel(cup, 2, 'ro')).toBe('2 cups')
  })

  it('shows a user\'s own portion as a count times its one name', () => {
    expect(portionLabel(slice, 2, 'en')).toBe('2 × slice')

    expect(portionLabel(slice, 1, 'ro')).toBe('1 × slice')
  })
})

describe('amounts', () => {
  it('counts grams from the portion, to one decimal', () => {
    expect(gramsFor(egg, 2)).toBe(100)

    expect(gramsFor({ grams: 33.3 }, 3)).toBe(99.9)
  })

  it('copies the names and the count into the entry', () => {
    expect(entryPortion(egg, 2)).toEqual({ count: 2, name: 'egg', name_plural: 'eggs', name_ro: 'ou', name_plural_ro: 'ouă' })
  })

  it('finds the portion an entry used, by its names', () => {
    expect(findPortion([slice, egg], entryPortion(egg, 3))).toBe(egg)
    expect(findPortion([slice], entryPortion(egg, 3))).toBeNull()

    expect(findPortion([egg], null)).toBeNull()
  })

  it('starts as last time, in its portion while it is still there', () => {
    expect(startAmount([egg], { grams: 140, portion: entryPortion(egg, 3) })).toEqual({ portion: egg, count: 3, grams: 150 })

    expect(startAmount([], { grams: 150, portion: entryPortion(egg, 3) })).toEqual({ portion: null, count: 0, grams: 150 })
  })

  it('starts a food never logged at 100 g, portions or not', () => {
    expect(startAmount([egg, slice], null)).toEqual({ portion: null, count: 0, grams: 100 })

    expect(startAmount([], undefined)).toEqual({ portion: null, count: 0, grams: 100 })
  })

  it('knows a portion again in a reloaded list: own by id, catalog by names', () => {
    expect(samePortion({ ...slice }, slice)).toBe(true)
    expect(samePortion({ ...slice, name: 'renamed' }, slice)).toBe(true)
    expect(samePortion({ ...egg }, egg)).toBe(true)
    expect(samePortion({ ...egg, name: 'large egg' }, egg)).toBe(false)
    expect(samePortion(egg, slice)).toBe(false)
    expect(samePortion(null, null)).toBe(true)
    expect(samePortion(egg, null)).toBe(false)
  })

  it('shows a count to two decimals', () => {
    expect(portionLabel(egg, 0.25, 'en')).toBe('0.25 eggs')
  })

  it('offers every own portion, the first three of the catalog, and the one last used', () => {
    const own = [1, 2, 3, 4].map((id) => ({ ...slice, id, name: `own ${id}` }))
    const catalog = [1, 2, 3, 4].map((n) => ({ ...egg, name: `catalog ${n}` }))

    expect(offeredPortions([...own, ...catalog], null).map((p) => p.name)).toEqual([
      'own 1', 'own 2', 'own 3', 'own 4', 'catalog 1', 'catalog 2', 'catalog 3',
    ])
    expect(offeredPortions([...own, ...catalog], catalog[3]).at(-1)).toBe(catalog[3])
  })

  it('logs last time again at the portion\'s grams now, else the grams then', () => {
    const corrected = { ...slice, grams: 32 }
    const last = { grams: 50, portion: { count: 2, name: 'slice', name_plural: null, name_ro: null, name_plural_ro: null } }

    expect(lastAmount([corrected], last)).toMatchObject({ grams: 64, portion: { count: 2, name: 'slice' } })
    expect(lastAmount([], last)).toEqual({ grams: 50, portion: last.portion })
    expect(lastAmount([corrected], { grams: 80 })).toEqual({ grams: 80, portion: null })
  })

  it('steps whole portions, never below one', () => {
    expect(stepCount(1, 1)).toBe(2)
    expect(stepCount(1.5, 1)).toBe(2)
    expect(stepCount(1.5, -1)).toBe(1)

    expect(stepCount(1, -1)).toBe(1)
  })
})
