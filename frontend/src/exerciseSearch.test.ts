import { describe, expect, it } from 'vitest'
import type { Exercise } from './api'
import { foldName, matchOwn, ownNamed, sortOutCatalog } from './exerciseSearch'

function exercises(...names: string[]): Exercise[] {
  return names.map((name, index) => ({ id: index + 1, name }) as Exercise)
}

const names = (list: Exercise[]) => list.map((exercise) => exercise.name)

describe('finding your own exercises', () => {
  it('ignores case and diacritics', () => {
    expect(foldName('Împins la Bancă')).toBe('impins la banca')
  })

  it('needs every word, in any order', () => {
    const own = exercises('Bench press', 'Incline bench press', 'Squat')

    expect(names(matchOwn(own, 'press bench'))).toEqual(['Bench press', 'Incline bench press'])
    expect(matchOwn(own, 'bench row')).toEqual([])
  })

  it('puts names that start with it first, then a word that starts with it', () => {
    const own = exercises('Incline bench press', 'Bench press', 'Dumbbell bench', 'Pressbench')

    expect(names(matchOwn(own, 'bench'))).toEqual([
      'Bench press',
      'Dumbbell bench',
      'Incline bench press',
      'Pressbench',
    ])
  })

  it('finds Romanian names typed without diacritics', () => {
    const own = exercises('Împins la bancă', 'Genuflexiuni')

    expect(names(matchOwn(own, 'impins banca'))).toEqual(['Împins la bancă'])
  })

  it('gives them all by name for an empty query', () => {
    const own = exercises('Squat', 'bench press', 'Deadlift')

    expect(names(matchOwn(own, '  '))).toEqual(['bench press', 'Deadlift', 'Squat'])
  })

  it('knows a name you already have, as the API compares names', () => {
    const own = exercises('Bench press')

    expect(ownNamed(own, '  bench PRESS ')?.id).toBe(1)
    expect(ownNamed(own, 'Bench')).toBeUndefined()
  })
})

describe('sortOutCatalog', () => {
  const mine = (id: number, name: string, from: number | null = null): Exercise => ({ id, name, catalog_exercise_id: from })
  const found = (id: number, name: string) => ({ id, name })
  const sort = (own: Exercise[], items: { id: number; name: string }[]) => sortOutCatalog(own, items, (item) => item.name)

  it('shows their copy in place of the catalog exercise it came from, whatever its name', () => {
    const copy = mine(1, 'Împins la piept cu bara', 7)

    const result = sort([copy], [found(7, 'Barbell Bench Press'), found(8, 'Dumbbell Bench Press')])

    expect(result.theirs).toEqual([copy])
    expect(result.others).toEqual([found(8, 'Dumbbell Bench Press')])
  })

  it('also by the same name, ignoring case and diacritics', () => {
    const typed = mine(2, 'dumbbell bench press')

    const result = sort([typed], [found(8, 'Dumbbell Bench Press')])

    expect(result.theirs).toEqual([typed])
    expect(result.others).toEqual([])
  })

  it('lists each of theirs once, and leaves the rest in order', () => {
    const copy = mine(1, 'Bench', 7)

    const result = sort([copy], [found(9, 'A'), found(7, 'Bench'), found(10, 'B')])

    expect(result.theirs).toEqual([copy])
    expect(result.others.map((item) => item.id)).toEqual([9, 10])
  })

  it('with nothing of theirs, everything stays in the catalog', () => {
    expect(sort([], [found(7, 'Bench')])).toEqual({ theirs: [], others: [found(7, 'Bench')] })
  })
})
