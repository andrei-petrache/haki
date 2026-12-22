import { ApiError, renewToken } from './api'
import { TOKEN_KEY, keepRenewed, renewalDue } from './session'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** What a renewal came to; `renewed` with the token sent and the new one. */
export type Renewal =
  | { outcome: 'renewed'; sent: string; fresh: string }
  // Not due, or no token
  | { outcome: 'notDue' }
  // Offline, 404, 429, 5xx, a timeout or an odd answer: try again next time
  | { outcome: 'failed' }
  // 401: the request's unauthorized handler has dealt with it already
  | { outcome: 'rejected' }
  // Another tab changed the stored token meanwhile; its change stands
  | { outcome: 'superseded' }

// When this tab first saw each token, on the device's clock: a token's age
// is measured from here, never from its own times (a wrong clock)
const seen = new Map<string, number>()
function heldFor(token: string, nowMs: number): number {
  const first = seen.get(token)
  if (first !== undefined) return nowMs - first
  seen.set(token, nowMs)
  return 0
}

// Tokens whose renewal failed: due again at the next occasion (back
// online, a visible page), not a day later
const retry = new Set<string>()

// One renewal at a time in this tab: start, a visible page and "online"
// can come together
let inFlight: Promise<Renewal> | null = null

/**
 * Renew the stored token: always at start (`force`: how long the token sat
 * in storage is unknown, and one request is cheap), else when this tab has
 * held it a day or half its lifetime; on a visible page, on "online", and
 * before the offline queue goes out. Never on a timer, nor before every
 * request.
 *
 * The renewed token goes to storage only (keepRenewed), not to this tab's
 * state: every page would load again for nothing. This tab carries on with
 * the old one, which still works; a request it gets a 401 for is sent
 * again with the stored token of the same account (api.ts).
 *
 * Never a logout here: failures wait for the next occasion, and a 401 goes
 * the way of every 401 (the unauthorized handler).
 */
export function renewWhenDue(
  force = false,
  storage: Store = localStorage,
  nowMs: () => number = () => Date.now(),
  renew: (token: string) => Promise<{ access_token?: unknown }> = renewToken,
): Promise<Renewal> {
  if (inFlight) return inFlight
  const sent = storage.getItem(TOKEN_KEY)
  if (!sent) return Promise.resolve({ outcome: 'notDue' })
  const held = heldFor(sent, nowMs())
  if (!force && !retry.has(sent) && !renewalDue(sent, held)) return Promise.resolve({ outcome: 'notDue' })
  inFlight = renew(sent)
    .then((answer): Renewal => {
      const fresh = answer.access_token
      if (typeof fresh !== 'string' || fresh === '') return { outcome: 'failed' }
      if (!keepRenewed(storage, sent, fresh)) return { outcome: 'superseded' }
      seen.set(fresh, nowMs())
      return { outcome: 'renewed', sent, fresh }
    })
    .catch((err: unknown): Renewal => ({
      outcome: err instanceof ApiError && err.status === 401 ? 'rejected' : 'failed',
    }))
    .then((renewal) => {
      if (renewal.outcome === 'failed') retry.add(sent)
      else retry.delete(sent)
      return renewal
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
