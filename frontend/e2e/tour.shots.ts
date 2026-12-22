/**
 * The pictures of docs/tour.md: each main screen on a phone, in Romanian,
 * with an invented user's data. Not a test: scripts/tour.sh runs it on the
 * throwaway end-to-end stack and copies the pictures into docs/tour/.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

function localDay(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

async function send<T>(page: Page, method: string, path: string, data?: unknown): Promise<T> {
  const { status, body } = await api(page, method, path, data)
  expect(status, `${method} ${path}: ${JSON.stringify(body)}`).toBeLessThan(300)
  return body as T
}

type Named = { id: number }

/** The first catalog match, copied to the user's own foods or exercises. */
async function own(page: Page, kind: 'food' | 'exercise', q: string): Promise<number> {
  const query = new URLSearchParams({ q, language: 'ro', limit: '1', offset: '0' })
  const [item] = await send<Named[]>(page, 'GET', `/catalog/${kind}s?${query}`)
  expect(item, `${q} is in the catalog`).toBeDefined()
  const copy = { [`catalog_${kind}_id`]: item.id, language: 'ro' }
  return (await send<Named>(page, 'POST', `/${kind}s/from-catalog`, copy)).id
}

test('pictures', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    locale: 'ro-RO',
  })
  const page = await context.newPage()
  const shoot = async (name: string) => {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' })
  }
  const tab = (name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()

  await page.goto('/')
  await shoot('login')
  await signUp(page)

  await send(page, 'PUT', '/auth/me/target', { daily_calorie_target: 2300 })
  const eaten: [string, string, number][] = [
    ['ou', 'breakfast', 120],
    ['pâine', 'breakfast', 60],
    ['piept de pui', 'lunch', 180],
    ['orez', 'lunch', 200],
    ['banană', 'snack', 120],
    ['iaurt', 'snack', 150],
  ]
  for (const [q, meal_type, grams] of eaten) {
    const food_id = await own(page, 'food', q)
    for (const offset of [-3, -2, -1, 0]) {
      await send(page, 'POST', '/entries', { food_id, eaten_on: localDay(offset), meal_type, grams })
    }
  }
  const [bench, squat, row] = [
    await own(page, 'exercise', 'împins'),
    await own(page, 'exercise', 'genuflexiuni'),
    await own(page, 'exercise', 'ramat'),
  ]
  const plan = (exercise_id: number, weight_kg: number) => ({ exercise_id, sets: 3, reps: 8, weight_kg })
  await send(page, 'POST', '/programs', {
    name: 'Tot corpul',
    days: [
      { position: 1, name: 'Ziua A', exercises: [plan(squat, 80), plan(bench, 60)] },
      { position: 2, name: 'Ziua B', exercises: [plan(row, 50), plan(bench, 55)] },
    ],
  })
  for (const [offset, more] of [
    [-6, 0],
    [-4, 2.5],
    [-1, 5],
  ]) {
    const sets = (kg: number) => [8, 8, 7].map((reps) => ({ reps, weight_kg: kg + more }))
    await send(page, 'POST', '/workouts', {
      performed_on: localDay(offset),
      note: null,
      exercises: [
        { exercise_id: squat, sets: sets(75) },
        { exercise_id: bench, sets: sets(55) },
      ],
    })
  }

  await page.reload()
  await shoot('today')
  await page.getByRole('searchbox').first().fill('brânză')
  await shoot('search')
  await page.reload()
  await tab('Alimente')
  await shoot('foods')
  await tab('Antrenamente')
  await shoot('workouts')
  await page.getByText('2 exerciții').first().click()
  await shoot('workout')
  await tab('Programe')
  await page.getByText('Tot corpul').click()
  await shoot('program')
  await tab('Profil')
  await shoot('profile')
  await context.close()
})
