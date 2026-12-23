import { approveUser, issueInvitation, listPendingUsers, rejectUser, revokeInvitation } from '../admin'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// CSRFの取得（状態を変えるAPIの前に呼ばれる）と、本体の応答を返す
function stubFetch(body?: unknown) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/csrf') return new Response(null, { status: 204, headers: { 'X-XSRF-TOKEN': 'csrf-1' } })
    return body === undefined ? new Response(null, { status: 204 }) : jsonResponse(body)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function lastCall(fetchMock: ReturnType<typeof stubFetch>): [string, RequestInit] {
  const calls = fetchMock.mock.calls
  return calls[calls.length - 1] as unknown as [string, RequestInit]
}

describe('admin API', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })
  afterEach(() => { vi.unstubAllGlobals() })

  test('issues an invitation with the requested days and returns the token once', async () => {
    const fetchMock = stubFetch({ id: 5, token: 'abc', expiresAt: '2026-12-30T00:00:00Z' })

    await expect(issueInvitation(7)).resolves.toEqual({ id: 5, token: 'abc', expiresAt: '2026-12-30T00:00:00Z' })

    const [url, init] = lastCall(fetchMock)
    expect(url).toBe('/api/v1/admin/invitations')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"expiresInDays":7}')
    expect(new Headers(init.headers).get('X-XSRF-TOKEN')).toBe('csrf-1')
  })

  test('revokes an invitation by its id', async () => {
    const fetchMock = stubFetch()

    await expect(revokeInvitation(5)).resolves.toBeUndefined()

    const [url, init] = lastCall(fetchMock)
    expect(url).toBe('/api/v1/admin/invitations/5/revoke')
    expect(init.method).toBe('POST')
  })

  test('lists the accounts awaiting approval without a CSRF round trip', async () => {
    const fetchMock = stubFetch([{ id: 7, username: 'hanako', displayName: '花子', createdAt: '2026-12-22T01:00:00Z' }])

    await expect(listPendingUsers()).resolves.toEqual([{ id: 7, username: 'hanako', displayName: '花子', createdAt: '2026-12-22T01:00:00Z' }])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = lastCall(fetchMock)
    expect(url).toBe('/api/v1/admin/users/pending')
    expect(init.method).toBe('GET')
  })

  test('approves and rejects a pending account', async () => {
    const fetchMock = stubFetch({ id: 7, username: 'hanako', displayName: '花子', status: 'ACTIVE' })
    await approveUser(7)
    expect(lastCall(fetchMock)[0]).toBe('/api/v1/admin/users/7/activate')

    await rejectUser(7)
    expect(lastCall(fetchMock)[0]).toBe('/api/v1/admin/users/7/reject')
    expect(lastCall(fetchMock)[1].method).toBe('POST')
  })
})
