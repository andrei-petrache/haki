/**
 * "Log out other devices" in Profile: the password is asked again; a wrong
 * one changes nothing. Then another device (a browser of its own) goes to
 * the login screen at its next call, while this one carries on with its
 * new token, across a reload.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SHOTS, signUp } from './helpers'

/** A login through the API, waiting out Nginx's login budget (5 a minute). */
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

const nav = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name, exact: true })

test('log out other devices: this one stays, the other goes to the login screen', async ({ browser }) => {
  test.setTimeout(120_000)
  const here = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  const account = await signUp(here)
  const before = await here.evaluate(() => localStorage.getItem('haki_token'))

  // Another device: a browser context of its own, logged in to the same account
  const there = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await there.goto('/')
  const theirs = await tokenFor(there, account.email, account.password)
  await there.evaluate((value) => localStorage.setItem('haki_token', value), theirs)
  await there.reload()
  await expect(nav(there, 'Foods')).toBeVisible()

  await nav(here, 'Profile').click()
  await here.getByRole('button', { name: 'Log out other devices' }).click()
  const form = here.getByRole('form', { name: 'Log out other devices' })

  // A wrong password: refused, and both devices stay logged in
  await form.getByLabel('Your password').fill('not-the-password')
  await form.getByRole('button', { name: 'Log out the others' }).click()
  await expect(form).toContainText('The password is wrong.')
  expect(await here.evaluate(() => localStorage.getItem('haki_token'))).toBe(before)
  await here.screenshot({ path: `${SHOTS}/87-logout-others-phone.png`, fullPage: true })

  await form.getByLabel('Your password').fill(account.password)
  await form.getByRole('button', { name: 'Log out the others' }).click()
  await expect(here.getByRole('status')).toContainText('Your other devices are logged out.')
  await expect(form).toHaveCount(0)
  const after = await here.evaluate(() => localStorage.getItem('haki_token'))
  expect(after).not.toBe(before)

  // The other device's next call is refused: the login screen
  await nav(there, 'Foods').click()
  await expect(there.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  expect(await there.evaluate(() => localStorage.getItem('haki_token'))).toBeNull()

  // This one carries on with the new token, across a reload
  await here.reload()
  await expect(nav(here, 'Foods')).toBeVisible()
  await nav(here, 'Foods').click()
  await expect(here.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0)
  const me = (value: string | null) =>
    here.request.get('/api/auth/me', { headers: { Authorization: `Bearer ${value}` } })
  expect((await me(before)).status()).toBe(401)
  expect((await me(theirs)).status()).toBe(401)
  expect((await me(after)).status()).toBe(200)

  await there.close()
  await here.close()
})
