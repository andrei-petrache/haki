/**
 * Quick add starts on the meal open on Today, like the food logger, not on
 * Breakfast at every hour. At 13:00 Today opens Lunch: a quick entry goes
 * there and shows in the open card. (It went to Breakfast, folded away,
 * so e2e tests failed whenever they ran after 11:00 UTC.)
 */
import { expect, test } from '@playwright/test'
import { api, signUp } from './helpers'

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

test('quick add goes to the meal open on Today, whatever the hour', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await signUp(page)
  // Today at 13:00 on this device; timers keep running
  const lunchtime = new Date()
  lunchtime.setHours(13, 0, 0, 0)
  await page.clock.setFixedTime(lunchtime)
  await page.reload()
  await expect(page.getByRole('navigation').getByRole('button').first()).toBeVisible()

  await page.getByRole('button', { name: 'Just kcal' }).click()
  const quick = page.getByRole('form', { name: 'Quick add' })
  await expect(quick.getByRole('combobox')).toHaveValue('lunch')
  await quick.getByLabel('What (optional)').fill('Espresso')
  await quick.getByLabel('Calories (kcal)').fill('5')
  await quick.getByRole('button', { name: /^Add/ }).click()

  await expect
    .poll(async () => {
      const { body } = await api(page, 'GET', `/entries?date=${localDay(lunchtime)}`)
      return (body as { meal_type: string }[]).map((entry) => entry.meal_type)
    })
    .toEqual(['lunch'])
  await expect(page.locator('section.meal li', { hasText: 'Espresso' })).toBeVisible()
  await page.close()
})
