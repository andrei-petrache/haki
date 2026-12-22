/**
 * Two tabs of one browser share the login. Logging out in one logs out the
 * other at once, and so does logging in there as someone else: a token
 * lasts days, and a tab left open must not keep the old account's access.
 * A meal queued offline stays on the device for its own account, never
 * lands in the account that logs in next, and goes out, once, when its
 * own account is back.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { api, signUp } from './helpers'

function localDay(): string {
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A login through the API, waiting out Nginx's rate limit. */
async function tokenFor(page: Page, email: string, password: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const response = await page.request.post('/api/auth/login', { data: { email, password } })
    if (response.status() === 429 && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 13_000))
      continue
    }
    expect(response.status()).toBe(200)
    return ((await response.json()) as { access_token: string }).access_token
  }
}

const loggedIn = (page: Page) => page.getByRole('navigation').getByRole('button').first()
const loginForm = (page: Page) => page.getByRole('button', { name: 'Log in', exact: true })
const outbox = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('haki_outbox') ?? '[]') as unknown[])

test('a logout or another account in one tab logs the other out; a queued meal stays its own', async ({ browser }) => {
  test.setTimeout(180_000)
  // Two tabs of one browser: they share localStorage, so the same login
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
  const first = await context.newPage()
  const ana = await signUp(first)
  const second = await context.newPage()
  await second.goto('/')
  await expect(loggedIn(second)).toBeVisible()

  // Offline, the first tab queues a meal for Ana
  await context.setOffline(true)
  await first.getByRole('button', { name: 'Just kcal' }).click()
  const quick = first.getByRole('form', { name: 'Quick add' })
  await quick.getByLabel('What (optional)').fill('Coffee')
  await quick.getByLabel('Calories (kcal)').fill('40')
  await quick.getByRole('button', { name: /^Add/ }).click()
  await expect(first.getByRole('region', { name: 'Waiting for a connection' }).locator('li')).toHaveCount(1)

  // Log out in the second tab: the first shows the login screen too, with
  // no reload and no request (still offline)
  await second.getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(loginForm(second)).toBeVisible()
  await expect(loginForm(first)).toBeVisible()
  await expect(first.getByRole('navigation')).toHaveCount(0)
  expect(await outbox(first)).toHaveLength(1)

  // Back online, Bea signs up in the second tab: Ana's meal stays queued and
  // never lands in Bea's account; the first tab stays logged out
  await context.setOffline(false)
  await signUp(second)
  await expect(loggedIn(second)).toBeVisible()
  await second.waitForTimeout(1000)
  expect((await api(second, 'GET', `/entries?date=${localDay()}`)).body).toEqual([])
  expect(await outbox(second)).toHaveLength(1)
  await expect(loginForm(first)).toBeVisible()

  // Both tabs as Bea; then the second tab switches straight to Ana's
  // login, with no logout between: the first tab logs out, it never goes
  // on as Bea next to Ana's token
  await first.reload()
  await expect(loggedIn(first)).toBeVisible()
  const anaToken = await tokenFor(second, ana.email, ana.password)
  await second.evaluate((value) => localStorage.setItem('haki_token', value), anaToken)
  await expect(loginForm(first)).toBeVisible()

  // Ana back in the first tab: her meal goes out, into her account, once
  await first.reload()
  await expect(loggedIn(first)).toBeVisible()
  await expect(first.locator('.toast')).toContainText('saved (1)')
  expect(await outbox(first)).toHaveLength(0)
  expect((await api(first, 'GET', `/entries?date=${localDay()}`)).body).toHaveLength(1)

  // Log out and straight back in as the same account, both landing before
  // the first tab looks: storage then holds a token of its own account, and
  // only the removal says the session ended. The first tab logs out
  // (a second apart: a token issued in the same second would be the same)
  await second.waitForTimeout(1100)
  const again = await tokenFor(second, ana.email, ana.password)
  expect(again).not.toBe(anaToken)
  await second.evaluate((value) => {
    localStorage.removeItem('haki_token')
    localStorage.setItem('haki_token', value)
  }, again)
  await expect(loginForm(first)).toBeVisible()

  // A new token for the same account (a renewal) changes nothing
  await first.reload()
  await expect(loggedIn(first)).toBeVisible()
  await second.waitForTimeout(1100)
  const renewed = await api(second, 'POST', '/auth/renew')
  expect(renewed.status).toBe(200)
  const fresh = (renewed.body as { access_token: string }).access_token
  expect(fresh).not.toBe(again)
  // Wait for the event itself in the first tab, then for React to act on it.
  // The listener is in place before the change: one added after it would
  // wait forever
  type Heard = { heard: Promise<void> }
  await first.evaluate(() => {
    ;(window as unknown as Heard).heard = new Promise<void>((resolve) =>
      window.addEventListener('storage', (event) => event.key === 'haki_token' && resolve()),
    )
  })
  await second.evaluate((value) => localStorage.setItem('haki_token', value), fresh)
  await first.evaluate(() => (window as unknown as Heard).heard)
  await first.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(loggedIn(first)).toBeVisible()

  // Her meal went out once: nothing was sent again
  await first.reload()
  await expect(loggedIn(first)).toBeVisible()
  expect((await api(first, 'GET', `/entries?date=${localDay()}`)).body).toHaveLength(1)

  await context.close()
})
