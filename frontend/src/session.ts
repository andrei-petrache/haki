/** Where the token lives, shared by every tab of this browser. */
export const TOKEN_KEY = 'haki_token'

/**
 * After the server rejected `rejected` (401): the token this tab should carry
 * on with, or null to log out. Another tab may have stored a newer token
 * meanwhile (a password change signs the old one out): then this tab takes
 * it up instead of logging out, and the stored one is left alone. Only the
 * rejected token itself is ever removed from storage.
 */
export function afterRejected(storage: Pick<Storage, 'getItem' | 'removeItem'>, rejected: string): string | null {
  const stored = storage.getItem(TOKEN_KEY)
  if (stored && stored !== rejected) return stored
  if (stored === rejected) storage.removeItem(TOKEN_KEY)
  return null
}

/**
 * Whether this tab's session is over now that storage holds `stored`:
 * logged out (null), or another account logged in. The same account's new
 * token (a renewal, a password change) does not end it. A token whose
 * account cannot be read ends it unless it is this tab's own.
 */
export function endedElsewhere(own: string, stored: string | null): boolean {
  if (stored === own) return false
  if (stored === null) return true
  const account = tokenSubject(own)
  return account === null || tokenSubject(stored) !== account
}

/** One change to storage, as a storage event reports it. */
export type StorageChange = { local: boolean; key: string | null; newValue: string | null }

/**
 * Whether a change another tab made to storage ends this tab's session.
 * Judged on the change itself (its new value), not on what storage holds
 * when the event arrives: a logout and a new login can both land before
 * this tab looks, and it would carry on as the old account. A null key is
 * storage cleared altogether.
 */
export function changeEndsSession(own: string, change: StorageChange): boolean {
  if (!change.local || (change.key !== TOKEN_KEY && change.key !== null)) return false
  return endedElsewhere(own, change.key === null ? null : change.newValue)
}

/**
 * The account a token belongs to: its "sub" claim (the user id), read from
 * the payload without verifying anything. Only to compare, e.g. that the
 * offline queue sends an account's entries with that account's token; the
 * server is what checks tokens. Null for anything that is not a JWT.
 */
export function tokenSubject(token: string): string | null {
  const sub = claims(token)?.sub
  return typeof sub === 'string' || typeof sub === 'number' ? String(sub) : null
}

/** A JWT's payload, unverified; null for anything that is not one. */
function claims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))
    const value: unknown = JSON.parse(json)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const DAY_S = 24 * 60 * 60

/** When a token was issued and when it expires, in the server's seconds since 1970; null if unknown. */
export function tokenTimes(token: string): { issued: number; expires: number } | null {
  const c = claims(token)
  if (!c || typeof c.iat !== 'number' || typeof c.exp !== 'number') return null
  return { issued: c.iat, expires: c.exp }
}

/** How long a token lasts from issue to expiry, in seconds: the server's own clock, none of the device's. */
function lifetime(token: string): number | null {
  const times = tokenTimes(token)
  return times && times.expires - times.issued
}

/**
 * Whether to ask for a renewed token, `heldMs` after this device first
 * saw it: a day on, or half its lifetime, whichever comes first. Measured
 * on this device's clock from when it got the token, never against the
 * token's own times: a clock that is days off neither stops renewals nor
 * asks for one every time. Never for a token without times.
 */
export function renewalDue(token: string, heldMs: number): boolean {
  const life = lifetime(token)
  if (life === null) return false
  const held = heldMs / 1000
  return held > DAY_S || held > life / 2
}

/**
 * Store a renewed token, only if storage still holds the one sent: else
 * another tab renewed, changed the password or logged out meanwhile, and
 * writing would undo that. True when it was stored.
 */
export function keepRenewed(storage: Pick<Storage, 'getItem' | 'setItem'>, sent: string, fresh: string): boolean {
  if (storage.getItem(TOKEN_KEY) !== sent) return false
  storage.setItem(TOKEN_KEY, fresh)
  return true
}

/**
 * Whether the session reaches its longest within a day: the renewed token
 * lasts less than a day and less than the one it replaced, i.e. the server
 * cut it to the session's end, and renewing again will not move that.
 * Judged on the server's times only, so a wrong device clock cannot end it.
 */
export function endsSoon(sent: string, fresh: string): boolean {
  const before = lifetime(sent)
  const after = lifetime(fresh)
  return before !== null && after !== null && after < DAY_S && after < before
}
