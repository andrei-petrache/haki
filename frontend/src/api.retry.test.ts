import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchMe, renewToken, setTakenUpHandler, setUnauthorizedHandler } from './api'
import { TOKEN_KEY } from './session'

const token = (sub: string, n: number) => `x.${btoa(JSON.stringify({ sub, n })).replace(/=+$/, '')}.y`
const OLD = token('1', 1)
const NEW = token('1', 2)
const OTHER = token('2', 3)

function answer(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('a 401 in a tab with an old token', () => {
  const rejected = vi.fn()
  const takenUp = vi.fn()
  const fetchMock = vi.fn()
  // Tests run without a browser: storage is a plain map
  const data = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('localStorage', localStorage)
    setUnauthorizedHandler(rejected)
    setTakenUpHandler(takenUp)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
    rejected.mockReset()
    takenUp.mockReset()
    data.clear()
    setUnauthorizedHandler(null)
    setTakenUpHandler(null)
  })

  const sentWith = (call: number) => (fetchMock.mock.calls[call][1] as RequestInit).headers as Headers

  it("is sent again with the stored token of the same account, which this tab takes up", async () => {
    localStorage.setItem(TOKEN_KEY, NEW)
    fetchMock.mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200, { id: 1 }))

    await expect(fetchMe(OLD)).resolves.toEqual({ id: 1 })

    expect(sentWith(1).get('Authorization')).toBe(`Bearer ${NEW}`)
    expect(takenUp).toHaveBeenCalledWith(NEW)
    expect(rejected).not.toHaveBeenCalled()
  })

  it("is not sent with another account's token", async () => {
    localStorage.setItem(TOKEN_KEY, OTHER)
    fetchMock.mockResolvedValueOnce(answer(401))

    await expect(fetchMe(OLD)).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rejected).toHaveBeenCalledWith(OLD)
  })

  it('is sent again only once: both refused, the stored one is the rejected one', async () => {
    localStorage.setItem(TOKEN_KEY, NEW)
    fetchMock.mockResolvedValue(answer(401))

    await expect(fetchMe(OLD)).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(rejected).toHaveBeenCalledTimes(1)
    expect(rejected).toHaveBeenCalledWith(NEW)
    expect(takenUp).not.toHaveBeenCalled()
  })

  it('is not taken up when another tab logged out while it was out', async () => {
    localStorage.setItem(TOKEN_KEY, NEW)
    fetchMock.mockResolvedValueOnce(answer(401)).mockImplementationOnce(async () => {
      data.delete(TOKEN_KEY)
      return answer(200, { id: 1 })
    })

    await fetchMe(OLD)

    expect(takenUp).not.toHaveBeenCalled()
    expect(rejected).toHaveBeenCalledWith(OLD)
  })

  it('is not sent again for a renewal: it renews the stored token itself', async () => {
    localStorage.setItem(TOKEN_KEY, NEW)
    fetchMock.mockResolvedValueOnce(answer(401))

    await expect(renewToken(OLD)).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('goes the usual way when storage holds the same token', async () => {
    localStorage.setItem(TOKEN_KEY, OLD)
    fetchMock.mockResolvedValueOnce(answer(401))

    await expect(fetchMe(OLD)).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rejected).toHaveBeenCalledWith(OLD)
  })
})
