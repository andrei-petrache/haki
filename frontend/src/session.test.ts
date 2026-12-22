import { describe, expect, it } from 'vitest'
import { TOKEN_KEY, afterRejected, changeEndsSession, endedElsewhere, tokenSubject } from './session'

function storage(value: string | null) {
  const data = new Map<string, string>()
  if (value !== null) data.set(TOKEN_KEY, value)
  return {
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => void data.delete(key),
    value: () => data.get(TOKEN_KEY) ?? null,
  }
}

describe('afterRejected', () => {
  it('logs out and forgets the token when it is the one rejected', () => {
    const s = storage('old')
    expect(afterRejected(s, 'old')).toBeNull()
    expect(s.value()).toBeNull()
  })

  it('carries on with a newer token another tab stored, and keeps it', () => {
    const s = storage('new')
    expect(afterRejected(s, 'old')).toBe('new')
    expect(s.value()).toBe('new')
  })

  it('logs out when nothing is stored', () => {
    const s = storage(null)
    expect(afterRejected(s, 'old')).toBeNull()
    expect(s.value()).toBeNull()
  })
})

describe('tokenSubject', () => {
  const jwt = (payload: object) =>
    `x.${btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.y`

  it('reads the account from the payload, without verifying', () => {
    expect(tokenSubject(jwt({ sub: '42', exp: 1 }))).toBe('42')
    expect(tokenSubject(jwt({ sub: 7 }))).toBe('7')
  })

  it('is null for anything that is not a token with a subject', () => {
    expect(tokenSubject('not-a-token')).toBeNull()
    expect(tokenSubject(jwt({ exp: 1 }))).toBeNull()
    expect(tokenSubject('x.%%%.y')).toBeNull()
  })
})

describe('endedElsewhere', () => {
  const jwt = (sub: string, n = 0) => `x.${btoa(JSON.stringify({ sub, n })).replace(/=+$/, '')}.y`

  it('ends on a logout in another tab', () => {
    expect(endedElsewhere(jwt('1'), null)).toBe(true)
  })

  it('ends when another account logged in there', () => {
    expect(endedElsewhere(jwt('1'), jwt('2'))).toBe(true)
  })

  it("carries on with the same account's new token, or its own", () => {
    expect(endedElsewhere(jwt('1'), jwt('1', 1))).toBe(false)
    expect(endedElsewhere(jwt('1'), jwt('1'))).toBe(false)
  })

  it('ends on any change when the account cannot be read', () => {
    expect(endedElsewhere('opaque', 'other opaque')).toBe(true)
    expect(endedElsewhere('opaque', jwt('1'))).toBe(true)
    expect(endedElsewhere(jwt('1'), 'opaque')).toBe(true)
    expect(endedElsewhere('opaque', 'opaque')).toBe(false)
  })
})

describe('changeEndsSession', () => {
  const jwt = (sub: string, n = 0) => `x.${btoa(JSON.stringify({ sub, n })).replace(/=+$/, '')}.y`
  const own = jwt('1')
  const change = (key: string | null, newValue: string | null, local = true) => ({ local, key, newValue })

  it('ends on the token removed, or storage cleared', () => {
    expect(changeEndsSession(own, change(TOKEN_KEY, null))).toBe(true)
    expect(changeEndsSession(own, change(null, null))).toBe(true)
  })

  it('judges the change, not what storage holds later: a removal ends it even if the same account logs in after', () => {
    // The two events of "log out, log in again": the first alone ends it
    expect(changeEndsSession(own, change(TOKEN_KEY, null))).toBe(true)
    expect(changeEndsSession(own, change(TOKEN_KEY, jwt('1', 1)))).toBe(false)
  })

  it("ends on another account's token, not on the same account's", () => {
    expect(changeEndsSession(own, change(TOKEN_KEY, jwt('2')))).toBe(true)
    expect(changeEndsSession(own, change(TOKEN_KEY, jwt('1', 1)))).toBe(false)
  })

  it('ignores other keys and sessionStorage', () => {
    expect(changeEndsSession(own, change('haki_outbox', null))).toBe(false)
    expect(changeEndsSession(own, change(TOKEN_KEY, null, false))).toBe(false)
  })
})
