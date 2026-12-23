/**
 * Saved meals: a meal of the day kept under a name on Today, logged again
 * in one tap from the chip row (with Undo), and managed on Foods: rename,
 * take an item out, delete, each with Undo. Today is fixed at 13:00, so
 * Lunch is the meal open whatever the hour the tests run.
 */
import { expect, test } from '@playwright/test'
import type { Page, Request } from '@playwright/test'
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

  const opener = page.getByRole('button', { name: 'Save as meal: Lunch' })
  await opener.click()
  const form = page.getByRole('form', { name: 'Save Lunch as a meal' })
  await expect(form.getByLabel('Name')).toHaveValue('Lunch')
  await form.getByLabel('Name').fill('Usual lunch')
  await form.getByRole('button', { name: 'Save' }).click()

  const toast = page.locator('.toast')
  await expect(toast).toContainText('Saved “Usual lunch”: 2 items')
  await expect(form).toBeHidden()
  await expect(opener).toBeFocused()
  // The totals are the API's: Oats 50 g (194.5) and the quick 120. The
  // accessible name starts with what the chip shows
  const chip = page.getByRole('button', { name: /^Usual lunch 31[45] kcal, log 2 items$/ })
  await expect(chip).toBeVisible()

  await chip.click()
  await expect(toast).toContainText('Added “Usual lunch” to Lunch: 2 items.')
  await expect.poll(() => entryCount(page)).toBe(4)

  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => entryCount(page)).toBe(2)

  // The same name again: the API's 409, said in the form, which stays
  await opener.click()
  await form.getByLabel('Name').fill('Usual lunch')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByText('You already have a saved meal with this name.')).toBeVisible()
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(form).toBeHidden()
  await expect(opener).toBeFocused()
  await page.close()
})

test('Today: an answer lost after the meal was logged, a tap again: logged once', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUp(page)
  await page.clock.setFixedTime(lunchtime)
  const foodId = await lunch(page)
  expect(
    (
      await api(page, 'POST', '/saved-meals', {
        name: 'Oats again',
        foods: [{ food_id: foodId, grams: 50 }],
        quick_items: [{ name: 'Biscuits', calories: 120, protein: 0, carbs: 0, fat: 0 }],
      })
    ).status,
  ).toBe(201)
  await page.reload()
  const keys: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/log')) keys.push(request.headers()['idempotency-key'] ?? '')
  })
  // The first time the server logs it, and the answer never arrives
  let lost = false
  await page.route('**/api/saved-meals/*/log', async (route) => {
    if (lost) return route.continue()
    lost = true
    await route.fetch()
    await route.abort('failed')
  })

  const chip = page.getByRole('button', { name: /^Oats again / })
  await chip.click()
  await expect(page.getByText('Cannot reach the server', { exact: false })).toBeVisible()
  await expect.poll(() => entryCount(page)).toBe(4)
  await chip.click()

  await expect(page.locator('.toast')).toContainText('Added “Oats again” to Lunch: 2 items.')
  expect(await entryCount(page)).toBe(4)
  expect(keys).toHaveLength(2)
  expect(keys[0]).not.toBe('')
  expect(keys[1]).toBe(keys[0])
  await page.close()
})

test('Today: an answer lost, then the day seen again: the next tap is a second helping', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUp(page)
  await page.clock.setFixedTime(lunchtime)
  const foodId = await lunch(page)
  expect(
    (
      await api(page, 'POST', '/saved-meals', {
        name: 'Oats again',
        foods: [{ food_id: foodId, grams: 50 }],
        quick_items: [{ name: 'Biscuits', calories: 120, protein: 0, carbs: 0, fat: 0 }],
      })
    ).status,
  ).toBe(201)
  await page.reload()
  let lost = false
  await page.route('**/api/saved-meals/*/log', async (route) => {
    if (lost) return route.continue()
    lost = true
    await route.fetch()
    await route.abort('failed')
  })

  const chip = page.getByRole('button', { name: /^Oats again / })
  await chip.click()
  await expect(page.getByText('Cannot reach the server', { exact: false })).toBeVisible()
  await expect.poll(() => entryCount(page)).toBe(4)
  // Another food logged: the day loads again and shows the meal's entries
  const dayRead = page.waitForResponse(
    (response) => response.url().includes('/api/entries?date=') && response.request().method() === 'GET' && response.ok(),
  )
  await page.getByRole('button', { name: /^Log Oats, / }).click()
  await dayRead
  await expect.poll(() => entryCount(page)).toBe(5)
  // A tap now is on purpose: a second helping, not the lost request again
  await chip.click()

  await expect(page.locator('.toast')).toContainText('Added “Oats again” to Lunch: 2 items.')
  await expect.poll(() => entryCount(page)).toBe(7)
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
    quick_items: [
      { name: 'Biscuiți', calories: 120, protein: 0, carbs: 0, fat: 0 },
      { name: 'Ceai', calories: 2, protein: 0, carbs: 0, fat: 0 },
    ],
  })
  expect(created.status).toBe(201)
  const id = (created.body as { id: number }).id
  const saved = async () =>
    (await api(page, 'GET', `/saved-meals/${id}`)).body as { name: string; items: { food_name: string }[] }
  // While `hold` is set, a list read takes the list as it is at once and
  // answers only on release: an old list arriving after a change
  let hold: Promise<void> | null = null
  let release = () => {}
  await page.route('**/api/saved-meals', async (route) => {
    if (route.request().method() !== 'GET' || hold === null) return route.continue()
    const response = await route.fetch()
    await hold
    await route.fulfill({ response })
  })
  const isRead = (request: Request) => request.method() === 'GET' && request.url().endsWith('/api/saved-meals')

  await page.locator('nav.tabs').getByRole('button', { name: 'Nutriție', exact: true }).click()
  await page.locator('.sub-tabs').getByRole('button', { name: 'Mese salvate' }).click()
  const card = page.getByRole('region', { name: 'Mese salvate' })
  const row = (name: string, count: string) => card.getByRole('button', { name: new RegExp(`^${name} ${count}`) })
  await row('Prânz', '3 alimente').click()

  // Rename: focus back on its row, which has the new name
  await card.getByLabel('Nume').fill('Prânz de luni')
  await card.getByRole('button', { name: 'Salvează' }).click()
  const toast = page.locator('.toast')
  await expect(toast).toContainText('Am redenumit în „Prânz de luni”.')
  await expect.poll(async () => (await saved()).name).toBe('Prânz de luni')
  await expect(row('Prânz de luni', '3 alimente')).toBeFocused()
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect.poll(async () => (await saved()).name).toBe('Prânz')

  // Two items out, one after the other: the second does not bring the first
  // back, even when a list read (after a star) answers late with the old meal
  await row('Prânz', '3 alimente').click()
  hold = new Promise((done) => {
    release = done
  })
  const late = page.waitForRequest(isRead)
  const view = (name: string) => page.locator('.sub-tabs').getByRole('button', { name })
  await view('Alimentele tale').click()
  await page.getByRole('button', { name: 'Favorit: Oats', exact: true }).click()
  const lateRead = await late
  await view('Mese salvate').click()
  await card.getByRole('button', { name: 'Scoate Biscuiți din Prânz' }).click()
  await expect(toast).toContainText('Am scos Biscuiți din „Prânz”.')
  const again = page.waitForRequest((request) => isRead(request) && request !== lateRead)
  hold = null
  release()
  // The old answer is not shown: the list is read again
  await again
  await expect(row('Prânz', '2 alimente')).toBeFocused()
  await card.getByRole('button', { name: 'Scoate Ceai din Prânz' }).click()
  await expect(toast).toContainText('Am scos Ceai din „Prânz”.')
  await expect.poll(async () => (await saved()).items.map((item) => item.food_name)).toEqual(['Oats'])
  // The last item stays: deleting the meal takes it
  await expect(card.getByRole('button', { name: /^Scoate / })).toHaveCount(0)
  // Undo puts back the last change only
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect.poll(async () => (await saved()).items.length).toBe(2)

  // Delete: the empty state, then Undo makes it again
  await expect(row('Prânz', '2 alimente')).toHaveAttribute('aria-expanded', 'true')
  await card.getByRole('button', { name: 'Șterge masa salvată' }).click()
  await expect(toast).toContainText('Am șters „Prânz”.')
  await expect(card.getByText(/^Nicio masă salvată încă/)).toBeVisible()
  await toast.getByRole('button', { name: 'Anulează' }).click()
  await expect(row('Prânz', '2 alimente')).toBeVisible()

  // A food waiting to be deleted, then taken out of a meal: the deletion
  // goes, so no Undo is offered that would put it back. Not Oats: a food in
  // the log has no Delete
  const honey = await api(page, 'POST', '/foods', {
    name: 'Miere',
    calories_per_100g: 304,
    protein_per_100g: 0.3,
    carbs_per_100g: 82,
    fat_per_100g: 0,
  })
  expect(honey.status).toBe(201)
  const snack = await api(page, 'POST', '/saved-meals', {
    name: 'Gustare',
    foods: [{ food_id: (honey.body as { id: number }).id, grams: 20 }],
    quick_items: [{ name: 'Ceai', calories: 2, protein: 0, carbs: 0, fat: 0 }],
  })
  expect(snack.status).toBe(201)
  await page.reload()
  await page.locator('nav.tabs').getByRole('button', { name: 'Nutriție', exact: true }).click()
  await page.locator('.sub-tabs').getByRole('button', { name: 'Mese salvate' }).click()
  await page.locator('.food-list li', { hasText: 'Miere' }).locator('button.food-open').click()
  await page.getByRole('button', { name: 'Șterge', exact: true }).click()
  await expect(toast).toContainText('Am șters Miere.')
  await row('Gustare', '2 alimente').click()
  await card.getByRole('button', { name: 'Scoate Miere din Gustare' }).click()
  await expect(toast).toContainText('Am scos Miere din „Gustare”.')
  await expect(toast.getByRole('button', { name: 'Anulează' })).toHaveCount(0)
  await expect
    .poll(async () => ((await api(page, 'GET', '/foods')).body as { name: string }[]).map((food) => food.name))
    .not.toContain('Miere')
  await context.close()
})
