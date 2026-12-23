/**
 * The invitation link: <origin>/invite#code=… Like the reset link, the code
 * rides in the fragment (never sent to a server, so in no log and no
 * Referer) and leaves the address bar and history before anything runs.
 * It waits in this tab's session storage until a signup uses it, so a
 * reload of the sign-up screen keeps it.
 */

export const INVITE_PATH = '/invite'
export const INVITE_KEY = 'haki_invitation'

/** The code in a fragment such as "#code=abc", or null. */
export function parseInviteFragment(hash: string): string | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const code = params.get('code')
  return code && code.trim() !== '' ? code.trim() : null
}

/**
 * On /invite: take the code out of the address and the history entry, keep
 * it for this tab, and return it (null: a link with no code, cut short).
 * Elsewhere: undefined, and the address is left alone.
 */
export function takeInviteCode(
  location: Pick<Location, 'pathname' | 'hash'>,
  history: Pick<History, 'replaceState'>,
  storage: Pick<Storage, 'setItem'>,
): string | null | undefined {
  if (location.pathname !== INVITE_PATH) return undefined
  const code = parseInviteFragment(location.hash)
  history.replaceState(null, '', '/')
  if (code) {
    try {
      storage.setItem(INVITE_KEY, code)
    } catch {
      // No storage (private mode): the code still goes to this page's signup
    }
  }
  return code
}

/** The code kept from a link opened earlier in this tab, or null. */
export function keptInviteCode(storage: Pick<Storage, 'getItem'>): string | null {
  try {
    return storage.getItem(INVITE_KEY)
  } catch {
    return null
  }
}

/** Once an account is made with it, the code has no further use. */
export function forgetInviteCode(storage: Pick<Storage, 'removeItem'>): void {
  try {
    storage.removeItem(INVITE_KEY)
  } catch {
    // Nothing kept
  }
}
