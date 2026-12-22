/**
 * Onboarding on a 390 px phone: signing up leads to four short steps
 * (units, a daily target, a first food, a first set) and then Today, well
 * under a minute; an existing account never sees them.
 */
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

test.afterAll(async () => {
  await page?.close()
})

/**
 * Sign up through the form, waiting out Nginx's budget (5 sign-ups and
 * logins a minute per address, which earlier files may have used): on 429
 * the form says so; wait, then submit again. A sign-up that went through
 * with only its login refused turns the form into a login: the same submit
 * logs in, and the setup still follows.
 */
async function signUpThroughForm(target: Page, email: string, password: string) {
  await target.goto('/')
  await target.getByRole('button', { name: 'New here? Create an account' }).click()
  await target.getByLabel('Email').fill(email)
  await target.getByLabel('Password').fill(password)
  const setup = target.locator('section.onboarding')
  const limited = target.locator('form .error', { hasText: 'Too many attempts' })
  for (let attempt = 0; ; attempt++) {
    await target.locator('form button[type="submit"]').click()
    await expect(setup.or(limited)).toBeVisible()
    if ((await setup.isVisible()) || attempt === 5) break
    await target.waitForTimeout(13_000)
  }
}

const newEmail = () => `e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`

test('a new account: units, target, a food and a first set, then Today, in under a minute', async ({ browser }) => {
  // Waiting out the rate limit may take a minute of its own
  test.slow()
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUpThroughForm(page, newEmail(), randomBytes(12).toString('hex'))
  // Timed from the first step: waiting out the rate limit is not the user's
  const started = Date.now()

  const setup = page.locator('section.onboarding')
  await expect(setup).toContainText('Step 1 of 4')
  // No tabs during the setup: they would lead nowhere yet
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await setup.getByRole('button', { name: 'Pounds (lb)' }).click()
  await setup.getByRole('button', { name: 'Next' }).click()

  await expect(setup).toContainText('Step 2 of 4')
  // Focus moves to the new step's title, so it is what is read next
  await expect(setup.getByRole('heading', { name: 'How many kcal a day?' })).toBeFocused()
  const pick = setup.getByRole('button', { name: '2200 kcal' })
  expect((await pick.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: `${SHOTS}/79-onboarding-target-phone.png`, fullPage: true })
  // A reload carries on where it was, with the unit chosen
  await page.reload()
  await expect(setup).toContainText('Step 2 of 4')
  await pick.click()

  await expect(setup).toContainText('Step 3 of 4')
  await setup.getByLabel('Search the catalog').fill('oats')
  await setup.getByRole('button', { name: /^Add Oats/ }).first().click()
  await expect(setup.getByRole('status')).toContainText('to your foods')
  await setup.getByRole('button', { name: 'Next' }).click()

  await expect(setup).toContainText('Step 4 of 4')
  await setup.getByRole('button', { name: 'From the catalog' }).click()
  await setup.getByLabel('Search the catalog').fill('bench press')
  await setup.locator('.catalog-panel li, .catalog-inline li').first().getByRole('button').first().click()
  await setup.getByLabel('Reps').fill('5')
  await setup.getByLabel('Weight (lb)').fill('135')
  await page.screenshot({ path: `${SHOTS}/80-onboarding-set-phone.png`, fullPage: true })
  await setup.getByRole('button', { name: 'Log it and finish' }).click()

  // Today, with the chosen target; everything saved
  await expect(setup).toHaveCount(0)
  await expect(page.getByPlaceholder('Search a food')).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(5)
  expect(Date.now() - started).toBeLessThan(60_000)
  const me = (await api(page, 'GET', '/auth/me')).body as { daily_calorie_target: number }
  expect(me.daily_calorie_target).toBe(2200)
  expect(((await api(page, 'GET', '/foods')).body as unknown[]).length).toBe(1)
  const workouts = (await api(page, 'GET', '/workouts')).body as { id: number }[]
  expect(workouts).toHaveLength(1)
  const workout = (await api(page, 'GET', `/workouts/${workouts[0].id}`)).body as {
    exercises: { sets: { reps: number; weight_kg: number }[] }[]
  }
  expect(workout.exercises[0].sets[0].reps).toBe(5)
  expect(workout.exercises[0].sets[0].weight_kg).toBeCloseTo(61.235, 2)
  expect(await page.evaluate(() => localStorage.getItem('haki_weight_unit'))).toBe('lb')

  // A reload does not bring the setup back
  await page.reload()
  await expect(page.getByPlaceholder('Search a food')).toBeVisible()
  await expect(page.locator('section.onboarding')).toHaveCount(0)
})

test('logging out during the setup: back in, the account goes straight to Today', async ({ browser }) => {
  test.slow()
  const fresh = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  const email = newEmail()
  const password = randomBytes(12).toString('hex')
  await signUpThroughForm(fresh, email, password)
  await expect(fresh.locator('section.onboarding')).toContainText('Step 1 of 4')

  // On a phone Log out lives in Profile, out of reach now: the header has it
  await fresh.getByRole('button', { name: 'Log out', exact: true }).click()
  await fresh.getByLabel('Email').fill(email)
  await fresh.getByLabel('Password').fill(password)
  const loggedIn = fresh.getByPlaceholder('Search a food')
  const limited = fresh.locator('form .error', { hasText: 'Too many attempts' })
  for (let attempt = 0; ; attempt++) {
    await fresh.getByRole('button', { name: 'Log in', exact: true }).click()
    await expect(loggedIn.or(limited)).toBeVisible()
    if ((await loggedIn.isVisible()) || attempt === 5) break
    await fresh.waitForTimeout(13_000)
  }

  await expect(fresh.getByPlaceholder('Search a food')).toBeVisible()
  await expect(fresh.locator('section.onboarding')).toHaveCount(0)
  await fresh.close()
})

test('an existing account goes straight to Today', async ({ browser }) => {
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(other)
  await expect(other.getByPlaceholder('Search a food')).toBeVisible()
  await expect(other.locator('section.onboarding')).toHaveCount(0)
  await other.close()
})
