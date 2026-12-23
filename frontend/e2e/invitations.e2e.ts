/**
 * Invitations, with the flag faked on (it is off everywhere): the plate in
 * Profile for an account that may invite (make a link, copy it, take one
 * back, the limit and a gone one), and the sign-up screens: an invitation
 * link leads to sign-up, a link cut short says so, sign-up without one
 * says the beta is by invitation, and an expired, used or taken-back code
 * gets one plain answer. The API's own rules are tested in the backend.
 */
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import { SHOTS, signUp } from './helpers'

const CODE = 'k'.repeat(43)
const LINK = `https://haki.test/invite#code=${CODE}`

type Open = { id: number; created_at: string; expires_at: string }

/** The account as the API says, but allowed to invite. */
async function mayInvite(page: Page) {
  await page.route('**/api/auth/me', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), can_invite: true } })
  })
}

/** The invitations endpoints, kept here; `answer` overrides one call. */
async function fakeInvitations(page: Page) {
  const open: Open[] = []
  let next = 1
  const state = { open, answer: null as null | ((route: Route) => Promise<void>) }
  const handle = async (route: Route) => {
    if (state.answer) {
      const answer = state.answer
      state.answer = null
      return answer(route)
    }
    const method = route.request().method()
    if (method === 'GET') return route.fulfill({ json: [...open].reverse() })
    if (method === 'POST') {
      const made = {
        id: next++,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }
      open.push(made)
      return route.fulfill({ status: 201, json: { ...made, link: LINK } })
    }
    const id = Number(route.request().url().split('/').pop())
    const index = open.findIndex((item) => item.id === id)
    if (index === -1) return route.fulfill({ status: 404, json: { detail: 'gone', code: 'invitation_not_found' } })
    open.splice(index, 1)
    return route.fulfill({ status: 204 })
  }
  await page.route('**/api/auth/me/invitations', handle)
  await page.route('**/api/auth/me/invitations/*', handle)
  return state
}

/** Sign-up needs an invitation: what /features says while the flag is on. */
async function invitationsOn(page: Page) {
  await page.route('**/api/features', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), invitations: true } })
  })
}

test('Profile: make a link, copy it, take it back; the limit and a gone one', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  const page = await context.newPage()
  // The test stack is plain http, where a browser has no clipboard: a
  // stand-in keeps what is copied, or refuses when told to
  await page.addInitScript(() => {
    const kept = window as unknown as { copied?: string; copyFails?: boolean }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (kept.copyFails) throw new Error('not allowed')
          kept.copied = text
        },
      },
    })
  })
  await signUp(page)
  await mayInvite(page)
  const fake = await fakeInvitations(page)
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Profile' }).click()
  const plate = page.getByRole('region', { name: 'Invite someone' })
  await expect(plate.getByText('No open invitations.', { exact: false })).toBeVisible()

  await plate.getByRole('button', { name: 'Make an invitation link' }).click()
  const link = plate.getByLabel('Your new link')
  await expect(link).toHaveValue(LINK)
  await expect(plate.getByText('it is shown only this once', { exact: false })).toBeVisible()
  await expect(plate.getByText(/^Open until .* · the link above$/)).toBeVisible()
  await plate.getByRole('button', { name: 'Copy link' }).click()
  await expect(plate.getByText('Copied.', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(LINK)
  // No clipboard allowed: said, and the link is there to copy by hand
  await page.evaluate(() => {
    ;(window as unknown as { copyFails?: boolean }).copyFails = true
  })
  await plate.getByRole('button', { name: 'Copy link' }).click()
  await expect(plate.getByText('Could not copy it here', { exact: false })).toBeVisible()
  await expect(link).toHaveValue(LINK)
  await plate.screenshot({ path: `${SHOTS}/invitations-profile-390-en.png` })

  // Take back: asked first, then the link goes too
  await plate.getByRole('button', { name: /^Take back the invitation open until / }).click()
  await expect(plate.getByText('Its link stops working. Sure?')).toBeVisible()
  await plate.getByRole('button', { name: 'Yes, take it back' }).click()
  await expect(plate.getByText('Taken back: that link no longer works.')).toBeVisible()
  await expect(link).toHaveCount(0)
  await expect(plate.getByText('No open invitations.', { exact: false })).toBeVisible()
  expect(fake.open).toHaveLength(0)

  // Too many open: the API's 409, said in the plate
  fake.answer = (route) =>
    route.fulfill({ status: 409, json: { detail: 'limit', code: 'invitation_limit' } })
  await plate.getByRole('button', { name: 'Make an invitation link' }).click()
  await expect(plate.getByText('You have too many open invitations', { exact: false })).toBeVisible()

  // Used meanwhile: the 404 is said, and the list shows how it is now
  await plate.getByRole('button', { name: 'Make an invitation link' }).click()
  await expect(link).toHaveValue(LINK)
  await expect(plate.getByText(/^Open until .* · the link above$/)).toBeVisible()
  fake.open.length = 0
  await plate.getByRole('button', { name: /^Take back / }).click()
  await plate.getByRole('button', { name: 'Yes, take it back' }).click()
  await expect(plate.getByText('That invitation is no longer open.')).toBeVisible()
  await expect(plate.getByText('No open invitations.', { exact: false })).toBeVisible()
  await context.close()
})

test('Profile: no plate for an account that may not invite', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  await signUp(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Profile' }).click()
  await expect(page.getByRole('heading', { name: 'Preferences' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Invite someone' })).toHaveCount(0)
  await page.close()
})

test('Profile on a computer: the plate under the target (RO)', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ro-RO' })
  await signUp(page)
  await mayInvite(page)
  await fakeInvitations(page)
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Profil' }).click()
  const plate = page.getByRole('region', { name: 'Invită pe cineva' })
  await plate.getByRole('button', { name: 'Fă un link de invitație' }).click()
  await expect(plate.getByLabel('Linkul tău nou')).toHaveValue(LINK)
  await expect(plate.getByText(/^Deschisă până pe .* · linkul de mai sus$/)).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/invitations-profile-1440-ro.png` })
  await page.close()
})

test('sign-up: by invitation only, a link that leads to it, one cut short, one no longer good (RO, 320)', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ro-RO' })
  // An address of its own, for the login rate limit (as signUp does)
  await context.setExtraHTTPHeaders({ 'X-Forwarded-For': `10.${[...randomBytes(3)].join('.')}` })
  const page = await context.newPage()
  await invitationsOn(page)

  // No link: the login form as always; sign-up says why it needs one
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Bine ai revenit' })).toBeVisible()
  await page.getByRole('button', { name: 'Ești nou? Fă-ți un cont' }).click()
  await expect(page.getByText('Haki e într-un beta închis', { exact: false })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/invitations-signup-closed-320-ro.png` })

  // A link cut short: sign-up, and what to do
  await page.goto('/invite')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Fă-ți un cont' })).toBeVisible()
  await expect(page.getByText('Linkului de invitație îi lipsește finalul', { exact: false })).toBeVisible()

  // The whole link: sign-up, the code out of the address, sent with it
  await page.goto(`/invite#code=${CODE}`)
  await expect(page).toHaveURL(/\/$/)
  expect(page.url()).not.toContain(CODE)
  await expect(page.getByRole('heading', { name: 'Fă-ți un cont' })).toBeVisible()
  await expect(page.getByText('Ai o invitație.', { exact: false })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/invitations-signup-invited-320-ro.png` })
  // A reload keeps it (this tab only)
  await page.reload()
  await expect(page.getByText('Ai o invitație.', { exact: false })).toBeVisible()

  // Expired, used, taken back or unknown: one answer, by the API's design
  let sent: unknown = null
  await page.route('**/api/auth/signup', async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ status: 400, json: { detail: 'invalid', code: 'invalid_invitation' } })
  })
  const email = `e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Parolă').fill(randomBytes(16).toString('hex'))
  await page.getByRole('button', { name: 'Creează contul', exact: true }).click()
  await expect(page.getByText('Invitația nu mai merge: a expirat, a fost deja folosită sau a fost retrasă.', { exact: false })).toBeVisible()
  expect(sent).toMatchObject({ email, invitation: CODE })
  // The code is of no more use: no longer said to be there
  await expect(page.getByText('Ai o invitație.', { exact: false })).toHaveCount(0)
  await page.screenshot({ path: `${SHOTS}/invitations-signup-invalid-320-ro.png` })
  await context.close()
})

test('sign-up from an invitation link makes the account (EN, 390)', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  await context.setExtraHTTPHeaders({ 'X-Forwarded-For': `10.${[...randomBytes(3)].join('.')}` })
  const page = await context.newPage()
  let sent: { invitation?: string } | null = null
  // The flag is off on this stack: the API ignores the code, the form sends it
  await page.route('**/api/auth/signup', async (route) => {
    sent = route.request().postDataJSON()
    await route.continue()
  })

  await page.goto(`/invite#code=${CODE}`)
  await expect(page.getByText('You have an invitation.', { exact: false })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/invitations-signup-invited-390-en.png` })
  await page.getByLabel('Email').fill(`e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`)
  await page.getByLabel('Password').fill(randomBytes(16).toString('hex'))
  await page.getByRole('button', { name: 'Sign up', exact: true }).click()

  // Logged in: the setup that follows a new account
  await expect(page.getByRole('heading', { name: 'Create your account' })).toHaveCount(0)
  expect(sent).toMatchObject({ invitation: CODE })
  expect(await page.evaluate(() => sessionStorage.getItem('haki_invitation'))).toBeNull()
  await context.close()
})
