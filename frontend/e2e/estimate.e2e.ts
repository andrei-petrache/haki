/**
 * Haki's own estimates (the Romanian staples, a catalog source flagged
 * estimated) say so where they are picked: "Haki estimate" next to the
 * food, and a note on what it means. USDA's measured foods carry no tag.
 * A copy keeps it while its values are the catalog's, and its entries too.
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
  await tab('Nutrition').click()
  await page.getByRole('button', { name: 'From the catalog' }).click()
  await page.getByLabel('Search the catalog').fill('ciorba de burta')

  const picker = page.locator('.catalog-picker')
  await expect(picker.locator('li', { hasText: 'Tripe sour soup' })).toContainText('Haki estimate')
  await expect(picker.locator('.estimate-note')).toBeVisible()

  await page.getByLabel('Search the catalog').fill('branza feta')
  await expect(picker.locator('li', { hasText: 'Feta cheese' }).first()).toBeVisible()
  await expect(picker.locator('.estimate-tag')).toHaveCount(0)
})

test('a staple once added: tagged on Today, its chip, Foods; a rename keeps it, an edited value clears it', async () => {
  await tab('Today').click()
  const logger = page.locator('section.logger')
  await logger.getByPlaceholder('Search a food').fill('ciorba de burta')
  const soup = logger.locator('li.result', { hasText: 'Tripe sour soup' }).first()
  await soup.locator('.result-head').click()
  await soup.getByRole('button', { name: /^Add \d+ kcal$/ }).click()

  // The entry, and the copy among "Yours" and as a chip (named in both
  // languages: "Tripe sour soup (Ciorbă de burtă)")
  const entry = page.getByRole('button', { name: /^Change Tripe sour soup.* \d+ g, Haki estimate$/ })
  await expect(entry).toContainText('Haki estimate')
  await logger.getByPlaceholder('Search a food').fill('')
  await expect(page.locator('.chip-row').getByRole('button', { name: /Tripe sour soup.*, Haki estimate$/ })).toBeVisible()
  await expect(page.locator('.chip-legend')).toHaveText('≈ Haki estimate')
  await logger.getByPlaceholder('Search a food').fill('ciorba')
  await expect(logger.locator('li.result', { hasText: 'Tripe sour soup' }).first()).toContainText('Haki estimate')
  await logger.getByPlaceholder('Search a food').fill('')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `${SHOTS}/85-estimate-entry-phone.png`, fullPage: true })

  // Foods: tagged; renamed, still the catalog's values: still an estimate
  await tab('Nutrition').click()
  const row = () => page.locator('.food-list li', { hasText: /Tripe sour soup|My tripe soup/ })
  await expect(row()).toContainText('Haki estimate')
  await expect(page.locator('.estimate-note')).toBeVisible()
  // Opened, the row is the edit form: its name is only an input's value
  const form = page.locator('.food-list li.food-editing')
  await row().locator('button.food-open').click()
  await form.getByLabel('Name').fill('My tripe soup')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(row()).toContainText('My tripe soup')
  await expect(row()).toContainText('Haki estimate')

  // A value changed to the label's: the user's own numbers now
  await row().locator('button.food-open').click()
  const kcal = form.getByLabel('Calories (kcal)')
  await kcal.fill(String(Number(await kcal.inputValue()) + 5))
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(row().locator('button.food-open')).toBeVisible()
  await expect(row().locator('.estimate-tag')).toHaveCount(0)
  await expect(page.locator('.estimate-note')).toHaveCount(0)

  // And its entry follows the food
  await tab('Today').click()
  const changed = page.getByRole('button', { name: /^Change My tripe soup.* \d+ g$/ })
  await expect(changed).toBeVisible()
  await expect(changed.locator('.estimate-tag')).toHaveCount(0)
})

test('in Romanian too', async () => {
  await page.evaluate(() => localStorage.setItem('haki_locale', 'ro'))
  await page.reload()
  const logger = page.locator('section.logger')
  await expect(logger).toBeVisible()
  // Another staple: the soup is theirs by now (copied above), and the
  // catalog no longer lists one of theirs
  await logger.getByPlaceholder(/Caută/).fill('sarmale')
  await expect(logger.locator('li.result', { hasText: 'Sarmale în foi de varză' })).toContainText('Estimare Haki')
  await expect(logger.locator('.estimate-note')).toContainText('nu măsurate')
})
