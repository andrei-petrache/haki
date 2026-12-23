import { expect, test } from 'vitest'
import { typedAmount } from './typedAmount'

test.each([
  ['150 orez', { text: 'orez', amount: { grams: 150 } }],
  ['5g sare', { text: 'sare', amount: { grams: 5 } }],
  ['5 g de sare', { text: 'sare', amount: { grams: 5 } }],
  ['orez fiert 200g', { text: 'orez fiert', amount: { grams: 200 } }],
  ['2 ouă', { text: 'ouă', amount: { count: 2 } }],
  ['lapte 3.5', { text: 'lapte 3.5', amount: null }],
  ['orez', { text: 'orez', amount: null }],
  ['150', { text: '150', amount: null }],
])('reads "%s"', (typed, expected) => {
  expect(typedAmount(typed)).toEqual(expected)
})
