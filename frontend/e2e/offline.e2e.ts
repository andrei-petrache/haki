/**
 * Offline logging on a 390 px phone: with no connection, a one-tap chip
 * and a quick entry wait on the device ("Waiting for a connection"), and
 * go by themselves once the connection is back, each saved once.
 * An answer lost after the server saved is resent under the same
 * Idempotency-Key and the meal stays logged once.
 */
import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page

function localDay(): string {
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  page = await context.newPage()
  await signUp(page)
  const food = await api(page, 'POST', '/foods', {
    name: 'Oats',
    calories_per_100g: 379,
    protein_per_100g: 13,
    carbs_per_100g: 68,
    fat_per_100g: 7,
  })
  // Logged once, yesterday: a recent chip with 60 g
  const yesterday = new Date(Date.now() - 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`
  await api(page, 'POST', '/entries', { food_id: (food.body as { id: number }).id, eaten_on: day, meal_type: 'breakfast', grams: 60 })
  await page.reload()
})

test.afterAll(async () => {
  await context.close()
})

async function todayEntries(): Promise<number> {
  const { body } = await api(page, 'GET', `/entries?date=${localDay()}`)
  return (body as unknown[]).length
}

test('with no connection, a chip and a quick entry wait on the device', async () => {
  const chip = page.getByRole('group', { name: 'Recent foods' }).getByRole('button', { name: /Oats/ })
  await expect(chip).toBeVisible()
  await context.setOffline(true)

  await chip.click()
  await expect(page.locator('.toast')).toContainText('No connection: Oats is saved on this device')

  await page.getByRole('button', { name: 'Just kcal' }).click()
  const quick = page.getByRole('form', { name: 'Quick add' })
  await quick.getByLabel('What (optional)').fill('Coffee')
  await quick.getByLabel('Calories (kcal)').fill('40')
  await quick.getByRole('button', { name: /^Add/ }).click()

  const pending = page.getByRole('region', { name: 'Waiting for a connection' })
  await expect(pending.locator('li')).toHaveCount(2)
  await expect(pending).toContainText('Oats')
  await expect(pending).toContainText('60 g')
  await expect(pending).toContainText('Coffee')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('haki_outbox') ?? '[]').length)).toBe(2)
  await page.screenshot({ path: `${SHOTS}/55-offline-pending-phone.png`, fullPage: true })
})

test('back online, both go by themselves, each once', async () => {
  await context.setOffline(false)
  await expect(page.locator('.toast')).toContainText('Back online: what you logged offline is saved (2).')
  await expect(page.getByRole('region', { name: 'Waiting for a connection' })).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('haki_outbox') ?? '[]').length)).toBe(0)
  expect(await todayEntries()).toBe(2)

  // A reload sends nothing again
  await page.reload()
  await expect(page.getByRole('navigation').getByRole('button').first()).toBeVisible()
  await page.waitForTimeout(500)
  expect(await todayEntries()).toBe(2)
})

test('an answer lost after the server saved: queued, resent under the same key, saved once', async () => {
  const before = await todayEntries()
  // The request reaches the server and is saved; its answer never arrives
  let reachedServer = 0
  await page.route('**/api/entries', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    reachedServer += 1
    await route.abort('connectionreset')
  })
  const chip = page.getByRole('group', { name: 'Recent foods' }).getByRole('button', { name: /Oats/ })
  await chip.click()
  await expect(page.locator('.toast')).toContainText('No connection: Oats is saved on this device')
  expect(reachedServer).toBe(1)
  expect(await todayEntries()).toBe(before + 1)
  const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('haki_outbox') ?? '[]') as { key: string }[])
  expect(queued).toHaveLength(1)
  await page.unroute('**/api/entries')

  // Today sends the queue on opening: the server knows the key and returns
  // the entry it made (200, the same id) instead of a second one
  const replay = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/entries') &&
      response.request().method() === 'POST' &&
      response.request().headers()['idempotency-key'] === queued[0].key,
  )
  await page.reload()
  expect((await replay).status()).toBe(200)
  await expect(page.locator('.toast')).toContainText('Back online: what you logged offline is saved (1).')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('haki_outbox') ?? '[]').length)).toBe(0)
  expect(await todayEntries()).toBe(before + 1)
})

test('a meal the server refuses stays on screen, across loads and a reload, until dismissed', async () => {
  const before = await todayEntries()
  await context.setOffline(true)
  for (const [name, kcal] of [['Tea', '30'], ['Broken', '50']]) {
    // The form stays open after an Add, for the next one
    const quick = page.getByRole('form', { name: 'Quick add' })
    if (!(await quick.isVisible())) await page.getByRole('button', { name: 'Just kcal' }).click()
    await quick.getByLabel('What (optional)').fill(name)
    await quick.getByLabel('Calories (kcal)').fill(kcal)
    await quick.getByRole('button', { name: /^Add/ }).click()
    await expect(page.locator('.toast')).toContainText(`No connection: ${name} is saved on this device`)
  }

  // The server refuses one of them (422); the other is saved, and the day
  // reloads after it, which used to clear the message
  const dayReloaded = page.waitForResponse(
    (response) => response.url().includes('/api/entries?date=') && response.request().method() === 'GET',
  )
  try {
    await page.route('**/api/entries/quick', async (route) => {
      const body = route.request().postDataJSON() as { name?: string } | null
      if (route.request().method() === 'POST' && body?.name === 'Broken') {
        return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ detail: 'Not a real meal' }) })
      }
      return route.continue()
    })
    await context.setOffline(false)
    await expect(page.locator('.toast')).toContainText('Back online: what you logged offline is saved (1).')
    const refused = page.locator('.refused')
    await expect(refused).toContainText('Not saved: Broken (Not a real meal).')
    await expect.poll(todayEntries).toBe(before + 1)
    // The day's reload after the sent one has answered, and the message stays
    await dayReloaded
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(refused).toContainText('Not saved: Broken (Not a real meal).')
    await page.screenshot({ path: `${SHOTS}/56-offline-refused-phone.png`, fullPage: true })

    // A reload keeps it, and sends nothing again
    await page.reload()
    await expect(refused).toContainText('Not saved: Broken')
    expect(await todayEntries()).toBe(before + 1)

    await refused.getByRole('button', { name: 'Dismiss: Broken not saved' }).click()
    await expect(refused.locator('li')).toHaveCount(0)
    await expect(refused).toBeFocused()
    await page.reload()
    await expect(page.getByRole('navigation').getByRole('button').first()).toBeVisible()
    await expect(page.locator('.refused li')).toHaveCount(0)
  } finally {
    await page.unroute('**/api/entries/quick')
  }
})
