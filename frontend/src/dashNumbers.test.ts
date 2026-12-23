import { expect, it } from 'vitest'
import { change, meanLogged } from './dashNumbers'

it('compares the later half with the earlier one, and only when there was one', () => {
  expect(change([1, 1, 2, 1])).toBe(50)
  expect(change([0, 0, 3, 3])).toBeNull()
})

it('leaves days with nothing logged out of the mean', () => {
  expect(meanLogged([{ logged: true, kcal: 2000 }, { logged: false, kcal: 0 }, { logged: true, kcal: 1000 }])).toBe(1500)
  expect(meanLogged([{ logged: false, kcal: 0 }])).toBeNull()
})
