/**
 * The next program day on Today, on a 390 px phone: none without a program;
 * day 1 of the only program; Start opens today's workout from it; then the
 * day after the one last done, back to day 1 after the last.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page
let program: { id: number; days: { id: number; position: number }[] }

function card(): Locator {
  return page.locator('section.next-day')
}

function tab(name: string): Locator {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

async function workoutsFromProgram(): Promise<{ id: number; program_day_id: number | null }[]> {
  const { body } = await api(page, 'GET', '/workouts')
  return (body as { id: number; program_day_id: number | null }[]).filter((w) => w.program_day_id !== null)
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
})

test.afterAll(async () => {
  await page.close()
})

test('no program: no card', async () => {
  await expect(page.getByPlaceholder('Search a food')).toBeVisible()
  await expect(page.locator('button.week-summary')).toBeVisible()
  await expect(card()).toHaveCount(0)
})

test('the only program: its day 1 on Today; Start opens today\'s workout from it', async () => {
  const squat = (await api(page, 'POST', '/exercises', { name: 'E2E Squat' })).body as { id: number }
  const row = (await api(page, 'POST', '/exercises', { name: 'E2E Row' })).body as { id: number }
  const { status, body } = await api(page, 'POST', '/programs', {
    name: 'Two days',
    days: [
      { position: 1, name: 'Legs', exercises: [{ exercise_id: squat.id, sets: 3, reps: 5, weight_kg: 100 }] },
      {
        position: 2,
        name: 'Back',
        exercises: [
          { exercise_id: row.id, sets: 3, reps: 8, weight_kg: 60 },
          { exercise_id: squat.id, sets: 2, reps: 5, weight_kg: 80 },
        ],
      },
    ],
  })
  expect(status).toBe(201)
  program = body as typeof program
  await page.reload()

  await expect(card()).toContainText('Next in Two days')
  await expect(card().getByRole('heading', { name: 'Day 1 · Legs' })).toBeVisible()
  await expect(card().getByText('1 exercise', { exact: true })).toBeVisible()
  const start = card().getByRole('button', { name: 'Start workout' })
  await expect(start).toHaveAccessibleDescription('Day 1 · Legs')
  expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await card().scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${SHOTS}/84-next-day-phone.png` })

  await start.click()
  await expect(tab('Workouts')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('E2E Squat').first()).toBeVisible()
  const started = await workoutsFromProgram()
  expect(started).toHaveLength(1)
  expect(started[0].program_day_id).toBe(program.days.find((d) => d.position === 1)!.id)
})

test("back on Today: today's workout to open, not a second one to start", async () => {
  await tab('Today').click()
  await expect(card()).toContainText('Today from Two days')
  await expect(card().getByRole('heading', { name: 'Day 1 · Legs' })).toBeVisible()
  await expect(card().getByRole('button', { name: 'Start workout' })).toHaveCount(0)

  await card().getByRole('button', { name: 'Open workout' }).click()
  await expect(tab('Workouts')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('E2E Squat').first()).toBeVisible()
  expect(await workoutsFromProgram()).toHaveLength(1)
})

test('another day: the day after the one last done, and day 1 again after the last', async () => {
  // Day 1 done yesterday instead of today: today offers day 2
  await tab('Today').click()
  const today = await page.getByLabel('Day', { exact: true }).inputValue()
  const date = new Date(`${today}T12:00:00`)
  date.setDate(date.getDate() - 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  const yesterday = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const [first] = await workoutsFromProgram()
  expect((await api(page, 'DELETE', `/workouts/${first.id}`)).status).toBe(204)
  const dayId = (position: number) => program.days.find((d) => d.position === position)!.id
  const startOn = async (position: number) =>
    (await api(page, 'POST', `/programs/${program.id}/days/${dayId(position)}/workouts`, { performed_on: yesterday }))
      .status
  expect(await startOn(1)).toBe(201)
  await page.reload()
  await expect(card()).toContainText('Next in Two days')
  await expect(card().getByRole('heading', { name: 'Day 2 · Back' })).toBeVisible()
  await expect(card().getByText('2 exercises', { exact: true })).toBeVisible()

  // Day 2 done too, after day 1: day 1 again
  expect(await startOn(2)).toBe(201)
  await page.reload()
  await expect(card().getByRole('heading', { name: 'Day 1 · Legs' })).toBeVisible()
})

test('only on today\'s page: another day shows no card', async () => {
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(card()).toHaveCount(0)
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(card()).toBeVisible()
})
