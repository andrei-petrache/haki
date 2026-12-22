/**
 * An exercise copied from the catalog under its Romanian name, then
 * searched for by its English one: the search finds it in the catalog,
 * and the user's own copy shows among "Yours" in its place, never hidden
 * and never twice.
 */
import { expect, test } from '@playwright/test'
import { api, signUp } from './helpers'

test('their copy of a catalog exercise shows when the catalog finds it under another name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signUp(page)
  const search = await api(page, 'GET', '/catalog/exercises?q=bench+press+barbell+medium&language=en&limit=5')
  const bench = (search.body as { id: number; name: string }[]).find((item) => item.name === 'Barbell Bench Press - Medium Grip')
  expect(bench).toBeDefined()
  const copy = await api(page, 'POST', '/exercises/from-catalog', { catalog_exercise_id: bench!.id, language: 'ro' })
  expect(copy.status).toBe(201)
  expect((copy.body as { name: string }).name).toBe('Împins la piept cu bara')
  await page.reload()

  await page.getByRole('navigation').getByRole('button', { name: 'Workouts', exact: true }).click()
  await page.getByRole('button', { name: 'New workout' }).click()
  const block = page.locator('fieldset.exercise-block').first()
  await block.getByRole('searchbox', { name: 'Exercise' }).fill('bench press barbell medium')

  const yours = block.getByRole('list', { name: 'Yours' })
  await expect(yours.getByRole('button', { name: 'Împins la piept cu bara' })).toBeVisible()
  // Not offered again from the catalog, under its English name
  await expect(block.getByRole('list', { name: 'Catalog' })).toBeVisible()
  await expect(block.getByRole('list', { name: 'Catalog' }).getByText('Barbell Bench Press - Medium Grip')).toHaveCount(0)

  await yours.getByRole('button', { name: 'Împins la piept cu bara' }).click()
  await expect(block.locator('.exercise-chosen')).toContainText('Împins la piept cu bara')
  // Chosen as theirs: still one exercise of that kind
  const own = (await api(page, 'GET', '/exercises')).body as { name: string }[]
  expect(own.filter((item) => item.name === 'Împins la piept cu bara')).toHaveLength(1)
})
