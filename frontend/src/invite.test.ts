import { describe, expect, it, vi } from 'vitest'
import { INVITE_KEY, forgetInviteCode, keptInviteCode, parseInviteFragment, takeInviteCode } from './invite'

function memory(): Storage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
    key: () => null,
    length: 0,
  }
}

describe('parseInviteFragment', () => {
  it('reads the code, with or without the hash sign', () => {
    expect(parseInviteFragment('#code=abc-123_x')).toBe('abc-123_x')
    expect(parseInviteFragment('code=abc')).toBe('abc')
  })

  it('gives null for a fragment without a code', () => {
    expect(parseInviteFragment('')).toBeNull()
    expect(parseInviteFragment('#code=')).toBeNull()
    expect(parseInviteFragment('#token=abc')).toBeNull()
  })
})

describe('takeInviteCode', () => {
  it('on /invite clears the code from the address and keeps it for this tab', () => {
    const history = { replaceState: vi.fn() }
    const storage = memory()

    const code = takeInviteCode({ pathname: '/invite', hash: '#code=secret' }, history, storage)

    expect(code).toBe('secret')
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/')
    expect(storage.getItem(INVITE_KEY)).toBe('secret')
  })

  it('on /invite without a code says so with null, and keeps nothing', () => {
    const history = { replaceState: vi.fn() }
    const storage = memory()

    expect(takeInviteCode({ pathname: '/invite', hash: '' }, history, storage)).toBeNull()
    expect(storage.getItem(INVITE_KEY)).toBeNull()
  })

  it('elsewhere leaves the address alone', () => {
    const history = { replaceState: vi.fn() }

    expect(takeInviteCode({ pathname: '/', hash: '#code=secret' }, history, memory())).toBeUndefined()
    expect(history.replaceState).not.toHaveBeenCalled()
  })
})

describe('keptInviteCode and forgetInviteCode', () => {
  it('give back the kept code until it is forgotten', () => {
    const storage = memory()
    storage.setItem(INVITE_KEY, 'secret')

    expect(keptInviteCode(storage)).toBe('secret')
    forgetInviteCode(storage)
    expect(keptInviteCode(storage)).toBeNull()
  })
})
