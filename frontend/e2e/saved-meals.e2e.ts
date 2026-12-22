/**
 * Saved meals: a meal of the day kept under a name on Today, logged again
 * in one tap from the chip row (with Undo), and managed on Foods: rename,
 * take an item out, delete, each with Undo. Today is fixed at 13:00, so
 * Lunch is the meal open whatever the hour the tests run.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { api, signUp } from './helpers'

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const lunchtime = new Date()
lunchtime.setHours(13, 0, 0, 0)
const today = localDay(lunchtime)

/** A food and a quick item in today's lunch. */
async function lunch(page: Page): Promise<number> {
  const { status, body } = await api(page, 'POST', '/foods', {
    name: 'Oats',
    calories_per_100g: 389,
    protein_per_100g: 17,
    carbs_per_100g: 66,
    fat_per_100g: 7,
  })
  expect(status).toBe(201)
  const foodId = (body as { id: number }).id
  expect((await api(page, 'POST', '/entries', { food_id: foodId, eaten_on: today, meal_type: 'lunch', grams: 50 })).status).toBe(201)
  expect(
    (await api(page, 'POST', '/entries/quick', { eaten_on: today, meal_type: 'lunch', calories: 120, name: 'Biscuits' }))
      .status,
  ).toBe(201)
  return foodId
}

async function entryCount(page: Page): Promise<number> {
  const { body } = await api(page, 'GET', `/entries?date=${today}`)
  return (body as unknown[]).length
}

test('Today: save a meal by a name, then log it again in one tap, with Undo', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUp(page)
  await page.clock.setFixedTime(lunchtime)
  await lunch(page)
  await page.reload()

  await page.getByRole('button', { name: 'Save Lunch as a meal' }).click()
  const form = page.getByRole('form', { name: 'Save Lunch as a meal' })
  await expect(form.getByLabel('Name')).toHaveValue('Lunch')
  await form.getByLabel('Name').fill('Usual lunch')
  await form.getByRole('button', { name: 'Save' }).click()

  const toast = page.locator('.toast')
  await expect(toast).toContainText('Saved “Usual lunch”: 2 items')
  await expect(form).toBeHidden()
  // The totals are the API's: Oats 50 g (194.5) and the quick 120
  const chip = page.getByRole('button', { name: /^Log Usual lunch: 2 items, 31[45] kcal$/ })
  await expect(chip).toBeVisible()

  await chip.click()
  await expect(toast).toContainText('Added “Usual lunch” to Lunch: 2 items.')
  await expect.poll(() => entryCount(page)).toBe(4)

  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => entryCount(page)).toBe(2)

  // The same name again: the API's 409, said in the form, which stays
  await page.getByRole('button', { name: 'Save Lunch as a meal' }).click()
  await form.getByLabel('Name').fill('Usual lunch')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByText('You already have a saved meal with this name.')).toBeVisible()
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(form).toBeHidden()
  await page.close()
})

test('Foods: rename, take an item out and delete a saved meal, each with Undo (RO)', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ro-RO', viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await signUp(page)
  const foodId = await lunch(page)
  const created = await api(page, 'POST', '/saved-meals', {
    name: 'Prânz',
    foods: [{ food_id: foodId, grams: 50 }],
    quick_items: [{ name: 'Biscuiți', calories: 120, protein: 0, carbs: 0, fat: 0 }],
  })
  expect(created.status).toBe(201)
  const id = (created.body as { id: number }).id
  const saved = async () => (await api(page, 'GET', `/saved-meals/${id}`)).body as { name: string; items: unknown[] }

  await page.getByRole('navigation').getByRole('button', { name: 'Alimente', exact: true }).click()
  const card = page.getByRole('region', { name: 'Mese salvate' })
  const row = card.getByRole('button', { name: /^Modifică Prânz, 2 alimente/ })
  await row.click()

  // Rename
  await card.getByLabel('Nume').fill('Prânz de luni')
  await card.getByRole('button', { name: 'Salvează' }).click()
  const toast = page.locator('.toast')
  await expect(toast).toContainText('Am redenumit în „Prânz de luni”.')
  await expect.poll(async () => (await saved()).name).toBe('Prânz de luni')
  await expect(card.getByRole('button', { name: /^Modifică Prânz de luni/ })).toBeFocused()
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect.poll(async () => (await saved()).name).toBe('Prânz')

  // Take the quick item out, then put it back
  await card.getByRole('button', { name: /^Modifică Prânz, 2 alimente/ }).click()
  await card.getByRole('button', { name: 'Scoate Biscuiți din Prânz' }).click()
  await expect(toast).toContainText('Am scos Biscuiți din „Prânz”.')
  await expect.poll(async () => (await saved()).items.length).toBe(1)
  // The last item stays: deleting the meal takes it
  await expect(card.getByRole('button', { name: /^Scoate / })).toHaveCount(0)
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect.poll(async () => (await saved()).items.length).toBe(2)

  // Delete (still open after the item went back): the empty state, then
  // Undo makes it again
  await expect(card.getByRole('button', { name: /^Modifică Prânz, 2 alimente/ })).toHaveAttribute('aria-expanded', 'true')
  await card.getByRole('button', { name: 'Șterge masa salvată' }).click()
  await expect(toast).toContainText('Am șters „Prânz”.')
  await expect(card.getByText(/^Nicio masă salvată încă/)).toBeVisible()
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect(card.getByRole('button', { name: /^Modifică Prânz, 2 alimente/ })).toBeVisible()
  await context.close()
})
