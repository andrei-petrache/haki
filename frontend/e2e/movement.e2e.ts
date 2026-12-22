/**
 * The drawn movement of an exercise: offered only where a drawing fits,
 * opened in place in a saved workout, moving, stopped with Pause, and still
 * with reduced motion.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SHOTS, api, deleteEverything, signUp } from './helpers'

let page: Page

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  const ids: number[] = []
  for (const name of ['Barbell Squat', 'Wide-Grip Barbell Curl']) {
    const { status, body } = await api(page, 'POST', '/exercises', { name })
    expect(status).toBe(201)
    ids.push((body as { id: number }).id)
  }
  const { status } = await api(page, 'POST', '/workouts', {
    performed_on: '2026-01-05',
    note: null,
    exercises: ids.map((exercise_id) => ({ exercise_id, sets: [{ reps: 5, weight_kg: 60 }] })),
  })
  expect(status).toBe(201)
})

test.afterAll(async () => {
  await deleteEverything(page)
  await page.close()
})

const figure = () => page.getByRole('img', { name: 'Barbell Squat, the movement drawn from the side' })

async function openWorkout() {
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Workouts' }).click()
  await page.locator('.workout-card').first().click()
}

test('opens in place, moves, and stops', async () => {
  await openWorkout()
  // A near variant has no drawing of its own, so it offers none
  await expect(page.getByRole('button', { name: /^See the movement/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'See the movement: Barbell Squat' }).click()
  await expect(figure()).toBeVisible()
  await expect(page.getByText('Common mistake')).toBeVisible()

  const first = await figure().innerHTML()
  await expect.poll(() => figure().innerHTML()).not.toBe(first)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const still = await figure().innerHTML()
  await page.waitForTimeout(300)
  expect(await figure().innerHTML()).toBe(still)

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/90-movement-phone.png` })
  await page.getByRole('button', { name: 'Hide the movement: Barbell Squat' }).click()
  await expect(figure()).toHaveCount(0)
})

test('waits to be asked with reduced motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openWorkout()
  await page.getByRole('button', { name: 'See the movement: Barbell Squat' }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(figure().locator('path').first()).toBeAttached()
  await page.emulateMedia({ reducedMotion: null })
})

test('no signal: the workout stays, and the next opening tries again', async () => {
  await openWorkout()
  // The built file and, on the dev server, the source
  const drawings = /MovementPanel/
  await page.route(drawings, (route) => route.abort())
  await page.getByRole('button', { name: 'See the movement: Barbell Squat' }).click()
  await expect(page.getByText('The drawing did not load.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide the movement: Barbell Squat' })).toBeVisible()
  await page.unroute(drawings)

  await page.getByRole('button', { name: 'Hide the movement: Barbell Squat' }).click()
  await page.getByRole('button', { name: 'See the movement: Barbell Squat' }).click()
  await expect(figure()).toBeVisible()
})
