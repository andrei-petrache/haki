/**
 * The language, end to end: a Romanian browser gets Romanian, a choice in
 * Profile wins over the browser and lasts across a reload. Short on
 * purpose; the other files run in English (see playwright.config.ts).
 */
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { api, deleteEverything, openTraining } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function tab(name: string): Locator {
  return page.locator('nav.tabs').getByRole('button', { name, exact: true })
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ locale: 'ro-RO' })
})

test.afterAll(async () => {
  await deleteEverything(page)
  await page.close()
})

test('a Romanian browser gets the app in Romanian, signing up included', async () => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ro')
  await expect(page.getByRole('heading', { name: 'Bine ai revenit' })).toBeVisible()

  await page.getByRole('button', { name: 'Ești nou? Fă-ți un cont' }).click()
  await page.getByLabel('Email').fill(`e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`)
  await page.getByLabel('Parolă').fill(randomBytes(16).toString('hex'))
  // Through the form, so no waiting in the helper: Nginx allows 5 sign-ups
  // and logins a minute per address, and earlier files may have used them.
  // On 429 the form says so; wait as postAuth does, then submit again. If
  // the sign-up went through and only its login was refused, the form has
  // turned into a login form: the same submit button logs in.
  const loggedIn = page.getByRole('button', { name: 'Ieși' })
  const limited = page.locator('form .error', { hasText: 'Prea multe încercări' })
  for (let attempt = 0; ; attempt++) {
    await page.locator('form button[type="submit"]').click()
    await expect(loggedIn.or(limited)).toBeVisible()
    if ((await loggedIn.isVisible()) || attempt === 5) break
    await page.waitForTimeout(13_000)
  }

  await expect(loggedIn).toBeVisible()
  // A new account gets the setup first, in Romanian too; skipped here
  const setup = page.locator('section.onboarding')
  await expect(setup).toContainText('Pasul 1 din 4')
  await setup.getByRole('button', { name: 'Sari peste configurare' }).click()
  await expect(setup).toHaveCount(0)
  for (const name of ['Azi', 'Antrenament', 'Nutriție', 'Progres', 'Profil']) {
    await expect(tab(name)).toBeVisible()
  }
})

test('a form\'s own errors are in Romanian too', async () => {
  await openTraining(page, 'Antrenamente')
  await page.getByRole('button', { name: 'Antrenament nou' }).click()
  await page.getByRole('button', { name: 'Salvează' }).click()
  await expect(page.getByText('Alege un exercițiu', { exact: true })).toBeVisible()
  await expect(page.getByText('Scrie repetările')).toBeVisible()
  await page.getByRole('button', { name: 'Renunță' }).click()
})

test('choosing English in Profile wins over the browser, across a reload', async () => {
  await tab('Profil').click()
  await expect(page.getByLabel('Limba')).toHaveValue('auto')

  await page.getByLabel('Limba').selectOption('en')

  await expect(tab('Today')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.reload()
  await expect(tab('Today')).toBeVisible()
  await tab('Profile').click()
  await expect(page.getByLabel('Language')).toHaveValue('en')
  const { body } = await api(page, 'GET', '/auth/me')
  expect((body as { language: string | null }).language).toBe('en')
})

test("the account's language follows to a device that has none", async () => {
  // A new device: nothing kept in this browser, and it prefers Romanian
  await page.evaluate(() => localStorage.removeItem('haki_locale'))
  await page.reload()

  await expect(tab('Today')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await tab('Profile').click()
  await expect(page.getByLabel('Language')).toHaveValue('en')
})

test('going back to the browser language gives Romanian again', async () => {
  await page.getByLabel('Language').selectOption('auto')

  await expect(tab('Azi')).toBeVisible()
  await expect(page.getByLabel('Limba').locator('option[value="auto"]')).toHaveText(
    'Ca în browser (Română)',
  )
  // Following the browser keeps no language with the account
  await expect
    .poll(async () => ((await api(page, 'GET', '/auth/me')).body as { language: string | null }).language)
    .toBeNull()
})
