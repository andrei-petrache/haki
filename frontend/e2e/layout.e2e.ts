/**
 * The app's frame in direction A: bottom navigation on a phone, tabs at
 * the top on a desktop, one Log out on screen, and the dark theme down to
 * the browser's own controls, with a visible keyboard focus; and a set row
 * a thumb can use.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { SHOTS, signUp } from './helpers'

test.describe.configure({ mode: 'serial' })

let page: Page

function tabs(): Locator {
  return page.getByRole('navigation').getByRole('button')
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signUp(page)
})

test.afterAll(async () => {
  await page.close()
})

test('on a phone: five tabs in a bar at the bottom, Log out in Profile', async () => {
  await expect(tabs()).toHaveCount(5)
  for (let i = 0; i < 5; i++) {
    const box = await tabs().nth(i).boundingBox()
    expect(box, `tab ${i}`).not.toBeNull()
    expect(box!.height, `tab ${i} height`).toBeGreaterThanOrEqual(44)
    expect(box!.width, `tab ${i} width`).toBeGreaterThanOrEqual(44)
    // At the bottom of the screen, within it
    expect(box!.y + box!.height, `tab ${i} bottom`).toBeLessThanOrEqual(844)
    expect(box!.y, `tab ${i} top`).toBeGreaterThan(844 - 100)
  }
  await expect(tabs().first()).toHaveAttribute('aria-current', 'page')
  // Wordmark and the day, as words between the arrows, on one row at the top
  const brand = await page.locator('.brand').boundingBox()
  const previous = await page.getByRole('button', { name: 'Previous day' }).boundingBox()
  const label = page.locator('button.day-label')
  await expect(label).toHaveText(/^Today, \d{1,2} [A-Z][a-z]{2}$/)
  expect(Math.abs(brand!.y + brand!.height / 2 - (previous!.y + previous!.height / 2))).toBeLessThan(12)
  expect(previous!.y).toBeLessThan(80)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // The header has no Log out on a phone; Profile has it
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toHaveCount(0)
  await tabs().nth(4).click()
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toHaveCount(1)
  // Profile in cards: Log out with the account at the top, deleting the
  // account last and apart; the language's choice shows whole
  const cards = page.locator('.profile .profile-col > section')
  await expect(cards.first().getByRole('button', { name: 'Log out', exact: true })).toBeVisible()
  await expect(cards.last()).toHaveClass(/danger-zone/)
  const language = page.getByLabel('Language')
  expect(await language.evaluate((select: HTMLSelectElement) => select.scrollWidth <= select.clientWidth + 1)).toBe(true)
  await page.screenshot({ path: `${SHOTS}/28-bottom-nav-phone.png`, fullPage: true })

  // The last content is not hidden under the bar
  await page.getByRole('button', { name: 'Log out', exact: true }).scrollIntoViewIfNeeded()
  const logout = await page.getByRole('button', { name: 'Log out', exact: true }).boundingBox()
  const bar = await page.getByRole('navigation').boundingBox()
  expect(logout!.y + logout!.height).toBeLessThanOrEqual(bar!.y)
})

test('on a desktop: tabs at the top, Log out in the header', async () => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const box = await tabs().first().boundingBox()
  expect(box!.y).toBeLessThan(120)
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toHaveCount(1)
  await expect(page.locator('header').getByRole('button', { name: 'Log out', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
})

test('dark down to native controls, with a visible keyboard focus', async () => {
  await tabs().nth(0).click()
  const day = page.getByLabel('Day', { exact: true })
  const look = await day.evaluate((input) => {
    const style = getComputedStyle(input)
    return { scheme: style.colorScheme, color: style.color, background: style.backgroundColor }
  })
  expect(look.scheme).toContain('dark')
  expect(look.background).toBe('rgb(14, 15, 18)')
  expect(look.color).toBe('rgb(242, 240, 238)')
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(10, 10, 12)')

  // Keyboard focus shows an outline in the focus colour
  await day.focus()
  await page.keyboard.press('Shift+Tab')
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    const style = getComputedStyle(el)
    return { tag: el.tagName, outline: style.outlineStyle, color: style.outlineColor }
  })
  expect(focused.outline).toBe('solid')
  expect(focused.color).toBe('rgb(255, 77, 87)')
  await page.screenshot({ path: `${SHOTS}/29-dark-today-phone.png`, fullPage: true })
})

test('a set row on a phone: labelled, the weight before reps, thumb-sized buttons', async () => {
  await tabs().nth(2).click()
  await page.getByRole('button', { name: 'New workout' }).click()
  const block = page.locator('fieldset.exercise-block').first()
  await block.getByRole('button', { name: '+ Add set' }).click()
  const rows = block.locator('.set-row-wrap')
  await expect(rows).toHaveCount(2)

  // The first row names its cells, in place of the hidden column heads;
  // the rows below only read them out
  const first = rows.nth(0)
  for (const name of ['Last time', 'Weight (kg)', 'Reps']) {
    const label = first.locator('.cell-label', { hasText: name })
    expect((await label.boundingBox())!.width, `${name} shown`).toBeGreaterThan(20)
  }
  for (const label of await rows.nth(1).locator('.cell-label').all()) {
    expect((await label.boundingBox())!.width, 'second row label hidden').toBeLessThanOrEqual(1)
  }

  // The weight, then reps beside it: the order they are typed in, on one line
  const weight = (await first.getByLabel('Weight (kg)', { exact: true }).boundingBox())!
  const reps = (await first.getByLabel('Reps', { exact: true }).boundingBox())!
  expect(weight.x + weight.width).toBeLessThanOrEqual(reps.x)
  expect(Math.abs(weight.y - reps.y)).toBeLessThanOrEqual(1)
  expect(weight.width, 'room to type 102.5').toBeGreaterThanOrEqual(72)

  // Plate buttons, done and remove: all big enough for a thumb
  const buttons = first.getByRole('button')
  await expect(buttons).toHaveCount(4)
  for (const button of await buttons.all()) {
    const box = (await button.boundingBox())!
    const name = await button.getAttribute('aria-label')
    expect(box.width, `${name} width`).toBeGreaterThanOrEqual(40)
    expect(box.height, `${name} height`).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await block.screenshot({ path: `${SHOTS}/30-set-row-phone.png` })

  // A small phone and a narrow window: the weight keeps its room, the plate
  // buttons sit beside the input (level with it), never over it
  for (const width of [320, 360, 375, 560]) {
    await page.setViewportSize({ width, height: 844 })
    for (const row of [rows.nth(0), rows.nth(1)]) {
      const input = (await row.getByLabel('Weight (kg)', { exact: true }).boundingBox())!
      expect(input.width, `room to type 102.5 at ${width}`).toBeGreaterThanOrEqual(72)
      const minus = (await row.locator('.weight-input button.icon').first().boundingBox())!
      const plus = (await row.locator('.weight-input button.icon').last().boundingBox())!
      for (const button of [minus, plus]) {
        expect(Math.abs(button.y + button.height - (input.y + input.height)), `level at ${width}`).toBeLessThanOrEqual(1)
      }
      for (const button of [minus, plus]) {
        const apart = button.x >= input.x + input.width || button.x + button.width <= input.x
        expect(apart, `beside at ${width}`).toBe(true)
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await block.screenshot({ path: `${SHOTS}/31-set-row-narrow-window.png` })
  await page.setViewportSize({ width: 320, height: 844 })
  await block.screenshot({ path: `${SHOTS}/32-set-row-small-phone.png` })
  await page.setViewportSize({ width: 390, height: 844 })
})
