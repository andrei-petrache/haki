/**
 * The workout editor in direction A, on a 390 px phone: a workout started
 * from a program day shows the plan, last time row by row, which set is
 * next, and a tick that starts the rest, which -15 s, +15 s and Skip move;
 * a new workout suggests last time in its blank rows, and a tick takes it.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, chooseExercise, openTraining, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function tab(name: string): Locator {
  return page.locator('nav.tabs').getByRole('button', { name, exact: true })
}

function localDay(offset = 0): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function rows(): Locator {
  return page.locator('fieldset.exercise-block').first().locator('.set-row')
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  const bench = (await api(page, 'POST', '/exercises', { name: 'E2E Bench' })).body as { id: number }
  // Last week: two sets of 5 x 70
  expect(
    (await api(page, 'POST', '/workouts', {
      performed_on: localDay(-7),
      note: null,
      exercises: [{ exercise_id: bench.id, sets: [{ reps: 5, weight_kg: 70 }, { reps: 5, weight_kg: 70 }] }],
    })).status,
  ).toBe(201)
  const program = (await api(page, 'POST', '/programs', {
    name: 'E2E Push',
    days: [{ position: 1, name: 'Push', exercises: [{ exercise_id: bench.id, sets: 4, reps: 6, weight_kg: 72.5 }] }],
  })).body as { id: number; days: { id: number }[] }
  const started = await api(page, 'POST', `/programs/${program.id}/days/${program.days[0].id}/workouts`, {
    performed_on: localDay(),
  })
  expect(started.status).toBe(201)
  await page.evaluate(() => localStorage.removeItem('haki_rest_last'))
  await page.reload()
})

test.afterAll(async () => {
  await page.close()
})

test('a workout started from a program: the plan, last time per row, and which set is next', async () => {
  await openTraining(page, 'Workouts')
  await page.locator('.history-row').first().click()
  await page.getByRole('button', { name: 'Edit' }).click()

  await expect(page.getByRole('heading', { name: 'Push' })).toBeVisible()
  await expect(rows()).toHaveCount(4)
  await expect(rows().nth(0).locator('.set-last')).toContainText('5 × 70 kg')
  await expect(rows().nth(1).locator('.set-last')).toContainText('5 × 70 kg')
  await expect(rows().nth(2).locator('.set-last')).toContainText('—')
  // Nothing done yet: the first set is next, the others still the plan
  await expect(rows().nth(0)).toContainText('next')
  await expect(rows().nth(1)).toContainText('from the program')
  await expect(rows().nth(3)).toContainText('from the program')
  // 6 x 72.5 would beat last week's 5 x 70, but the plan alone is no record
  await expect(page.locator('.record')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/38-workout-plan-phone.png`, fullPage: true })
})

test('a tick marks a set done and starts the rest; -15 s, +15 s and Skip move it', async () => {
  const tick = page.getByRole('button', { name: 'Set 1 of exercise 1 done' })
  // The next set's button is the big one at the bottom
  await page.getByRole('button', { name: 'Set 1 done' }).click()
  await expect(tick).toHaveAttribute('aria-pressed', 'true')
  await expect(rows().nth(1)).toContainText('next')
  // Done as planned: now it is a record
  await expect(page.locator('fieldset.exercise-block').first().locator('.record')).toHaveCount(1)

  const bar = page.getByRole('region', { name: 'Rest timer' })
  const timer = bar.getByRole('timer')
  await expect(timer).toHaveText(/^Rest 1:(2\d|30)$/)
  await bar.getByRole('button', { name: 'Rest 15 s longer' }).click()
  await expect(timer).toHaveText(/^Rest 1:(3\d|4[0-5])$/)
  await bar.getByRole('button', { name: 'Rest 15 s shorter' }).click()
  await bar.getByRole('button', { name: 'Rest 15 s shorter' }).click()
  await expect(timer).toHaveText(/^Rest 1:(0\d|1[0-5])$/)
  await page.screenshot({ path: `${SHOTS}/39-rest-phone.png` })
  await bar.getByRole('button', { name: 'Skip' }).click()
  await expect(bar).toHaveCount(0)

  // Untick: not done any more, next again
  await tick.click()
  await expect(tick).toHaveAttribute('aria-pressed', 'false')
  await expect(rows().nth(0)).toContainText('next')
  await expect(page.locator('.record')).toHaveCount(0)
})

test('a set changed from the plan stops being marked as the plan, and saves as typed', async () => {
  const second = rows().nth(1)
  await second.getByLabel('Reps').fill('7')
  await expect(second).not.toContainText('from the program')

  await page.getByRole('button', { name: 'Save' }).click()
  // The first save of a workout started from a program: its summary first
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.locator('.workout-exercise .sets li').nth(1)).toHaveText(/^7 × 72[.,]5 kg/)
})

test('the day is words under the title, not a native field, and the picker moves it', async () => {
  await page.getByRole('button', { name: 'Edit' }).click()
  const label = page.locator('.editor-head button.day-label')
  await expect(label).toHaveText(/^Today, \d{1,2} [A-Z][a-z]{2}$/)
  // The native input stays invisible under the label
  const field = page.getByLabel('Date', { exact: true })
  expect(await field.evaluate((input) => getComputedStyle(input).opacity)).toBe('0')
  // A tap on the words lands on the date input itself, so its own picker
  // opens even where showPicker() is missing
  const hit = await label.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.getAttribute('type')
  })
  expect(hit).toBe('date')
  await field.fill(localDay(-1))
  await expect(label).toHaveText(/^Yesterday, /)
  await page.getByRole('button', { name: 'Save' }).click()
  // In the list: weekday, day and month, no year within this one
  await openTraining(page, 'Workouts')
  await page.getByRole('button', { name: /Back to workouts/ }).click()
  await expect(page.locator('.history-row strong').first()).toHaveText(
    new RegExp(`^[A-Z][a-z]{2} ${Number(localDay(-1).slice(8))} [A-Z][a-z]{2}`),
  )
})

test('a new workout: blank rows suggest last time, a tick takes it, an untick gives it back', async () => {
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(page.locator('fieldset.exercise-block').first(), 'E2E Bench')
  const first = rows().nth(0)
  const weight = first.getByLabel('Weight (kg)', { exact: true })
  const reps = first.getByLabel('Reps', { exact: true })

  // Last time (yesterday's 6 x 72.5) stands in the blank fields
  await expect(weight).toHaveValue('')
  await expect(weight).toHaveAttribute('placeholder', '72.5')
  await expect(reps).toHaveAttribute('placeholder', '6')
  await page.locator('fieldset.exercise-block').first().screenshot({ path: `${SHOTS}/40-suggested-set-phone.png` })

  // One tap: done as last time
  await page.getByRole('button', { name: 'Set 1 done' }).click()
  await expect(weight).toHaveValue('72.5')
  await expect(reps).toHaveValue('6')
  await expect(page.getByRole('button', { name: 'Set 1 of exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()

  // A new set is blank, with last time's second set standing in it
  await page.getByRole('button', { name: '+ Add set' }).click()
  const second = rows().nth(1)
  await expect(second.getByLabel('Weight (kg)', { exact: true })).toHaveValue('')
  await expect(second.getByLabel('Reps', { exact: true })).toHaveAttribute('placeholder', '7')

  // A wrong tick, taken back: nothing it filled in stays
  const tick2 = page.getByRole('button', { name: 'Set 2 of exercise 1 done' })
  await page.getByRole('button', { name: 'Set 2 done' }).click()
  await expect(second.getByLabel('Reps', { exact: true })).toHaveValue('7')
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()
  await tick2.click()
  await expect(tick2).toHaveAttribute('aria-pressed', 'false')
  await expect(second.getByLabel('Reps', { exact: true })).toHaveValue('')
  await expect(second.getByLabel('Weight (kg)', { exact: true })).toHaveValue('')

  // One fewer rep than last time: one edit, then the tick takes the weight
  await second.getByLabel('Reps', { exact: true }).fill('5')
  await tick2.click()
  await expect(second.getByLabel('Weight (kg)', { exact: true })).toHaveValue('72.5')
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()

  // + on a blank weight starts from the suggestion, not from 0
  await page.getByRole('button', { name: '+ Add set' }).click()
  await rows().nth(2).getByRole('button', { name: /^Increase the weight of .* by 1.25 kg$/ }).click()
  await expect(rows().nth(2).getByLabel('Weight (kg)', { exact: true })).toHaveValue('73.75')
  await rows().nth(2).getByRole('button', { name: 'Remove set 3 of exercise 1' }).click()

  // Nothing to suggest: the tick says what is missing and leaves the set open
  await page.getByRole('button', { name: 'Add exercise' }).click()
  const block2 = page.locator('fieldset.exercise-block').nth(1)
  await page.getByRole('button', { name: 'Set 1 of exercise 2 done' }).click()
  await expect(block2.getByText('Enter the reps')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Set 1 of exercise 2 done' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('alert')).toHaveText('Enter the reps')
  await expect(page.getByRole('region', { name: 'Rest timer' })).toHaveCount(0)
  await block2.getByRole('button', { name: 'Remove exercise' }).click()

  // A set removed: the ones below move up with their own ticks
  await page.getByRole('button', { name: '+ Add set' }).click()
  await page.getByRole('button', { name: '+ Add set' }).click()
  await rows().nth(3).getByLabel('Reps', { exact: true }).fill('4')
  await page.getByRole('button', { name: 'Set 4 of exercise 1 done' }).click()
  await rows().nth(2).getByRole('button', { name: 'Remove set 3 of exercise 1' }).click()
  await expect(rows().nth(2).getByLabel('Reps', { exact: true })).toHaveValue('4')
  await expect(page.getByRole('button', { name: 'Set 3 of exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')
  await rows().nth(2).getByRole('button', { name: 'Remove set 3 of exercise 1' }).click()
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()

  await page.getByRole('button', { name: 'Save' }).click()
  // A new workout: its summary first, then the workout itself
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.locator('.workout-exercise .sets li')).toHaveText([/^6 × 72[.,]5 kg/, /^5 × 72[.,]5 kg/])
})
