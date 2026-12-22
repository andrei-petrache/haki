/**
 * The progress screen, on a phone: this month's totals, the weeks' volume
 * and an exercise's record from logged workouts, read with the arrow keys.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SHOTS, api, deleteEverything, signUp } from './helpers'

let page: Page

function day(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
  const { body } = await api(page, 'POST', '/exercises', { name: 'Barbell Squat' })
  for (const [offset, weight_kg] of [
    [-14, 60],
    [-7, 65],
    [0, 70],
  ]) {
    const { status } = await api(page, 'POST', '/workouts', {
      performed_on: day(offset),
      note: null,
      exercises: [{ exercise_id: (body as { id: number }).id, sets: [{ reps: 10, weight_kg }] }],
    })
    expect(status).toBe(201)
  }
})

test.afterAll(async () => {
  await deleteEverything(page)
  await page.close()
})

test('shows the weeks and the record, and reads them by keyboard', async () => {
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Workouts' }).click()
  await page.getByRole('button', { name: 'Your progress' }).click()

  await expect(page.getByText('+10 kg')).toBeVisible()
  await expect(page.locator('.progress-best')).toContainText('10 × 70 kg')
  const weeks = page.getByRole('slider', { name: 'Volume by week' })
  await expect(weeks).toHaveAttribute('aria-valuetext', /700 kg/)
  await weeks.press('ArrowLeft')
  await expect(weeks).toHaveAttribute('aria-valuetext', /650 kg/)
  const line = page.getByRole('slider', { name: 'Barbell Squat, the top set of each day' })
  await line.press('Home')
  await expect(line).toHaveAttribute('aria-valuetext', /10 × 60 kg/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  // The narrowest phone, in Romanian, whose words are longer
  await page.setViewportSize({ width: 320, height: 640 })
  await page.evaluate(() => localStorage.setItem('haki_locale', 'ro'))
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Antrenamente' }).click()
  await page.getByRole('button', { name: 'Progresul tău' }).click()
  await expect(page.getByRole('slider').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: `${SHOTS}/97-progress-phone.png`, fullPage: true })
})
