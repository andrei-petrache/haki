/**
 * Session renewal (#326): the app swaps its token for a fresh one at
 * start, in the background, so a session lasts while it is used. A failed
 * renewal changes nothing and logs no one out; a refused one (401) is the
 * login screen. A tab still on an old token, refused, sends again with the
 * newer token another tab stored, so a meal logged there is not lost.
 */
import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let context: BrowserContext
let page: Page

const stored = () => page.evaluate(() => localStorage.getItem('haki_token'))
const loggedIn = () => page.getByRole('navigation').getByRole('button').first()

function localDay(): string {
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
  page = await context.newPage()
  await signUp(page)
})

test.afterAll(async () => {
  await context.close()
})

test('at start the token is renewed, and the app carries on', async () => {
  const before = await stored()
  // A token issued in the same second as the login would be the same
  await page.waitForTimeout(1100)
  const renewal = page.waitForResponse((r) => r.url().endsWith('/api/auth/renew'))

  await page.reload()

  expect((await renewal).status()).toBe(200)
  await expect.poll(stored).not.toBe(before)
  await expect(loggedIn()).toBeVisible()
  expect((await api(page, 'GET', '/auth/me')).status).toBe(200)
})

test('a renewal that fails keeps the token and logs no one out', async () => {
  for (const fail of ['503', 'abort']) {
    const before = await stored()
    await page.route('**/api/auth/renew', (route) =>
      fail === 'abort' ? route.abort('internetdisconnected') : route.fulfill({ status: 503, body: '' }),
    )
    const tried = page.waitForRequest((r) => r.url().endsWith('/api/auth/renew'))

    await page.reload()
    await tried

    await expect(loggedIn()).toBeVisible()
    await page.waitForTimeout(300)
    expect(await stored()).toBe(before)
    await expect(loggedIn()).toBeVisible()
    await page.unroute('**/api/auth/renew')
  }
})

test("a tab on an old token sends a refused meal again with the stored one, and it is saved once", async () => {
  const old = await stored()
  // Another tab renewed meanwhile: storage holds a newer token this tab
  // does not know of (no event in the tab that writes)
  await page.waitForTimeout(1100)
  const renewed = await api(page, 'POST', '/auth/renew')
  const fresh = (renewed.body as { access_token: string }).access_token
  expect(fresh).not.toBe(old)
  await page.evaluate((value) => localStorage.setItem('haki_token', value), fresh)
  // The server refuses this tab's old token, as once it expired
  const sentWith: string[] = []
  await page.route('**/api/entries/quick', async (route) => {
    const auth = route.request().headers()['authorization'] ?? ''
    sentWith.push(auth)
    if (auth === `Bearer ${old}`) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"expired"}' })
    return route.continue()
  })

  await page.getByRole('button', { name: 'Just kcal' }).click()
  const quick = page.getByRole('form', { name: 'Quick add' })
  await quick.getByLabel('What (optional)').fill('Espresso')
  await quick.getByLabel('Calories (kcal)').fill('5')
  await quick.getByRole('button', { name: /^Add/ }).click()

  await expect
    .poll(async () => ((await api(page, 'GET', `/entries?date=${localDay()}`)).body as unknown[]).length)
    .toBe(1)
  expect(sentWith).toEqual([`Bearer ${old}`, `Bearer ${fresh}`])
  await expect(loggedIn()).toBeVisible()
  await expect(page.getByText('Espresso').first()).toBeVisible()
  await page.unroute('**/api/entries/quick')
})

test('a renewal refused (401) is the login screen', async () => {
  await page.route('**/api/auth/renew', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"expired"}' }),
  )

  await page.reload()

  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible()
  expect(await stored()).toBeNull()
  await page.unroute('**/api/auth/renew')
})
