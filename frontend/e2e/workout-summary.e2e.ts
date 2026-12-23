/**
 * The summary after a new workout, on a 390 px phone: totals, the time from
 * the first set ticked to the last, each exercise against last time (seeded
 * through the API), its records, and Done on to the workout. An edit saves
 * straight to the workout, without it. A workout started from a program on
 * Today gets it on its first save, and only then. The clock is Playwright's, so the
 * 42 minutes between the ticks pass in an instant and the time is exact.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, chooseExercise, deleteEverything, openTraining, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page
let benchId: number

// Noon today: the ticks 42 minutes apart stay on the workout's day
const NOON = new Date()
NOON.setHours(12, 0, 0, 0)

function tab(name: string): Locator {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

function localDay(offset: number): string {
  const date = new Date(NOON)
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function block(index: number): Locator {
  return page.locator('fieldset.exercise-block').nth(index)
}

/** One set row: weight and reps typed, then ticked done; the rest skipped. */
async function doSet(exercise: number, set: number, weight: string, reps: string): Promise<void> {
  const row = block(exercise).locator('.set-row').nth(set)
  await row.getByLabel('Weight (kg)', { exact: true }).fill(weight)
  await row.getByLabel('Reps', { exact: true }).fill(reps)
  const tick = page.getByRole('button', { name: `Set ${set + 1} of exercise ${exercise + 1} done` })
  await tick.click()
  await expect(tick).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.clock.install({ time: NOON })
  await signUp(page)
  const bench = (await api(page, 'POST', '/exercises', { name: 'E2E Bench' })).body as { id: number }
  benchId = bench.id
  const pullUp = (await api(page, 'POST', '/exercises', { name: 'E2E Pull-up' })).body as { id: number }
  // Three days ago: 3 x 8 x 57.5 kg on the bench, 2 x 8 pull-ups
  const eight = (weight_kg: number, count: number) => Array.from({ length: count }, () => ({ reps: 8, weight_kg }))
  const { status } = await api(page, 'POST', '/workouts', {
    performed_on: localDay(-3),
    note: null,
    exercises: [
      { exercise_id: bench.id, sets: eight(57.5, 3) },
      { exercise_id: pullUp.id, sets: eight(0, 2) },
    ],
  })
  expect(status).toBe(201)
  await page.reload()
})

test.afterAll(async () => {
  await deleteEverything(page)
  await page.close()
})

test('a new workout saved: a summary against last time, then Done to the workout', async () => {
  await openTraining(page, 'Workouts')
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(block(0), 'E2E Bench')
  await doSet(0, 0, '60', '8')
  for (const set of [1, 2]) {
    await block(0).getByRole('button', { name: '+ Add set' }).click()
    // The last set 42 minutes after the first
    if (set === 2) await page.clock.fastForward('42:00')
    await doSet(0, set, '60', '8')
  }
  await page.getByRole('button', { name: 'Add exercise' }).click()
  await chooseExercise(block(1), 'E2E Pull-up')
  // Typed in, not ticked: it does not move the time
  await block(1).locator('.set-row').first().getByLabel('Weight (kg)', { exact: true }).fill('0')
  await block(1).locator('.set-row').first().getByLabel('Reps', { exact: true }).fill('6')

  await page.getByRole('button', { name: 'Save' }).click()

  const summary = page.getByRole('region', { name: 'Workout saved' })
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toBeFocused()
  await expect(summary).toContainText('1 new record')
  const stat = (name: string) => summary.locator('.summary-stats > div', { hasText: name })
  await expect(stat('Exercises').locator('dd')).toHaveText('2')
  await expect(stat('Sets').locator('dd')).toHaveText('4')
  // 3 x 8 x 60 kg; the pull-ups add none
  await expect(stat('Volume').locator('dd')).toHaveText('1,440 kg')
  await expect(stat('Time').locator('dd')).toHaveText('42 minutes')

  const line = (name: string) => summary.locator('.summary-lines li', { hasText: name })
  await expect(line('E2E Bench')).toHaveText(
    'E2E BenchNew record3 × 8 × 60 kglast time 3 × 8 × 57.5 kg ↑, above last time',
  )
  await expect(line('E2E Pull-up')).toHaveText(
    'E2E Pull-up6 × bodyweightlast time 2 × 8 × bodyweight ↓, below last time',
  )
  await expect(line('E2E Pull-up').locator('.record')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/86-workout-summary-phone.png`, fullPage: true })

  // By keyboard: Done goes on to the workout itself
  await page.getByRole('button', { name: 'Done', exact: true }).focus()
  await page.keyboard.press('Enter')

  await expect(page.getByRole('button', { name: '‹ Back to workouts' })).toBeVisible()
  await expect(page.locator('.workout-exercise .sets li').first()).toHaveText(/^8 × 60 kg/)
  await expect(summary).toHaveCount(0)
})

test('an edit saves straight to the workout, with no summary', async () => {
  await page.getByRole('button', { name: 'Edit' }).click()
  await block(0).locator('.set-row').nth(2).getByLabel('Reps', { exact: true }).fill('7')

  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('button', { name: '‹ Back to workouts' })).toBeVisible()
  await expect(page.locator('.workout-exercise .sets li').nth(2)).toHaveText(/^7 × 60 kg/)
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toHaveCount(0)
})

test('a workout started from a program: the summary on its first save, not on later ones', async () => {
  const { status } = await api(page, 'POST', '/programs', {
    name: 'E2E Push',
    days: [{ position: 1, name: 'Push', exercises: [{ exercise_id: benchId, sets: 3, reps: 5, weight_kg: 65 }] }],
  })
  expect(status).toBe(201)
  await page.reload()
  await tab('Today').click()
  await page.locator('section.next-day').getByRole('button', { name: 'Start workout' }).click()
  await expect(tab('Workouts')).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Edit' }).click()
  // The plan is in: the editor can tell the workout still holds only it
  await expect(page.getByRole('heading', { name: 'Push' })).toBeVisible()
  // One set ticked: no time to show
  await page.getByRole('button', { name: 'Set 1 of exercise 1 done' }).click()
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()

  await page.getByRole('button', { name: 'Save' }).click()

  const summary = page.getByRole('region', { name: 'Workout saved' })
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toBeFocused()
  await expect(summary.locator('.summary-stats > div', { hasText: 'Sets' }).locator('dd')).toHaveText('3')
  await expect(summary.locator('.summary-stats > div', { hasText: 'Time' })).toHaveCount(0)
  // Last time is the workout logged earlier today: 8 x 60 kg at best
  await expect(summary.locator('.summary-lines li', { hasText: 'E2E Bench' })).toHaveText(
    'E2E BenchNew record3 × 5 × 65 kglast time 2 × 8 × 60 kg, 7 × 60 kg ↑, above last time',
  )
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button', { name: '‹ Back to workouts' })).toBeVisible()

  // Logged now, exactly as planned: a later edit still saves straight to
  // the workout
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('heading', { name: 'Push' })).toBeVisible()
  await block(0).locator('.set-row').nth(2).getByLabel('Reps', { exact: true }).fill('4')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('button', { name: '‹ Back to workouts' })).toBeVisible()
  await expect(page.locator('.workout-exercise .sets li').nth(2)).toHaveText(/^4 × 65 kg/)
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toHaveCount(0)
})
