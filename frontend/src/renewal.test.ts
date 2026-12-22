import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { renewWhenDue } from './renewal'
import { TOKEN_KEY, endsSoon, keepRenewed, renewalDue, tokenTimes } from './session'

const DAY = 24 * 60 * 60
const HOUR_MS = 3600 * 1000
const T = 1_800_000_000

let serial = 0
/** A token with these times; each one different, as if from another second. */
function jwt(payload: object): string {
  serial += 1
  const body = btoa(JSON.stringify({ ...payload, n: serial }))
  return `x.${body.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.y`
}
const week = () => jwt({ sub: '1', iat: T, exp: T + 7 * DAY })

function storage(value: string | null) {
  const data = new Map<string, string>()
  if (value !== null) data.set(TOKEN_KEY, value)
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => void data.set(key, v),
    value: () => data.get(TOKEN_KEY) ?? null,
  }
}

/** A device clock that can be moved on. */
function clock(start = 5_000_000) {
  let now = start
  return { now: () => now, pass: (ms: number) => void (now += ms) }
}

describe('tokenTimes', () => {
  it('reads iat and exp, and nothing from a token without them', () => {
    expect(tokenTimes(jwt({ iat: T, exp: T + DAY }))).toEqual({ issued: T, expires: T + DAY })
    expect(tokenTimes(jwt({ sub: '1' }))).toBeNull()
    expect(tokenTimes('not a token')).toBeNull()
  })
})

describe('renewalDue', () => {
  it('is due a day after this device got a week-long token', () => {
    expect(renewalDue(week(), 23 * HOUR_MS)).toBe(false)
    expect(renewalDue(week(), 25 * HOUR_MS)).toBe(true)
  })

  it('is due at half the lifetime of a short token', () => {
    const short = jwt({ iat: T, exp: T + 3600 })
    expect(renewalDue(short, 29 * 60 * 1000)).toBe(false)
    expect(renewalDue(short, 31 * 60 * 1000)).toBe(true)
  })

  it('is never due for a token without times', () => {
    expect(renewalDue('opaque', 100 * DAY * 1000)).toBe(false)
  })
})

describe('keepRenewed', () => {
  it('stores the new token over the one sent', () => {
    const s = storage('sent')
    expect(keepRenewed(s, 'sent', 'new')).toBe(true)
    expect(s.value()).toBe('new')
  })

  it('drops it when another tab changed the stored token, or logged out', () => {
    const changed = storage('other')
    expect(keepRenewed(changed, 'sent', 'new')).toBe(false)
    expect(changed.value()).toBe('other')
    const loggedOut = storage(null)
    expect(keepRenewed(loggedOut, 'sent', 'new')).toBe(false)
    expect(loggedOut.value()).toBeNull()
  })
})

describe('endsSoon', () => {
  it('is true when the server cut the new token to under a day', () => {
    expect(endsSoon(week(), jwt({ iat: T + DAY, exp: T + DAY + 20 * 3600 }))).toBe(true)
  })

  it('is false for a full new token, whatever the device clock says', () => {
    expect(endsSoon(week(), jwt({ iat: T + 29 * DAY, exp: T + 36 * DAY }))).toBe(false)
  })

  it('is false when every token is short (not cut, only configured so)', () => {
    const short = () => jwt({ iat: T, exp: T + 1800 })
    expect(endsSoon(short(), short())).toBe(false)
  })

  it('is false for tokens without times', () => {
    expect(endsSoon('a', 'b')).toBe(false)
  })
})

describe('renewWhenDue', () => {
  it('always renews at start, and stores the answer', async () => {
    const sent = week()
    const s = storage(sent)
    const renew = vi.fn().mockResolvedValue({ access_token: 'renewed' })

    const result = await renewWhenDue(true, s, clock().now, renew)

    expect(renew).toHaveBeenCalledWith(sent)
    expect(result).toEqual({ outcome: 'renewed', sent, fresh: 'renewed' })
    expect(s.value()).toBe('renewed')
  })

  it('renews again only a day after this tab got the token, whatever its times say', async () => {
    const s = storage(week())
    const c = clock()
    const renew = vi.fn().mockImplementation(async () => ({ access_token: week() }))

    await renewWhenDue(true, s, c.now, renew)
    c.pass(23 * HOUR_MS)
    expect((await renewWhenDue(false, s, c.now, renew)).outcome).toBe('notDue')
    c.pass(2 * HOUR_MS)
    expect((await renewWhenDue(false, s, c.now, renew)).outcome).toBe('renewed')

    expect(renew).toHaveBeenCalledTimes(2)
  })

  it('asks nothing without a token', async () => {
    const renew = vi.fn()

    expect((await renewWhenDue(true, storage(null), clock().now, renew)).outcome).toBe('notDue')

    expect(renew).not.toHaveBeenCalled()
  })

  it('keeps the token on a failure, and asks again next time', async () => {
    const sent = week()
    const s = storage(sent)
    const renew = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new ApiError(503, 'unavailable'))
      .mockResolvedValueOnce({ access_token: 'renewed' })

    expect((await renewWhenDue(true, s, clock().now, renew)).outcome).toBe('failed')
    expect((await renewWhenDue(true, s, clock().now, renew)).outcome).toBe('failed')
    expect(s.value()).toBe(sent)
    expect((await renewWhenDue(true, s, clock().now, renew)).outcome).toBe('renewed')
  })

  it('after a failure at start, tries again at the next occasion, not a day later', async () => {
    const s = storage(week())
    const c = clock()
    const renew = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ access_token: week() })

    expect((await renewWhenDue(true, s, c.now, renew)).outcome).toBe('failed')
    c.pass(60 * 1000)
    // Back online: not forced, yet due
    expect((await renewWhenDue(false, s, c.now, renew)).outcome).toBe('renewed')
    expect((await renewWhenDue(false, s, c.now, renew)).outcome).toBe('notDue')
  })

  it('tells a 401 apart, and stores nothing', async () => {
    const sent = week()
    const s = storage(sent)
    const renew = vi.fn().mockRejectedValue(new ApiError(401, 'expired'))

    expect((await renewWhenDue(true, s, clock().now, renew)).outcome).toBe('rejected')
    expect(s.value()).toBe(sent)
  })

  it('stores no odd answer', async () => {
    const sent = week()
    const s = storage(sent)

    for (const answer of [{}, { access_token: '' }, { access_token: 42 }]) {
      const result = await renewWhenDue(true, s, clock().now, vi.fn().mockResolvedValue(answer))
      expect(result.outcome).toBe('failed')
    }

    expect(s.value()).toBe(sent)
  })

  it('asks once when called again while a renewal is out', async () => {
    const s = storage(week())
    let answer: (value: { access_token: string }) => void = () => {}
    const renew = vi.fn(() => new Promise<{ access_token: string }>((resolve) => (answer = resolve)))

    const first = renewWhenDue(true, s, clock().now, renew)
    const second = renewWhenDue(true, s, clock().now, renew)
    answer({ access_token: 'renewed' })
    await Promise.all([first, second])

    expect(renew).toHaveBeenCalledTimes(1)
    expect(s.value()).toBe('renewed')
  })

  it('does not undo what another tab stored meanwhile', async () => {
    const s = storage(week())
    const renew = vi.fn(async () => {
      s.setItem(TOKEN_KEY, 'from another tab')
      return { access_token: 'renewed' }
    })

    expect((await renewWhenDue(true, s, clock().now, renew)).outcome).toBe('superseded')
    expect(s.value()).toBe('from another tab')
  })
})
