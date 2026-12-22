/**
 * Profile and the way in, in the new look: sign-up says how long a
 * password must be before the first try; on a computer the login is a
 * narrow column and Profile two (who you are and your target, then the
 * settings); on a 320 px phone in Romanian one column, nothing sideways.
 */
import { expect, test } from '@playwright/test'
import { SHOTS, signUp } from './helpers'

test('sign-up: the password length said up front, in a narrow column', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto('/')
  await page.getByRole('button', { name: 'New here? Create an account' }).click()
  const password = page.getByLabel('Password')
  await expect(password).toHaveAccessibleDescription('At least 8 characters.')
  const box = await page.locator('main.auth-screen').boundingBox()
  expect(box!.width).toBeLessThanOrEqual(28 * 16)
  await page.screenshot({ path: `${SHOTS}/96-signup-desktop.png` })

  // Logging in needs no such hint
  await page.getByRole('button', { name: 'Already have an account? Log in' }).click()
  await expect(page.getByText('At least 8 characters.')).toHaveCount(0)
  await page.close()
})

test('Profile on a computer: two columns, the settings on the right', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await signUp(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Profile', exact: true }).click()
  const account = page.locator('.profile .card.hero')
  const preferences = page.locator('.profile .card', { has: page.getByRole('heading', { name: 'Preferences' }) })
  await expect(account).toBeVisible()
  const [left, right] = await Promise.all([account.boundingBox(), preferences.boundingBox()])
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 1)
  // Level with each other at the top
  expect(Math.abs(right!.y - left!.y)).toBeLessThan(2)
  await expect(page.getByRole('region', { name: 'Security and your data' })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/97-profile-desktop.png` })
  await page.close()
})

test('Profile on a 320 px phone in Romanian: one column, nothing sideways', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ro-RO', viewport: { width: 320, height: 700 } })
  const page = await context.newPage()
  await signUp(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Profil', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Securitate și datele tale' })).toBeVisible()
  const [account, preferences] = await Promise.all([
    page.locator('.profile .card.hero').boundingBox(),
    page.locator('.profile .card', { has: page.getByRole('heading', { name: 'Preferințe' }) }).boundingBox(),
  ])
  expect(preferences!.y).toBeGreaterThan(account!.y + account!.height - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: `${SHOTS}/98-profile-ro-320.png`, fullPage: true })
  await context.close()
})
