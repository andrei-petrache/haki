/**
 * Workouts started from a program whose summary this device already
 * showed. The server cannot tell a workout still as Start made it from one
 * logged exactly as planned, so without this a later edit of a session done
 * exactly to plan would show the summary again. Kept per account in
 * localStorage (a reload keeps it), the latest few only; storage off just
 * means nothing is remembered. Trade-off: on another device such a workout
 * shows its summary once more, harmless enough not to need a server marker.
 */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const PREFIX = 'haki_summary_shown_'
/** Enough for weeks of sessions; older ones are long since logged */
const KEEP = 50

function keyOf(owner: number): string {
  return `${PREFIX}${owner}`
}

function read(store: Store, owner: number): number[] {
  try {
    const data: unknown = JSON.parse(store.getItem(keyOf(owner)) ?? '[]')
    return Array.isArray(data) ? data.filter((id): id is number => Number.isInteger(id)) : []
  } catch {
    return []
  }
}

export function summaryShown(store: Store, owner: number, workoutId: number): boolean {
  return read(store, owner).includes(workoutId)
}

export function markSummaryShown(store: Store, owner: number, workoutId: number): void {
  const ids = [...read(store, owner).filter((id) => id !== workoutId), workoutId].slice(-KEEP)
  try {
    store.setItem(keyOf(owner), JSON.stringify(ids))
  } catch {
    // Storage full or off: the summary may show once more, nothing breaks
  }
}

/** The account's list gone from this device (its deletion). */
export function clearSummaryShown(store: Store, owner: number): void {
  try {
    store.removeItem(keyOf(owner))
  } catch {
    // Nothing kept, nothing to clear
  }
}
