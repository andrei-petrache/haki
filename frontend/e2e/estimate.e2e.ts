/**
 * Haki's own estimates (the Romanian staples, a catalog source flagged
 * estimated) say so where they are picked: "Haki estimate" next to the
 * food, and a note on what it means. USDA's measured foods carry no tag.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function tab(name: string): Locator {
  return page.getByRole('navigation').getByRole('button', { name, exact: true })
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
})

test.afterAll(async () => {
  await page.close()
})

test('search on Today: an estimate is tagged and explained, a USDA food is not', async () => {
  const logger = page.locator('section.logger')
  await logger.getByPlaceholder('Search a food').fill('ciorba de burta')

  const soup = logger.locator('li.result', { hasText: 'Tripe sour soup' })
  await expect(soup).toContainText('Haki estimate')
  await expect(logger.locator('.estimate-note')).toContainText('not measured')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/83-estimate-search-phone.png` })

  await logger.getByPlaceholder('Search a food').fill('feta')
  await expect(logger.locator('li.result', { hasText: 'Feta cheese' }).first()).toBeVisible()
  await expect(logger.locator('.estimate-tag')).toHaveCount(0)
  await expect(logger.locator('.estimate-note')).toHaveCount(0)
  await logger.getByPlaceholder('Search a food').fill('')
})

test('the catalog on Foods: the same tag and note', async () => {
  await tab('Foods').click()
  await page.getByRole('button', { name: 'From the catalog' }).click()
  await page.getByLabel('Search the catalog').fill('ciorba de burta')

  const picker = page.locator('.catalog-picker')
  await expect(picker.locator('li', { hasText: 'Tripe sour soup' })).toContainText('Haki estimate')
  await expect(picker.locator('.estimate-note')).toBeVisible()

  await page.getByLabel('Search the catalog').fill('branza feta')
  await expect(picker.locator('li', { hasText: 'Feta cheese' }).first()).toBeVisible()
  await expect(picker.locator('.estimate-tag')).toHaveCount(0)
})

test('in Romanian too', async () => {
  await page.evaluate(() => localStorage.setItem('haki_locale', 'ro'))
  await page.reload()
  const logger = page.locator('section.logger')
  await expect(logger).toBeVisible()
  await logger.getByPlaceholder(/Caută/).fill('ciorba de burta')
  await expect(logger.locator('li.result', { hasText: 'Ciorbă de burtă' })).toContainText('Estimare Haki')
  await expect(logger.locator('.estimate-note')).toContainText('nu măsurate')
})
