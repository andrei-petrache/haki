/**
 * No main screen of a 390 px phone scrolls sideways: in Romanian, whose
 * words are the longer ones, with the data of a user a few weeks in.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { api, signUp } from './helpers'

const PHONE = { width: 390, height: 844 }

let page: Page

function localDay(offset = 0): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

async function ok(method: string, path: string, data?: unknown): Promise<unknown> {
  const response = await api(page, method, path, data)
  if (response.status >= 400) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(response.body)}`)
  return response.body
}

/** A day of food, two workouts, a program: what a user a few weeks in has. */
async function seed() {
  await ok('PUT', '/auth/me/target', { daily_calorie_target: 2200 })
  const yogurt = (await ok('POST', '/foods', {
    name: 'Iaurt grecesc 2% grăsime',
    calories_per_100g: 73,
    protein_per_100g: 10,
    carbs_per_100g: 3.9,
    fat_per_100g: 2,
  })) as { id: number }
  const chicken = (await ok('POST', '/foods', {
    name: 'Chicken breast, grilled, skinless',
    calories_per_100g: 165,
    protein_per_100g: 31,
    carbs_per_100g: 0,
    fat_per_100g: 3.6,
  })) as { id: number }
  await ok('POST', '/entries', { food_id: yogurt.id, eaten_on: localDay(), meal_type: 'breakfast', grams: 250 })
  await ok('POST', '/entries', { food_id: chicken.id, eaten_on: localDay(), meal_type: 'lunch', grams: 200 })
  await ok('POST', '/entries/quick', { eaten_on: localDay(), meal_type: 'snack', calories: 210, name: 'Baton proteic' })
  await ok('POST', '/entries', { food_id: chicken.id, eaten_on: localDay(-7), meal_type: 'dinner', grams: 300 })

  const found = (await ok('GET', '/catalog/exercises?q=bench%20press&language=en&limit=1')) as { id: number }[]
  const bench = (await ok('POST', '/exercises/from-catalog', { catalog_exercise_id: found[0].id, language: 'ro' })) as {
    id: number
  }
  const squat = (await ok('POST', '/exercises', { name: 'Genuflexiuni cu bara pe spate' })) as { id: number }
  await ok('POST', '/workouts', {
    performed_on: localDay(-7),
    note: null,
    exercises: [{ exercise_id: bench.id, sets: [{ reps: 5, weight_kg: 70 }, { reps: 5, weight_kg: 70 }] }],
  })
  await ok('POST', '/workouts', {
    performed_on: localDay(),
    note: 'Ziua de împins, energie bună după o noapte lungă de somn',
    exercises: [
      { exercise_id: bench.id, sets: [{ reps: 5, weight_kg: 72.5 }, { reps: 5, weight_kg: 72.5 }, { reps: 4, weight_kg: 72.5 }] },
      { exercise_id: squat.id, sets: [{ reps: 8, weight_kg: 102.5 }, { reps: 8, weight_kg: 102.5 }] },
    ],
  })
  await ok('POST', '/programs', {
    name: 'Împins/Tras/Picioare',
    days: [
      { position: 1, name: 'Împins', exercises: [{ exercise_id: bench.id, sets: 4, reps: 6, weight_kg: 72.5 }] },
      { position: 2, name: 'Picioare și abdomen', exercises: [{ exercise_id: squat.id, sets: 5, reps: 5, weight_kg: 100 }] },
    ],
  })
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: PHONE, locale: 'ro-RO' })
  await signUp(page)
  await seed()
})

test.afterAll(async () => {
  await page.close()
})

/** Soft, so one finding does not hide the rest of the screens. */
async function fits(on: Page, screen: string) {
  // Text measured in its real font, not the fallback
  await on.evaluate(async () => {
    await document.fonts.ready
  })
  const width = await on.evaluate(() => document.documentElement.scrollWidth)
  expect.soft(width, `${screen} scrolls sideways`).toBeLessThanOrEqual(PHONE.width)
}

test('login and sign-up', async ({ browser }) => {
  const visitor = await browser.newPage({ viewport: PHONE, locale: 'ro-RO' })
  await visitor.goto('/')
  await expect(visitor.locator('input[type="password"]')).toBeVisible()
  await fits(visitor, 'login')
  await visitor.getByRole('button', { name: 'Ești nou? Fă-ți un cont' }).click()
  await fits(visitor, 'sign-up')
  await visitor.close()
})

test('every main screen', async () => {
  const tab = (index: number) => page.locator('nav.tabs').getByRole('button').nth(index)
  const view = (index: number) => page.locator('.sub-tabs').getByRole('button').nth(index)
  await page.reload()

  await expect(page.locator('.home-grid')).toBeVisible()
  await page.locator('.meal-tabs button').first().click()
  await page.locator('section.meal button.entry-open').first().click()
  await expect(page.locator('section.meal form')).toBeVisible()
  await fits(page, 'Today')

  await tab(1).click()
  await expect(page.locator('.history-row').first()).toBeVisible()
  await fits(page, 'Workouts')
  await page.locator('.history-row').first().click()
  await expect(page.locator('.workout-exercise').first()).toBeVisible()
  await fits(page, 'a workout')
  await view(1).click()
  await page.locator('.program-row').first().click()
  await expect(page.locator('.plan-day').first()).toBeVisible()
  await fits(page, 'a program')
  await page.getByRole('button', { name: 'Modifică', exact: true }).click()
  await expect(page.locator('.planned').first()).toBeVisible()
  await fits(page, 'the program editor')
  await view(0).click()
  // The workout left open there is still open: a second tap shows the list
  await view(0).click()
  await page.getByRole('button', { name: 'Antrenament nou' }).click()
  await expect(page.locator('.session.live .set-row')).toBeVisible()
  await fits(page, 'the live workout')

  await tab(2).click()
  await expect(page.locator('.food-list li').first()).toBeVisible()
  await fits(page, 'Foods')
  await view(1).click()
  await fits(page, 'Saved meals')

  await tab(3).click()
  for (const index of [0, 1, 2, 3]) {
    await view(index).click()
    await page.waitForLoadState('networkidle')
    await fits(page, `Progress ${index + 1}`)
  }

  await tab(4).click()
  await expect(page.locator('.profile-email')).not.toBeEmpty()
  await fits(page, 'Profile')
})
