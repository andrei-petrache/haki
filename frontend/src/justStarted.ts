/**
 * The workout this device started from a program and has not saved yet. The
 * server holds it with every planned set in it, so giving it up must delete
 * it: otherwise it would count as training done.
 */
const KEY = 'haki_just_started'

export function markStarted(id: number): void {
  try {
    localStorage.setItem(KEY, String(id))
  } catch {
    // Not remembered: giving it up then leaves it in the list
  }
}

export function isJustStarted(id: number): boolean {
  try {
    return localStorage.getItem(KEY) === String(id)
  } catch {
    return false
  }
}

export function clearStarted(id: number): void {
  if (isJustStarted(id)) localStorage.removeItem(KEY)
}
