/**
 * Portions: "2 eggs" instead of 100 g. A food never logged starts at 100 g,
 * its portions one tap away; the stepper counts whole ones, the entry
 * remembers how it was counted and its chip logs it the same way again.
 * On Foods the user names portions of their own; the catalog's are listed.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

const EGG = 'Egg, whole, hard-boiled'

type Entry = { food_name: string; grams: number; portion: { count: number; name: string } | null }

function tab(name: string): Locator {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

function today(): string {
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

async function entries(): Promise<Entry[]> {
  return (await api(page, 'GET', `/entries?date=${today()}`)).body as Entry[]
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
})

test.afterAll(async () => {
  await page.close()
})

test('Today: counted in eggs, the entry remembers it, the chip logs it again', async () => {
  const logger = page.locator('section.logger')
  await logger.getByPlaceholder('Search a food').fill('hard-boiled egg')
  const egg = logger.locator('li.result', { hasText: EGG }).first()
  await egg.locator('.result-head').click()

  // 100 g to start, as before; one tap and it is one egg, the grams said beside
  const unit = egg.getByRole('group', { name: `Count ${EGG} in` })
  await expect(unit.getByRole('button', { name: 'g', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(egg.getByLabel(`Grams of ${EGG}`)).toHaveValue('100')
  await unit.getByRole('button', { name: 'egg', exact: true }).click()
  const count = egg.getByLabel(`How many eggs of ${EGG}`)
  await expect(count).toHaveValue('1')
  await egg.getByRole('button', { name: `More of ${EGG}` }).click()
  await expect(count).toHaveValue('2')
  await expect(egg).toContainText('eggs')
  await expect(egg).toContainText('= 100 g')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/90-portions-log-phone.png` })
  await egg.getByRole('button', { name: /^Add \d+ kcal$/ }).click()

  await expect.poll(async () => (await entries()).length).toBe(1)
  const [first] = await entries()
  expect(first.grams).toBe(100)
  expect(first.portion).toMatchObject({ count: 2, name: 'egg' })

  // Its chip: as last time, in eggs
  const chip = logger.getByRole('button', { name: `Log ${EGG}, 2 eggs` })
  await expect(chip).toContainText('2 eggs')
  await chip.click()
  await expect.poll(async () => (await entries()).length).toBe(2)
  expect((await entries()).every((entry) => entry.portion?.count === 2)).toBe(true)
})

test('switching to grams logs no portion', async () => {
  const logger = page.locator('section.logger')
  await logger.getByPlaceholder('Search a food').fill('hard-boiled egg')
  const egg = logger.locator('li.result', { hasText: EGG }).first()
  await egg.locator('.result-head').click()
  // As last time, in eggs; back to grams and what is typed is grams
  await expect(egg.getByLabel(`How many eggs of ${EGG}`)).toHaveValue('2')
  await egg.getByRole('group', { name: `Count ${EGG} in` }).getByRole('button', { name: 'g', exact: true }).click()
  await egg.getByLabel(`Grams of ${EGG}`).fill('60')
  await egg.getByRole('button', { name: /^Add \d+ kcal$/ }).click()

  await expect.poll(async () => (await entries()).length).toBe(3)
  expect((await entries()).filter((entry) => entry.portion === null).map((entry) => entry.grams)).toEqual([60])
})

test('Undo after a delete or an edit brings the entry back counted in eggs', async () => {
  const counted = async () => (await entries()).filter((entry) => entry.portion?.count === 2).length
  const row = () => page.locator('section.meal li', { hasText: EGG }).filter({ hasText: '100 g' }).first()

  await row().getByRole('button', { name: `Delete ${EGG}` }).click()
  await expect.poll(counted).toBe(1)
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(counted).toBe(2)

  // Changed grams drop the portion; Undo puts it back
  await row().getByRole('button', { name: `Change ${EGG} 100 g` }).click()
  const form = page.getByRole('form', { name: `Change ${EGG}` })
  await form.getByLabel(`Grams of ${EGG}`).fill('150')
  await form.getByRole('button', { name: /^Save/ }).click()
  await expect.poll(counted).toBe(1)
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(counted).toBe(2)
  expect((await entries()).map((entry) => entry.grams).sort()).toEqual([100, 100, 60].sort())
})

test('Foods: a portion of the user\'s own, a name taken, changed and deleted', async () => {
  await tab('Nutrition').click()
  await page.locator('.food-list li', { hasText: EGG }).locator('button.food-open').click()
  const portions = page.locator('.food-list li.food-editing section.food-portions')
  await expect(portions).toContainText('From the catalog: 1 egg = 50 g')

  await portions.getByLabel('Portion', { exact: true }).fill('half')
  await portions.getByLabel('Grams', { exact: true }).fill('25')
  await portions.getByRole('button', { name: 'Add portion' }).click()
  await expect(portions).toContainText('1 × half = 25 g')

  await portions.getByLabel('Portion', { exact: true }).fill('half')
  await portions.getByLabel('Grams', { exact: true }).fill('20')
  await portions.getByRole('button', { name: 'Add portion' }).click()
  await expect(portions).toContainText('This food already has a portion with this name.')
  await page.screenshot({ path: `${SHOTS}/91-portions-foods-phone.png`, fullPage: true })

  await portions.getByRole('button', { name: 'Change half' }).click()
  const form = portions.locator('form.portion-form').first()
  await form.getByLabel('Grams', { exact: true }).fill('26')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(portions).toContainText('1 × half = 26 g')

  await portions.getByRole('button', { name: 'Delete half' }).click()
  await expect(portions).not.toContainText('half =')
  // The entries counted in eggs are as they were
  expect((await entries()).filter((entry) => entry.portion?.name === 'egg')).toHaveLength(2)
})

test('a long name of the user\'s own on a 320 px Romanian phone: whole, wrapped, nothing sideways', async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: 'ro-RO', viewport: { width: 320, height: 700 } })
  const ro = await context.newPage()
  await signUp(ro)
  const food = await api(ro, 'POST', '/foods', {
    name: 'Pulpă de pui',
    calories_per_100g: 180,
    protein_per_100g: 24,
    carbs_per_100g: 0,
    fat_per_100g: 9,
  })
  expect(food.status).toBe(201)
  const id = (food.body as { id: number }).id
  for (const [name, grams] of [
    ['pulpe superioare', 120],
    ['jumătate', 60],
    ['bucată mică', 40],
    ['porție mare', 250],
  ] as const) {
    expect((await api(ro, 'POST', `/foods/${id}/portions`, { name, grams })).status).toBe(201)
  }
  await ro.reload()

  const logger = ro.locator('section.logger')
  await logger.getByPlaceholder('Caută un aliment').fill('Pulpă')
  const row = logger.locator('li.result', { hasText: 'Pulpă de pui' }).first()
  await row.locator('.result-head').click()
  // All four of the user's own are offered, none cut short
  const unit = row.getByRole('group', { name: 'Numără Pulpă de pui în' })
  for (const name of ['pulpe superioare', 'jumătate', 'bucată mică', 'porție mare']) {
    const button = unit.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await unit.getByRole('button', { name: 'pulpe superioare', exact: true }).click()
  await expect(row.getByLabel('Număr de pulpe superioare: Pulpă de pui')).toHaveValue('1')
  await expect(row).toContainText('= 120 g')
  expect(await ro.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await ro.screenshot({ path: `${SHOTS}/92-portions-long-ro-320.png` })
  await context.close()
})
