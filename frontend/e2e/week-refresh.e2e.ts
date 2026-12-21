/**
 * Today's "This week" line follows what is done on Today, without a
 * reload: logging, changing and deleting food, and Undo.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { api, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function week(): Locator {
  return page.locator('button.week-summary')
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  const { status } = await api(page, 'POST', '/foods', {
    name: 'Apple',
    calories_per_100g: 52,
    protein_per_100g: 0.3,
    carbs_per_100g: 14,
    fat_per_100g: 0.2,
  })
  expect(status).toBe(201)
  await page.reload()
})

test.afterAll(async () => {
  await page.close()
})

test('the week line follows logging, changing, deleting and Undo', async () => {
  await expect(week()).toContainText('Nothing logged yet')

  // Logged: one day with 52 kcal
  const logger = page.locator('section.logger')
  await logger.getByPlaceholder('Search a food').fill('apple')
  const apple = logger.locator('li.result', { hasText: /^Apple/ }).first()
  await apple.locator('.result-head').click()
  await apple.getByRole('button', { name: 'Add 52 kcal' }).click()
  await expect(week()).toContainText('52 kcal a day on average')

  // Changed to 200 g
  await page.getByRole('button', { name: 'Change Apple 100 g' }).click()
  await page.getByRole('form', { name: 'Change Apple' }).getByLabel('Grams of Apple').fill('200')
  await page.keyboard.press('Enter')
  await expect(week()).toContainText('104 kcal a day on average')

  // Deleted, then back with Undo
  await page.getByRole('button', { name: 'Delete Apple' }).click()
  await expect(week()).toContainText('Nothing logged yet')
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect(week()).toContainText('104 kcal a day on average')
})
