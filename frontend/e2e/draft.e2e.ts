/**
 * A workout being typed survives leaving it: another tab, a reload. It
 * stays on the device until Save or Discard, which both clear it.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { api, chooseExercise, openTraining, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function tab(name: string): Locator {
  return page.locator('nav.tabs').getByRole('button', { name, exact: true })
}

function firstRow(): Locator {
  return page.locator('fieldset.exercise-block').first().locator('.set-row').first()
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  expect((await api(page, 'POST', '/exercises', { name: 'E2E Squat' })).status).toBe(201)
  await page.reload()
})

test.afterAll(async () => {
  await page.close()
})

test('a set typed, then another tab and a reload: the workout is still there', async () => {
  await openTraining(page, 'Workouts')
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(page.locator('fieldset.exercise-block').first(), 'E2E Squat')
  await firstRow().getByLabel('Weight (kg)', { exact: true }).fill('100')
  await firstRow().getByLabel('Reps', { exact: true }).fill('5')
  await page.getByRole('button', { name: 'Set 1 done' }).click()
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()

  await tab('Today').click()
  // Straight back to the workout under way
  await tab('Training').click()

  await expect(firstRow().getByLabel('Weight (kg)', { exact: true })).toHaveValue('100')
  await expect(page.getByRole('button', { name: 'Set 1 of exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await tab('Training').click()
  await expect(firstRow().getByLabel('Reps', { exact: true })).toHaveValue('5')
  await expect(page.locator('.exercise-chosen')).toContainText('E2E Squat')
})

test('pounds chosen meanwhile: the weight is converted, not misread', async () => {
  await tab('Profile').click()
  await page.getByLabel('Weights in').selectOption('lb')
  await tab('Training').click()

  await expect(firstRow().getByLabel('Weight (lb)', { exact: true })).toHaveValue('220.46')

  await tab('Profile').click()
  await page.getByLabel('Weights in').selectOption('kg')
  await tab('Training').click()
  await expect(firstRow().getByLabel('Weight (kg)', { exact: true })).toHaveValue('100')
})

test('Discard drops it: a new workout starts blank', async () => {
  await page.getByRole('button', { name: 'Discard' }).click()
  await page.getByRole('button', { name: 'New workout' }).click()
  await expect(firstRow().getByLabel('Weight (kg)', { exact: true })).toHaveValue('')

  // Opened and left untouched: nothing kept
  await tab('Today').click()
  await openTraining(page, 'Workouts')
  await expect(page.getByRole('button', { name: 'New workout' })).toBeVisible()
})

test('Save clears it: the tab opens on the list, not the editor', async () => {
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(page.locator('fieldset.exercise-block').first(), 'E2E Squat')
  await firstRow().getByLabel('Weight (kg)', { exact: true }).fill('90')
  await firstRow().getByLabel('Reps', { exact: true }).fill('8')
  await page.getByRole('button', { name: 'Save' }).click()
  // A new workout: its summary first, then the workout itself
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.locator('.workout-exercise .sets li').first()).toHaveText(/^8 × 90 kg/)

  await tab('Today').click()
  await openTraining(page, 'Workouts')
  await expect(page.getByRole('button', { name: 'New workout' })).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('haki_workout_draft_')))).toEqual([])
})

test('finished without a connection: saved once, by itself, when it is back', async () => {
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(page.locator('fieldset.exercise-block').first(), 'E2E Squat')
  await firstRow().getByLabel('Weight (kg)', { exact: true }).fill('80')
  await firstRow().getByLabel('Reps', { exact: true }).fill('5')
  await page.context().setOffline(true)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('No connection. The workout is kept')).toBeVisible()

  await page.context().setOffline(false)

  await expect(page.getByText('No connection. The workout is kept')).toBeHidden()
  await expect(page.locator('form.session')).toHaveCount(0)
  const list = (await api(page, 'GET', '/workouts')).body as unknown[]
  // This one and the one saved before it
  expect(list).toHaveLength(2)
})
