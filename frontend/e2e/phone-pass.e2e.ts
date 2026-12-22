/**
 * Every screen on a 390 px phone, in English and then in Romanian: no
 * horizontal scroll anywhere, and a full-page screenshot of each
 * (9x-phone-<screen>-<en|ro>.png) to look over. A few forms are also shot
 * with the screen a keyboard leaves (390 × 480), to see that their buttons
 * stay in reach. One account for the file, made in beforeAll: sign-ups are
 * rate limited. No serial mode: each test starts from the top on its own, so
 * a failure in English still lets the Romanian walk run (Playwright starts a
 * fresh worker, and beforeAll makes a fresh account, after a failed test).
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

type Lang = 'en' | 'ro'

const PHONE = { width: 390, height: 844 }
// What is left of a 390 × 844 phone once the on-screen keyboard is up
const KEYBOARD = { width: 390, height: 480 }

/** The few labels the walk clicks by name, in both languages. */
const TEXT = {
  en: {
    toSignUp: 'New here? Create an account',
    newFood: '+ New food',
    fromCatalog: 'From the catalog',
    searchCatalog: 'Search the catalog',
    newWorkout: 'New workout',
    edit: 'Edit',
    discard: 'Discard',
    credits: 'Credits: where the catalog comes from',
  },
  ro: {
    toSignUp: 'Ești nou? Fă-ți un cont',
    newFood: '+ Aliment nou',
    fromCatalog: 'Din catalog',
    searchCatalog: 'Caută în catalog',
    newWorkout: 'Antrenament nou',
    edit: 'Modifică',
    discard: 'Renunță',
    credits: 'Surse: de unde vine catalogul',
  },
} as const

// The logged-in page, signed up and seeded once in beforeAll
let page: Page

function tab(index: number): Locator {
  return page.getByRole('navigation').getByRole('button').nth(index)
}

async function switchLanguage(page: Page, lang: Lang) {
  await page.evaluate((value) => localStorage.setItem('haki_locale', value), lang)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
}

/**
 * The page as it stands, once the caller has waited for something only the
 * loaded screen has: a screenshot; no horizontal scroll; every visible
 * control at least 44 px tall, for a thumb, and a one-line field no taller
 * than 52 px; no control past the screen's right edge, unless it sits in a
 * row made to scroll sideways (recent foods); no field under 16 px, which
 * iPhone Safari zooms into. Soft, so one finding does not hide the rest of
 * the screens in the same test.
 */
async function check(page: Page, name: string, lang: Lang, options: { fullPage?: boolean } = {}) {
  // Text measured and drawn in its real font, not the fallback
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  const fullPage = options.fullPage ?? true
  await page.screenshot({
    path: `${SHOTS}/${name}-${lang}.png`,
    fullPage,
    // The fixed bottom tabs would land mid-page in a full-page shot, over
    // what is under them
    style: fullPage ? 'nav { visibility: hidden !important; }' : undefined,
  })
  const found = await page.evaluate(() => {
    const describe = (el: Element) => {
      const text = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40)
      const box = el.getBoundingClientRect()
      return `${el.tagName.toLowerCase()} "${text}" ${Math.round(box.width)}x${Math.round(box.height)}`
    }
    const inScroller = (el: Element) => {
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) return true
      }
      return false
    }
    const small: string[] = []
    const tall: string[] = []
    const outside: string[] = []
    const zooms: string[] = []
    for (const el of document.querySelectorAll("button, a[href], input:not([type='checkbox'], [type='radio']), select, textarea")) {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      // Hidden, visually hidden (1 px) or see-through (the day's native input)
      if (box.width <= 1 || box.height <= 1 || style.visibility === 'hidden' || style.opacity === '0') continue
      if (box.height < 44) small.push(describe(el))
      if (el.matches('input') && box.height > 52) tall.push(describe(el))
      if (box.right > window.innerWidth + 0.5 && !inScroller(el)) outside.push(describe(el))
      if (el.matches('input, select, textarea') && parseFloat(style.fontSize) < 16) zooms.push(describe(el))
    }
    return { scrollWidth: document.documentElement.scrollWidth, small, tall, outside, zooms }
  })
  expect.soft(found.scrollWidth, `${name} (${lang}) scrolls sideways`).toBeLessThanOrEqual(PHONE.width)
  expect.soft(found.small, `${name} (${lang}): controls under 44 px`).toEqual([])
  expect.soft(found.tall, `${name} (${lang}): fields taller than a line`).toEqual([])
  expect.soft(found.outside, `${name} (${lang}): controls off the screen`).toEqual([])
  expect.soft(found.zooms, `${name} (${lang}): fields under 16 px`).toEqual([])
}

/** The same screen with a keyboard up: the focused field and its form's buttons. */
async function checkWithKeyboard(page: Page, name: string, lang: Lang, field: Locator) {
  await page.setViewportSize(KEYBOARD)
  await field.focus()
  await check(page, `${name}-keyboard`, lang, { fullPage: false })
  await page.setViewportSize(PHONE)
}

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
  page = await browser.newPage({ viewport: PHONE, locale: 'en-US' })
  page.on('dialog', (dialog) => void dialog.dismiss())
  await signUp(page)
  await seed()
})

test.afterAll(async () => {
  await page.close()
})

test('auth: log in and sign up, in both languages', async ({ browser }) => {
  // A page of its own, never logged in
  const loggedOut = await browser.newPage({ viewport: PHONE, locale: 'en-US' })
  try {
    await loggedOut.goto('/')
    for (const lang of ['en', 'ro'] as const) {
      await switchLanguage(loggedOut, lang)
      const password = loggedOut.locator('input[type="password"]')
      await expect(password).toBeVisible()
      await check(loggedOut, '90-phone-login', lang)
      await checkWithKeyboard(loggedOut, '90-phone-login', lang, password)
      const toSignUp = loggedOut.getByRole('button', { name: TEXT[lang].toSignUp })
      await toSignUp.click()
      await expect(toSignUp).toHaveCount(0)
      await check(loggedOut, '90-phone-signup', lang)
      await loggedOut.reload()
    }
  } finally {
    await loggedOut.close()
  }
})

test('the first-run setup, every step, in both languages', async () => {
  await page.goto('/')
  for (const lang of ['en', 'ro'] as const) {
    await switchLanguage(page, lang)
    for (const step of ['units', 'target', 'food', 'workout']) {
      await page.evaluate((value) => sessionStorage.setItem('haki_onboarding', value), step)
      await page.reload()
      await expect(page.locator('section.onboarding')).toBeVisible()
      await check(page, `91-phone-setup-${step}`, lang)
      if (step === 'target') {
        // Every daily target in view, none scrolled past the card's edge
        const card = (await page.locator('section.onboarding').boundingBox())!
        for (const pick of await page.locator('.onboarding-picks button').all()) {
          const box = (await pick.boundingBox())!
          expect.soft(box.x + box.width, `${await pick.textContent()} in the card`).toBeLessThanOrEqual(card.x + card.width)
        }
      }
    }
    await page.evaluate(() => sessionStorage.removeItem('haki_onboarding'))
    await page.reload()
    await expect(page.locator('section.onboarding')).toHaveCount(0)
  }
})

test('Today opens without jumping: layout shift under 0.1', async ({ browser }) => {
  // A page of its own with the same session, watching shifts from the start
  const opening = await browser.newPage({ viewport: PHONE, locale: 'en-US', storageState: await page.context().storageState() })
  try {
    await opening.addInitScript(() => {
      const w = window as unknown as { shift: number }
      w.shift = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as unknown as { value: number; hadRecentInput: boolean }
          if (!shift.hadRecentInput) w.shift += shift.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await opening.goto('/')
    await expect(opening.locator('section.summary')).toBeVisible()
    await expect(opening.locator('button.week-summary')).toBeVisible()
    await opening.waitForLoadState('networkidle')
    await opening.evaluate(async () => {
      await document.fonts.ready
    })
    const shift = await opening.evaluate(() => (window as unknown as { shift: number }).shift)
    expect(shift).toBeLessThan(0.1)
  } finally {
    await opening.close()
  }
})

for (const lang of ['en', 'ro'] as const) {
  test(`every screen in ${lang === 'en' ? 'English' : 'Romanian'}`, async () => {
    test.slow()
    await page.goto('/')
    await switchLanguage(page, lang)
    const text = TEXT[lang]

    // Today, its entries, the edit form, the week
    await tab(0).click()
    await expect(page.locator('section.summary')).toBeVisible()
    // The day's meals loaded: each one either folded to a line or open
    await expect(page.locator('button.meal-line, section.meal').first()).toBeVisible()
    await check(page, '92-phone-today', lang)
    // The meal open by itself depends on the hour, and in the evening it is
    // Snacks, whose only entry is a quick one: open one with a food to edit
    if ((await page.locator('section.meal button.entry-open').count()) === 0) {
      await page.locator('button.meal-line').first().click()
    }
    await page.locator('section.meal button.entry-open').first().click()
    await expect(page.locator('section.meal form')).toBeVisible()
    await check(page, '92-phone-today-edit', lang)
    await checkWithKeyboard(page, '92-phone-today-edit', lang, page.locator('section.meal form input').first())
    await page.keyboard.press('Escape')
    await page.locator('button.week-summary').click()
    await expect(page.locator('.week-hero')).toBeVisible()
    await check(page, '92-phone-week', lang)

    // Foods: one's own, a new one, the catalog
    await tab(1).click()
    await expect(page.locator('.foods-card').getByText('Chicken breast, grilled, skinless')).toBeVisible()
    await check(page, '93-phone-foods', lang)
    await page.getByRole('button', { name: text.newFood }).click()
    await expect(page.locator('.foods-card .panel form')).toBeVisible()
    await check(page, '93-phone-foods-new', lang)
    await checkWithKeyboard(page, '93-phone-foods-new', lang, page.locator('form input').first())
    await tab(0).click()
    await tab(1).click()
    await page.getByRole('button', { name: text.fromCatalog }).click()
    await page.getByLabel(text.searchCatalog).fill('chicken')
    await expect(page.locator('.catalog-picker li').first()).toBeVisible()
    await check(page, '93-phone-foods-catalog', lang)

    // Workouts: the list, one, its editor, and a draft kept
    await tab(2).click()
    await expect(page.locator('.workout-card').first()).toBeVisible()
    await check(page, '94-phone-workouts', lang)
    await page.locator('.workout-card').first().click()
    await page.getByRole('button', { name: text.edit, exact: true }).waitFor()
    await check(page, '94-phone-workout-detail', lang)
    await page.getByRole('button', { name: text.edit, exact: true }).click()
    await expect(page.locator('fieldset.exercise-block').first()).toBeVisible()
    await check(page, '94-phone-workout-edit', lang)
    await checkWithKeyboard(page, '94-phone-workout-edit', lang, page.locator('.set-row input').first())
    await tab(0).click()
    await tab(2).click()
    await page.getByRole('button', { name: text.newWorkout }).click()
    const block = page.locator('fieldset.exercise-block').first()
    await block.getByRole('searchbox').fill('Genuflex')
    await block.getByRole('list').first().getByRole('button').first().click()
    await block.locator('.set-row input').first().fill('100')
    await tab(0).click()
    await tab(2).click()
    await expect(block).toBeVisible()
    await check(page, '94-phone-workout-draft', lang)
    await page.getByRole('button', { name: text.discard, exact: true }).last().click()

    // Programs: the list, one, its editor
    await tab(3).click()
    await expect(page.locator('.workout-card').first()).toBeVisible()
    await check(page, '95-phone-programs', lang)
    await page.locator('.workout-card').first().click()
    await page.getByRole('button', { name: text.edit, exact: true }).waitFor()
    await check(page, '95-phone-program-detail', lang)
    await page.getByRole('button', { name: text.edit, exact: true }).click()
    await expect(page.locator('fieldset.exercise-block').first()).toBeVisible()
    await check(page, '95-phone-program-editor', lang)
    await checkWithKeyboard(page, '95-phone-program-editor', lang, page.locator('fieldset.exercise-block input').first())

    // Profile and credits
    await tab(4).click()
    await expect(page.locator('.profile-email')).not.toBeEmpty()
    await expect(page.locator('.profile-target .profile-number')).toHaveText('2200')
    await check(page, '96-phone-profile', lang)
    await page.getByRole('button', { name: text.credits }).click()
    // However many catalog sources there are: the layout is what is checked here
    await expect(page.locator('.credit').first()).toBeVisible()
    await check(page, '96-phone-credits', lang)
    await tab(0).click()
  })
}
