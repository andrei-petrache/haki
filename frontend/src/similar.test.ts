import { expect, test } from 'vitest'
import type { CatalogExercise } from './api'
import { similarTo } from './similar'

const of = (id: number, change: Partial<CatalogExercise> = {}) =>
  ({ id, category: 'strength', force: 'push', mechanic: 'compound', equipment: 'barbell', primary_muscles: ['chest'], ...change }) as CatalogExercise

test('offers the same muscle, alike movements first, never itself or a stretch', () => {
  const bench = of(1)
  const all = [bench, of(2, { force: 'pull', mechanic: 'isolation' }), of(3), of(4, { equipment: 'dumbbell' }), of(5, { category: 'stretching' }), of(6, { primary_muscles: ['back'] })]

  expect(similarTo(bench, all).map((item) => item.id)).toEqual([4, 3, 2])
})
