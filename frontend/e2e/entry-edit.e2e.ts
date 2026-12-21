/**
 * Changing a logged food on Today, on a 390 px phone: its name opens the
 * grams and the meal in place, Save says the kcal and offers Undo, Escape
 * leaves it as it was, and an entry deleted elsewhere is said in the form.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page
let appleId: number
let entryId: number

type Entry = { id: number; food_name: string; meal_type: string; grams: number | null }

async function day(): Promise<string> {
  return page.getByLabel('Day', { exact: true }).inputValue()
}

async function entriesToday(): Promise<Entry[]> {
  const { body } = await api(page, 'GET', `/entries?date=${await day()}`)
  return body as Entry[]
}

async function openMeal(name: string) {
  await page
    .locator('section.logger')
    .getByRole('group', { name: 'Add to' })
    .getByRole('button', { name, exact: true })
    .click()
}

function editForm(): Locator {
  return page.getByRole('form', { name: 'Change Apple' })
}

function toast(): Locator {
  return page.locator('.toast')
}

async function logApple(grams: number, meal: string): Promise<number> {
  const { status, body } = await api(page, 'POST', '/entries', {
    food_id: appleId,
    eaten_on: await day(),
    meal_type: meal,
    grams,
  })
  expect(status).toBe(201)
  return (body as { id: number }).id
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  const { status, body } = await api(page, 'POST', '/foods', {
    name: 'Apple',
    calories_per_100g: 52,
    protein_per_100g: 0.3,
    carbs_per_100g: 14,
    fat_per_100g: 0.2,
  })
  expect(status).toBe(201)
  appleId = (body as { id: number }).id
  entryId = await logApple(150, 'lunch')
  await page.reload()
})

test.afterAll(async () => {
  await page.close()
})

test('a tap on the name: grams and meal in place; Save says the kcal, Undo puts it back', async () => {
  await openMeal('Lunch')
  const name = page.getByRole('button', { name: 'Change Apple 150 g' })
  await expect(name).toHaveAttribute('aria-expanded', 'false')
  // Hovered, it stays text (not a filled button): an underline says it opens
  await name.hover()
  expect(await name.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  await name.click()

  const form = editForm()
  await expect(name).toHaveAttribute('aria-expanded', 'true')
  const grams = form.getByLabel('Grams of Apple')
  await expect(grams).toBeFocused()
  await expect(grams).toHaveValue('150')
  await expect(form.getByRole('button', { name: 'Save · 78 kcal' })).toBeVisible()
  await form.getByRole('button', { name: 'More of Apple' }).click()
  await form.getByRole('group', { name: 'Meal' }).getByRole('button', { name: 'Dinner' }).click()
  await expect(form.getByRole('group', { name: 'Meal' }).getByRole('button', { name: 'Dinner' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // 52 kcal per 100 g: 160 g is 83 kcal
  await expect(form.getByRole('button', { name: 'Save · 83 kcal' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  for (const control of [
    form.getByRole('button', { name: 'Less of Apple' }),
    form.getByRole('button', { name: 'More of Apple' }),
    form.getByRole('button', { name: 'Save · 83 kcal' }),
  ]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  await page.screenshot({ path: `${SHOTS}/81-entry-edit-phone.png` })

  await form.getByRole('button', { name: 'Save · 83 kcal' }).click()
  await expect(toast()).toContainText('Changed Apple: 160 g, Dinner.')
  await expect(form).toHaveCount(0)
  // Focus goes to the meal it moved to, not the page's top
  await expect(page.getByRole('button', { name: 'Open Dinner' })).toBeFocused()
  await expect
    .poll(async () => (await entriesToday()).find((e) => e.id === entryId))
    .toMatchObject({ grams: 160, meal_type: 'dinner' })
  await page.screenshot({ path: `${SHOTS}/82-entry-changed-phone.png` })

  await toast().getByRole('button', { name: 'Undo' }).click()
  await expect
    .poll(async () => (await entriesToday()).find((e) => e.id === entryId))
    .toMatchObject({ grams: 150, meal_type: 'lunch' })
})

test('saved in the same meal: focus back on its name, which says the new grams', async () => {
  await openMeal('Lunch')
  await page.getByRole('button', { name: 'Change Apple 150 g' }).click()
  await editForm().getByLabel('Grams of Apple').fill('200')
  await page.keyboard.press('Enter')

  await expect(toast()).toContainText('Changed Apple: 200 g, Lunch.')
  await expect(page.getByRole('button', { name: 'Change Apple 200 g' })).toBeFocused()
  await toast().getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Change Apple 150 g' })).toBeVisible()
})

test('Escape and Cancel leave the entry as it was, focus back on its name', async () => {
  await openMeal('Lunch')
  const name = page.getByRole('button', { name: 'Change Apple 150 g' })
  await name.click()
  await editForm().getByLabel('Grams of Apple').fill('300')
  await page.keyboard.press('Escape')

  await expect(editForm()).toHaveCount(0)
  await expect(name).toBeFocused()
  await name.click()
  await expect(editForm().getByLabel('Grams of Apple')).toHaveValue('150')
  await editForm().getByRole('button', { name: 'Cancel' }).click()
  await expect(editForm()).toHaveCount(0)
  expect((await entriesToday()).find((e) => e.id === entryId)).toMatchObject({ grams: 150, meal_type: 'lunch' })
})

test('no grams, no Save: an empty field or zero cannot be saved', async () => {
  await openMeal('Lunch')
  await page.getByRole('button', { name: 'Change Apple 150 g' }).click()
  const form = editForm()
  await form.getByLabel('Grams of Apple').fill('')
  await expect(form.getByRole('button', { name: /^Save/ })).toBeDisabled()
  await form.getByLabel('Grams of Apple').fill('0')
  await expect(form.getByRole('button', { name: /^Save/ })).toBeDisabled()
  await form.getByLabel('Grams of Apple').fill('90')
  await expect(form.getByRole('button', { name: 'Save · 47 kcal' })).toBeEnabled()
  await page.keyboard.press('Escape')
})

test('an entry deleted elsewhere: the form says so and stays open', async () => {
  await openMeal('Lunch')
  await page.getByRole('button', { name: 'Change Apple 150 g' }).click()
  // Deleted on another device meanwhile
  expect((await api(page, 'DELETE', `/entries/${entryId}`)).status).toBe(204)

  await editForm().getByRole('button', { name: 'More of Apple' }).click()
  await editForm().getByRole('button', { name: /^Save/ }).click()
  await expect(editForm().getByRole('alert')).toHaveText('That entry no longer exists.')
  await expect(editForm()).toBeVisible()
})

test('a quick entry has no grams to change: its name is not a button', async () => {
  const { status } = await api(page, 'POST', '/entries/quick', {
    eaten_on: await day(),
    meal_type: 'snack',
    calories: 120,
    name: 'Cake',
  })
  expect(status).toBe(201)
  await page.reload()
  await openMeal('Snacks')

  const row = page.locator('section.meal li', { hasText: 'Cake' })
  await expect(row).toBeVisible()
  await expect(row.getByRole('button', { name: /^Change/ })).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Delete Cake' })).toBeVisible()
})
