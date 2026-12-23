/**
 * What the server last answered, kept on this device so that the app opens
 * without a signal: the account, exercises, programs, workouts, foods and
 * the diary. Used only when no answer comes, and the app then says so.
 *
 * Per account, and gone at logout. Never the body weight, the consent nor
 * what is computed from them: those are only ever read from the server.
 */
const PREFIX = 'haki_seen_'
const KEPT = /^\/(auth\/me|(exercises|programs|workouts|foods|entries|summary|saved-meals)([/?].*)?)$/
const NOT_KEPT = /^\/foods\/(search|products)/
/** Answers kept at most; the oldest go first */
const MAX = 80

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

export function isKept(path: string): boolean {
  return KEPT.test(path) && !NOT_KEPT.test(path)
}

function keys(store: Store): string[] {
  return Array.from({ length: store.length }, (_, i) => store.key(i)).filter(
    (key): key is string => key !== null && key.startsWith(PREFIX),
  )
}

const timeOf = (value: string | null) => Number(value?.slice(0, value.indexOf('|'))) || 0

export function keep(store: Store, account: string, path: string, body: unknown, now = Date.now()): void {
  const key = `${PREFIX}${account}_${path}`
  try {
    if (store.getItem(key) === null) {
      const all = keys(store)
      if (all.length >= MAX) {
        const oldest = all.map((k) => ({ k, at: timeOf(store.getItem(k)) })).sort((a, b) => a.at - b.at)
        for (const { k } of oldest.slice(0, all.length - MAX + 1)) store.removeItem(k)
      }
    }
    store.setItem(key, `${now}|${JSON.stringify(body)}`)
  } catch {
    // No room: an old answer is worse than none
    store.removeItem(key)
  }
}

/** undefined: never seen on this device. */
export function recall(store: Store, account: string, path: string): unknown {
  const value = store.getItem(`${PREFIX}${account}_${path}`)
  if (value === null) return undefined
  try {
    return JSON.parse(value.slice(value.indexOf('|') + 1))
  } catch {
    return undefined
  }
}

export function forget(store: Store): void {
  for (const key of keys(store)) store.removeItem(key)
}

let offline = false
const listeners = new Set<() => void>()

/** Whether the app now shows what it last saw instead of what is there. */
export const offlineStore = {
  get: () => offline,
  set(value: boolean) {
    if (value === offline) return
    offline = value
    listeners.forEach((listener) => listener())
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
