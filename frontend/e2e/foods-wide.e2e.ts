/**
 * Your foods on a computer (1440 px): the list, and beside it the food that
 * is open. What was typed is not lost, nor closed by another food's save.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

const LONG = 'Yogurt with fruit, low-fat, 1.5% milk fat, strawberry'

function detail(): Locator {
  return page.locator('aside.foods-detail')
}

function row(name: string): Locator {
  return page.locator('.food-list li', { hasText: name })
}

async function food(target: Page, name: string, calories: number): Promise<number> {
  const created = await api(target, 'POST', '/foods', {
    name,
    calories_per_100g: calories,
    protein_per_100g: 4,
    carbs_per_100g: 18,
    fat_per_100g: 1.4,
  })
  expect(created.status).toBe(201)
  return (created.body as { id: number }).id
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await signUp(page)
  await food(page, 'Rye bread', 259)
  const yogurt = await food(page, LONG, 99)
  const today = new Date().toISOString().slice(0, 10)
  const entry = await api(page, 'POST', '/entries', { food_id: yogurt, eaten_on: today, meal_type: 'snack', grams: 150 })
  expect(entry.status).toBe(201)
  await page.reload()
})

test.afterAll(async () => {
  await page.close()
})

test('the list and, beside it, the food that is open', async () => {
  await page.locator('nav.tabs').getByRole('button', { name: 'Nutrition', exact: true }).click()
  const open = row('Rye bread').locator('button.food-open')
  await open.click()
  const title = detail().getByRole('heading', { name: 'Rye bread', level: 2 })
  await expect(title).toBeFocused()
  await expect(open).toHaveAttribute('aria-current', 'true')
  await expect(detail().getByLabel('Name', { exact: true })).toHaveValue('Rye bread')
  await expect(detail().getByRole('region', { name: 'Portions' })).toBeVisible()

  // Another food: its own form, not the last one's values
  await row(LONG).locator('button.food-open').click()
  await expect(detail().getByLabel('Name', { exact: true })).toHaveValue(LONG)
  await expect(open).not.toHaveAttribute('aria-current', 'true')

  // Cancel: focus back on its row
  await detail().getByRole('button', { name: 'Cancel' }).click()
  await expect(row(LONG).locator('button.food-open')).toBeFocused()
})

test('a change saved beside the list shows in it', async () => {
  await row('Rye bread').locator('button.food-open').click()
  await detail().getByLabel('Calories (kcal)').fill('250')
  await detail().getByRole('button', { name: 'Save' }).click()
  await expect(row('Rye bread')).toContainText('250')
  await expect(row('Rye bread').locator('button.food-open')).toBeFocused()
})

test('what was typed stays: another food and back, and across the width', async () => {
  const name = () => detail().getByLabel('Name', { exact: true })
  await row('Rye bread').locator('button.food-open').click()
  await name().fill('Rye bread, dark')
  await row(LONG).locator('button.food-open').click()
  await expect(name()).toHaveValue(LONG)
  await row('Rye bread').locator('button.food-open').click()
  await expect(name()).toHaveValue('Rye bread, dark')
  await detail().getByLabel('Portion', { exact: true }).fill('slice')
  await detail().getByLabel('Grams').fill('30')

  // A tablet turned, a window made narrow: the same food, open in the list
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(detail()).toHaveCount(0)
  const inline = page.locator('.food-list li.food-editing')
  await expect(inline.getByLabel('Name', { exact: true })).toHaveValue('Rye bread, dark')
  await expect(inline.getByLabel('Portion', { exact: true })).toHaveValue('slice')
  await expect(inline.getByLabel('Grams')).toHaveValue('30')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(name()).toHaveValue('Rye bread, dark')

  // Cancel lets it go
  await detail().getByRole('button', { name: 'Cancel' }).first().click()
  await row('Rye bread').locator('button.food-open').click()
  await expect(name()).toHaveValue('Rye bread')
})

test('a slow save of one food does not close the next one opened', async () => {
  await page.route('**/api/foods/*', async (route) => {
    if (route.request().method() === 'PUT') await new Promise((done) => setTimeout(done, 1500))
    await route.continue()
  })
  await row('Rye bread').locator('button.food-open').click()
  await detail().getByLabel('Calories (kcal)').fill('245')
  await detail().getByRole('button', { name: 'Save' }).click()
  await row(LONG).locator('button.food-open').click()
  await expect(row('Rye bread')).toContainText('245')
  await expect(detail().getByLabel('Name', { exact: true })).toHaveValue(LONG)
  await page.unroute('**/api/foods/*')
})
