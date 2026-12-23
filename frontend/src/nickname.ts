/** What Today calls someone: kept on this device only, by account. */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const MAX_NICKNAME = 24

const key = (userId: number) => `haki.nickname.${userId}`

export function loadNickname(store: Store, userId: number): string {
  try {
    return store.getItem(key(userId)) ?? ''
  } catch {
    return ''
  }
}

export function saveNickname(store: Store, userId: number, name: string): void {
  const text = name.trim().slice(0, MAX_NICKNAME)
  try {
    if (text === '') store.removeItem(key(userId))
    else store.setItem(key(userId), text)
  } catch {
    // Storage full or off: the greeting stays without a name
  }
}
