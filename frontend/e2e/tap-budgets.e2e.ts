/**
 * Tap budgets on a 390 px phone: each core task, from a known state seeded
 * through the API, must take no more user actions than its budget, so a
 * later change cannot quietly slow down fast logging (ideas.md, idea 5).
 *
 * Counting (taps.ts): one action per tap, per value typed into a field
 * (however long), per tap that focuses a field the app did not focus
 * itself, per value cleared that the app did not select, and per key
 * press. Scrolling and waiting are free. Only the task itself is counted:
 * getting to its starting screen is set-up.
 *
 * Budgets: idea 5 gives one (repeat a food: 1). The others are today's
 * count, measured on this code (main 9345b77), so any extra tap fails.
 * Lower a budget when a change saves a tap; never raise one without a
 * product decision.
 *
 * Each test also checks the task really happened, not only the count: the
 * entry, the weight, or the set's reps and kg on the server. A set's tick
 * (done) is not stored, only shown: for it the tests check the screen.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { api, chooseExercise, openTraining, signUp } from './helpers'
import { Taps } from './taps'

test.describe.configure({ mode: 'serial' })

const BUDGET = {
  // ideas.md, idea 5: "repeat a food (1)"
  repeatFood: 1,
  // Measured: tap search, type, tap the result, tap the grams, clear the
  // 100 g it starts with, type, Add. 6 once the grams field selects its
  // value on focus
  newFood: 7,
  // Measured: tap the entry (grams get the focus, selected), type, Save
  changeGrams: 3,
  // Measured: Just kcal, tap kcal, type, Add. For Breakfast only: quick
  // add always starts on Breakfast, whatever meal Today has open, so
  // another meal costs the meal select on top
  quickKcal: 4,
  // Measured: Start workout, Edit, tick. Ideas 3 and 1 expect 2 (start in
  // one tap, a set in one tap): Start opens the workout's detail, not the
  // editor, so Edit costs one more
  nextProgramDay: 3,
  // Measured: the tick takes last time's numbers (idea 1: "to 1 tap")
  setLikeLastTime: 1,
  // Measured: tap the weight, type, Save weight
  bodyWeight: 3,
}

type Entry = { id: number; food_name: string; meal_type: string; grams: number | null; calories: number }

const MEALS: Record<string, string> = { Breakfast: 'breakfast', Lunch: 'lunch', Dinner: 'dinner', Snacks: 'snack' }

let page: Page

function localDay(offset = 0): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function logger(): Locator {
  return page.locator('section.logger')
}

function tab(name: string): Locator {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

async function entriesToday(): Promise<Entry[]> {
  const { body } = await api(page, 'GET', `/entries?date=${localDay()}`)
  return body as Entry[]
}

/** The meal Today opened on (it depends on the hour), as the API names it. */
async function openMeal(): Promise<string> {
  const pressed = logger().getByRole('group', { name: 'Add to' }).locator('button[aria-pressed="true"]')
  return MEALS[(await pressed.textContent())!.trim()]
}

async function createFood(name: string, kcal: number): Promise<number> {
  const { status, body } = await api(page, 'POST', '/foods', {
    name,
    calories_per_100g: kcal,
    protein_per_100g: 1,
    carbs_per_100g: 1,
    fat_per_100g: 1,
  })
  expect(status).toBe(201)
  return (body as { id: number }).id
}

async function logFood(foodId: number, day: string, meal: string, grams: number): Promise<void> {
  const { status } = await api(page, 'POST', '/entries', { food_id: foodId, eaten_on: day, meal_type: meal, grams })
  expect(status).toBe(201)
}

/** Today, freshly loaded: every flow but the workout one starts here. */
async function freshToday(): Promise<void> {
  await page.reload()
  await expect(logger().getByPlaceholder('Search a food')).toBeVisible()
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  // Body weight needs the health data consent (consent.e2e.ts covers the card)
  const text = (await api(page, 'GET', '/auth/me/consents/health_data/text?locale=en')).body as { version: string }
  expect(
    (await api(page, 'PUT', '/auth/me/consents/health_data', { version: text.version, locale: 'en' })).status,
  ).toBe(200)
})

test.afterAll(async () => {
  await page.close()
})

test('repeat a food: its chip logs as much as last time', async () => {
  const oats = await createFood('Tap Oats', 389)
  await logFood(oats, localDay(-1), 'breakfast', 60)
  await freshToday()
  const meal = await openMeal()
  const taps = new Taps(page)

  await taps.tap(page.getByRole('group', { name: 'Recent foods' }).getByRole('button', { name: 'Log Tap Oats, 60 g' }), 'the chip')

  await expect(page.locator('.toast')).toContainText('Added Tap Oats, 60 g')
  await expect
    .poll(async () => (await entriesToday()).filter((e) => e.food_name === 'Tap Oats'))
    .toMatchObject([{ grams: 60, meal_type: meal }])
  taps.expectWithin('Repeat a food', BUDGET.repeatFood)
})

test('log a new food from search: a catalog food, 150 g', async () => {
  await freshToday()
  const meal = await openMeal()
  const taps = new Taps(page)

  await taps.type(logger().getByPlaceholder('Search a food'), 'feta', 'the search')
  const feta = logger().locator('li.result', { hasText: 'Feta cheese' }).first()
  await taps.tap(feta.locator('.result-head'), 'the result')
  await taps.type(feta.getByLabel('Grams of Feta cheese'), '150', 'the grams')
  await taps.tap(feta.getByRole('button', { name: /^Add \d+ kcal$/ }), 'Add')

  await expect(page.locator('.toast')).toContainText('Added Feta cheese, 150 g')
  await expect
    .poll(async () => (await entriesToday()).filter((e) => e.food_name === 'Feta cheese'))
    .toMatchObject([{ grams: 150, meal_type: meal }])
  taps.expectWithin('Log a new food from search', BUDGET.newFood)
})

test("change a logged food's grams", async () => {
  const yogurt = await createFood('Tap Yogurt', 60)
  await freshToday()
  const meal = await openMeal()
  await logFood(yogurt, localDay(), meal, 150)
  await freshToday()
  const taps = new Taps(page)

  await taps.tap(page.getByRole('button', { name: 'Change Tap Yogurt 150 g' }), 'the entry')
  const form = page.getByRole('form', { name: 'Change Tap Yogurt' })
  await taps.type(form.getByLabel('Grams of Tap Yogurt'), '200', 'the grams')
  await taps.tap(form.getByRole('button', { name: /^Save/ }), 'Save')

  await expect(page.locator('.toast')).toContainText('Changed Tap Yogurt: 200 g')
  await expect
    .poll(async () => (await entriesToday()).filter((e) => e.food_name === 'Tap Yogurt'))
    .toMatchObject([{ grams: 200, meal_type: meal }])
  taps.expectWithin("Change a logged food's grams", BUDGET.changeGrams)
})

test('quick add of kcal', async () => {
  await freshToday()
  const meal = await openMeal()
  const taps = new Taps(page)

  await taps.tap(page.getByRole('button', { name: 'Just kcal' }), 'Just kcal')
  const quick = page.getByRole('form', { name: 'Quick add' })
  await taps.type(quick.getByLabel('Calories (kcal)'), '250', 'the kcal')
  await taps.tap(quick.getByRole('button', { name: 'Add', exact: true }), 'Add')

  await expect
    .poll(async () => (await entriesToday()).filter((e) => e.grams === null && e.calories === 250))
    .toMatchObject([{ meal_type: meal }])
  taps.expectWithin('Quick add of kcal', BUDGET.quickKcal)
})

test('log body weight', async () => {
  await freshToday()
  const card = page.locator('section.weight-card')
  await expect(card).toBeVisible()
  const taps = new Taps(page)

  await taps.type(card.getByLabel('Weight (kg)'), '72.5', 'the weight')
  await taps.tap(card.getByRole('button', { name: 'Save weight' }), 'Save weight')

  await expect(card.getByRole('status')).toHaveText(/^Saved 72[.,]5 kg/)
  const saved = (await api(page, 'GET', `/weights?from=${localDay()}&to=${localDay()}`)).body as { weight_kg: number }[]
  expect(saved.map((w) => w.weight_kg)).toEqual([72.5])
  taps.expectWithin('Log body weight', BUDGET.bodyWeight)
})

test('log a set like last time: the tick takes the suggested row', async () => {
  const bench = (await api(page, 'POST', '/exercises', { name: 'Tap Bench' })).body as { id: number }
  expect(
    (
      await api(page, 'POST', '/workouts', {
        performed_on: localDay(-7),
        note: null,
        exercises: [{ exercise_id: bench.id, sets: [{ reps: 5, weight_kg: 70 }] }],
      })
    ).status,
  ).toBe(201)
  // Set-up, not counted: a new workout with the exercise chosen, last time
  // standing in its first row
  await freshToday()
  await openTraining(page, 'Workouts')
  await page.getByRole('button', { name: 'New workout' }).click()
  await chooseExercise(page.locator('fieldset.exercise-block').first(), 'Tap Bench')
  const row = page.locator('fieldset.exercise-block').first().locator('.set-row').first()
  await expect(row.getByLabel('Weight (kg)', { exact: true })).toHaveAttribute('placeholder', '70')
  await expect(row.getByLabel('Reps', { exact: true })).toHaveAttribute('placeholder', '5')
  const taps = new Taps(page)

  await taps.tap(page.getByRole('button', { name: 'Set 1 of exercise 1 done' }), 'the tick')

  await expect(page.getByRole('button', { name: 'Set 1 of exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByLabel('Weight (kg)', { exact: true })).toHaveValue('70')
  await expect(row.getByLabel('Reps', { exact: true })).toHaveValue('5')
  taps.expectWithin('Log a set like last time', BUDGET.setLikeLastTime)

  // Saved once per workout, not per set: not counted, but the set must
  // reach the server as last time's. Skip is not counted either: the rest
  // runs out on its own between sets; skipped here so the test need not
  // wait for it
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  // A new workout's summary comes first; Done opens the workout
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.workout-exercise .sets li')).toHaveText([/^5 × 70 kg/])
  const { body } = await api(page, 'GET', '/workouts')
  const today = (body as { id: number; performed_on: string; program_day_id: number | null }[]).filter(
    (w) => w.performed_on === localDay() && w.program_day_id === null,
  )
  expect(today).toHaveLength(1)
  const workout = (await api(page, 'GET', `/workouts/${today[0].id}`)).body as {
    exercises: { exercise_id: number; sets: { reps: number; weight_kg: number }[] }[]
  }
  expect(workout.exercises).toMatchObject([{ exercise_id: bench.id, sets: [{ reps: 5, weight_kg: 70 }] }])
})

test('start the next program day from Today and log its first set', async () => {
  const squat = (await api(page, 'POST', '/exercises', { name: 'Tap Squat' })).body as { id: number }
  const { status, body } = await api(page, 'POST', '/programs', {
    name: 'Tap Plan',
    days: [{ position: 1, name: 'Legs', exercises: [{ exercise_id: squat.id, sets: 3, reps: 5, weight_kg: 100 }] }],
  })
  expect(status).toBe(201)
  const program = body as { id: number; days: { id: number }[] }
  await freshToday()
  const start = page.locator('section.next-day').getByRole('button', { name: 'Start workout' })
  await expect(start).toBeVisible()
  const taps = new Taps(page)

  await taps.tap(start, 'Start workout')
  await taps.tap(page.getByRole('button', { name: 'Edit', exact: true }), 'Edit')
  await taps.tap(page.getByRole('button', { name: 'Set 1 of exercise 1 done' }), 'the tick')

  await expect(page.getByRole('button', { name: 'Set 1 of exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')
  const row = page.locator('fieldset.exercise-block').first().locator('.set-row').first()
  await expect(row.getByLabel('Weight (kg)', { exact: true })).toHaveValue('100')
  await expect(row.getByLabel('Reps', { exact: true })).toHaveValue('5')
  taps.expectWithin('Start the next program day and log its first set', BUDGET.nextProgramDay)

  // Not counted, as above: Skip the rest, and Save once for the workout.
  // The tick itself is not stored; the first set's reps and kg must be
  await page.getByRole('region', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  // Saved as started: the summary comes first; Done opens the workout
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.workout-exercise .sets li').first()).toHaveText(/^5 × 100 kg/)
  const list = (await api(page, 'GET', '/workouts')).body as { id: number; performed_on: string; program_day_id: number | null }[]
  const started = list.filter((w) => w.program_day_id === program.days[0].id)
  expect(started).toHaveLength(1)
  expect(started[0].performed_on).toBe(localDay())
  const workout = (await api(page, 'GET', `/workouts/${started[0].id}`)).body as {
    exercises: { exercise_id: number; sets: { reps: number; weight_kg: number }[] }[]
  }
  expect(workout.exercises[0]).toMatchObject({ exercise_id: squat.id })
  expect(workout.exercises[0].sets[0]).toMatchObject({ reps: 5, weight_kg: 100 })
})
