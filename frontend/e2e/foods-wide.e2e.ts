/**
 * Your foods on a computer (1440 px): the list, and beside it what is open
 * (a food with its portions, a new food, the catalog), one at a time. Focus
 * goes to what opens and back to its row when it closes. On a 320 px phone
 * in Romanian it stays one column, nothing sideways. On Today a recent
 * food with a long name keeps its amount whole.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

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

test('Today: a recent food with a long name is cut, its amount is not', async () => {
  const chip = page.locator('section.logger').getByRole('button', { name: `Log ${LONG}, 150 g` })
  await expect(chip).toBeVisible()
  const amount = chip.locator('.chip-grams')
  await expect(amount).toHaveText('150 g')
  // The amount is drawn whole, inside the chip
  const [box, inner] = await Promise.all([chip.boundingBox(), amount.boundingBox()])
  expect(inner!.x + inner!.width).toBeLessThanOrEqual(box!.x + box!.width)
  expect(await amount.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('the list and, beside it, the food that is open', async () => {
  await page.getByRole('navigation').getByRole('button', { name: 'Nutrition', exact: true }).click()
  await expect(detail()).toContainText('Choose a food in the list')

  const open = row('Rye bread').locator('button.food-open')
  await open.click()
  const title = detail().getByRole('heading', { name: 'Rye bread', level: 2 })
  await expect(title).toBeFocused()
  await expect(open).toHaveAttribute('aria-current', 'true')
  await expect(detail().getByLabel('Name', { exact: true })).toHaveValue('Rye bread')
  await expect(detail().getByRole('region', { name: 'Portions' })).toBeVisible()
  // Side by side: the plate is to the right of the list
  const [list, side] = await Promise.all([page.locator('.foods-card').boundingBox(), detail().boundingBox()])
  expect(side!.x).toBeGreaterThan(list!.x + list!.width - 1)
  await page.screenshot({ path: `${SHOTS}/93-foods-desktop.png` })

  // Another food: its own form, not the last one's values
  await row(LONG).locator('button.food-open').click()
  await expect(detail().getByLabel('Name', { exact: true })).toHaveValue(LONG)
  await expect(open).not.toHaveAttribute('aria-current', 'true')

  // Cancel: focus back on its row
  await detail().getByRole('button', { name: 'Cancel' }).click()
  await expect(row(LONG).locator('button.food-open')).toBeFocused()
  await expect(detail()).toContainText('Choose a food in the list')
})

test('a change saved beside the list shows in it', async () => {
  await row('Rye bread').locator('button.food-open').click()
  await detail().getByLabel('Calories (kcal)').fill('250')
  await detail().getByRole('button', { name: 'Save' }).click()
  await expect(row('Rye bread')).toContainText('250')
  await expect(row('Rye bread').locator('button.food-open')).toBeFocused()
})

test('New food and the catalog open in the same place, one at a time', async () => {
  const card = page.locator('.foods-card')
  await row('Rye bread').locator('button.food-open').click()
  await card.getByRole('button', { name: '+ New food' }).click()
  await expect(detail().getByRole('heading', { name: 'Add a food' })).toBeVisible()
  await expect(row('Rye bread').locator('button.food-open')).not.toHaveAttribute('aria-current', 'true')

  await card.getByRole('button', { name: 'From the catalog' }).click()
  await expect(card.getByRole('button', { name: 'From the catalog' })).toHaveAttribute('aria-expanded', 'true')
  await expect(detail().getByLabel('Search the catalog')).toBeFocused()
  await expect(detail().getByRole('heading', { name: 'Add a food' })).toHaveCount(0)
  await page.screenshot({ path: `${SHOTS}/94-foods-desktop-catalog.png` })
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

test('New food: focus on its name, typed text across the width, back on its button', async () => {
  const card = page.locator('.foods-card')
  const button = card.getByRole('button', { name: '+ New food' })
  await button.click()
  const name = detail().getByLabel('Name', { exact: true })
  await expect(name).toBeFocused()
  await name.fill('Kefir')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(card.locator('.panel').getByLabel('Name', { exact: true })).toHaveValue('Kefir')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(name).toHaveValue('Kefir')
  await detail().getByRole('button', { name: 'Cancel' }).click()
  await expect(button).toBeFocused()

  // The catalog's search too
  await card.getByRole('button', { name: 'From the catalog' }).click()
  await detail().getByLabel('Search the catalog').fill('feta')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(card.getByLabel('Search the catalog')).toHaveValue('feta')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(detail().getByLabel('Search the catalog')).toHaveValue('feta')
})

test('closing a food the filter hides puts focus on the filter', async () => {
  const filter = page.getByPlaceholder('Filter your foods')
  await row('Rye bread').locator('button.food-open').click()
  await filter.fill('yog')
  await expect(row('Rye bread')).toHaveCount(0)
  await detail().getByRole('button', { name: 'Cancel' }).first().click()
  await expect(filter).toBeFocused()
  // Later typing stays in the filter
  await filter.fill('')
  await expect(filter).toBeFocused()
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

test('a 320 px phone in Romanian: one column, nothing sideways', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ro-RO', viewport: { width: 320, height: 700 } })
  const ro = await context.newPage()
  await signUp(ro)
  await food(ro, LONG, 99)
  await ro.reload()
  await ro.getByRole('navigation').getByRole('button', { name: 'Nutriție', exact: true }).click()
  await expect(ro.locator('aside.foods-detail')).toHaveCount(0)
  await ro.locator('.food-list li', { hasText: LONG }).locator('button.food-open').click()
  await expect(ro.locator('.food-list li.food-editing')).toBeVisible()
  expect(await ro.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await ro.screenshot({ path: `${SHOTS}/95-foods-ro-320.png`, fullPage: true })
  await context.close()
})
