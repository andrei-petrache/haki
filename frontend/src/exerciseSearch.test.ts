import { describe, expect, it } from 'vitest'
import type { Exercise } from './api'
import { foldName, matchOwn, ownNamed } from './exerciseSearch'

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
