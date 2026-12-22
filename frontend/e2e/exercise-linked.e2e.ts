/**
 * An exercise copied from the catalog under its Romanian name, then
 * searched for by its English one: the catalog finds it, and the user's
 * own copy shows among "Yours" in its place, never hidden and never
 * twice. In Romanian the catalog row bore the copy's own name and was
 * hidden as theirs, while their copy did not match the English words:
 * neither showed.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { api, signUp } from './helpers'

const COPY = 'Împins la piept cu bara'
const CATALOG = 'Barbell Bench Press - Medium Grip'

async function searchInNewWorkout(page: Page, words: { workouts: string; newWorkout: string; exercise: string }) {
  await page.getByRole('navigation').getByRole('button', { name: words.workouts, exact: true }).click()
  await page.getByRole('button', { name: words.newWorkout }).click()
  const block = page.locator('fieldset.exercise-block').first()
  await block.getByRole('searchbox', { name: words.exercise }).fill('bench press barbell medium')
  return block
}

test('their copy of a catalog exercise shows when the catalog finds it under another name', async ({ browser }) => {
  const en = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUp(en)
  const search = await api(en, 'GET', '/catalog/exercises?q=bench+press+barbell+medium&language=en&limit=5')
  const bench = (search.body as { id: number; name: string }[]).find((item) => item.name === CATALOG)
  expect(bench).toBeDefined()
  const copy = await api(en, 'POST', '/exercises/from-catalog', { catalog_exercise_id: bench!.id, language: 'ro' })
  expect(copy.status).toBe(201)
  expect((copy.body as { name: string }).name).toBe(COPY)
  await en.reload()

  // In English: theirs, not the catalog row under its English name
  let block = await searchInNewWorkout(en, { workouts: 'Workouts', newWorkout: 'New workout', exercise: 'Exercise' })
  await expect(block.getByRole('list', { name: 'Yours' }).getByRole('button', { name: COPY })).toBeVisible()
  await expect(block.getByRole('list', { name: 'Catalog' })).toBeVisible()
  await expect(block.getByRole('list', { name: 'Catalog' }).getByText(CATALOG)).toHaveCount(0)

  // Picking it uses theirs: nothing is copied from the catalog again
  const copies: string[] = []
  en.on('request', (request) => {
    if (request.url().includes('/exercises/from-catalog')) copies.push(request.url())
  })
  await block.getByRole('list', { name: 'Yours' }).getByRole('button', { name: COPY }).click()
  await expect(block.locator('.exercise-chosen')).toContainText(COPY)
  expect(copies).toEqual([])

  // In Romanian, in a new browser (no draft), with the same login
  const token = await en.evaluate(() => localStorage.getItem('haki_token'))
  const ro = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ro-RO' })
  await ro.goto('/')
  await ro.evaluate((value) => localStorage.setItem('haki_token', value!), token)
  await ro.reload()
  block = await searchInNewWorkout(ro, { workouts: 'Antrenamente', newWorkout: 'Antrenament nou', exercise: 'Exercițiu' })
  await expect(block.getByRole('list', { name: 'Ale tale' }).getByRole('button', { name: COPY })).toBeVisible()
  await expect(block.getByRole('list', { name: 'Catalog' })).toBeVisible()
  await expect(block.getByRole('list', { name: 'Catalog' }).getByText(COPY)).toHaveCount(0)

  await ro.close()
  await en.close()
})
