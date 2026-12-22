/**
 * Counting what a user does in an end-to-end test, for the tap budgets in
 * tap-budgets.e2e.ts. Not a test file itself (only *.e2e.ts are).
 *
 * The rule, one action each:
 * - a tap on anything (a button, a chip, a row, a tick);
 * - typing a value into a field, however long the value;
 * - the tap that focuses that field, unless it already has the focus (the
 *   app focused it, e.g. the grams of an entry being changed);
 * - clearing a value already in the field (select all or delete), unless
 *   the app selected it, so that typing replaces it (the entry's grams
 *   again);
 * - a key press (Enter, the phone keyboard's Go).
 * Scrolling, waiting and reading are free.
 */
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

export class Taps {
  private readonly actions: string[] = []

  constructor(private readonly page: Page) {}

  /** How many actions so far. */
  get count(): number {
    return this.actions.length
  }

  /** One tap on a target, named for the failure message. */
  async tap(target: Locator, what: string): Promise<void> {
    await target.click()
    this.actions.push(`tap ${what}`)
  }

  /**
   * A value typed into a field: one action, plus one to focus it first,
   * plus one to clear what it holds unless the app selected it.
   */
  async type(field: Locator, value: string, what: string): Promise<void> {
    const focused = await field.evaluate((element) => element === document.activeElement)
    if (!focused) {
      // A real tap, so whatever the app does on focus happens
      await field.click()
      this.actions.push(`tap ${what}`)
    }
    if ((await field.inputValue()) !== '') {
      // Whether the value is selected, asked of the field itself: one
      // character typed replaces it only then. (A number field has no
      // selectionStart to read.) fill() below types the value either way.
      await this.page.keyboard.insertText('7')
      if ((await field.inputValue()) !== '7') this.actions.push(`clear ${what}`)
    }
    await field.fill(value)
    this.actions.push(`type ${what}`)
  }

  /** One key on the keyboard, e.g. Enter. */
  async press(key: string): Promise<void> {
    await this.page.keyboard.press(key)
    this.actions.push(`press ${key}`)
  }

  /**
   * Fails when the flow took more actions than its budget, saying which
   * flow, the budget, the count and every action. Also prints the count,
   * so a run shows how much room each flow has left.
   */
  expectWithin(flow: string, budget: number): void {
    const line = `${flow}: ${this.count} actions, budget ${budget} (${this.actions.join(' → ')})`
    console.log(`tap budget · ${line}`)
    expect(this.count, `Over the tap budget: ${line}`).toBeLessThanOrEqual(budget)
  }
}
