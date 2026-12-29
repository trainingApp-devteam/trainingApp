import { apiDownload, apiRequest } from '../client'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('apiRequest', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })
  afterEach(() => { vi.unstubAllGlobals() })

  test('sends GET requests to /api/v1 without a CSRF round trip', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/exercises?q=a')).resolves.toEqual({ ok: true })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/v1/exercises?q=a')
    expect(init.method).toBe('GET')
    // 別ドメインのAPI（GitHub Pages + Render）でもセッションクッキーを送る
    expect(init.credentials).toBe('include')
  })

  test('fetches a CSRF token and sends it on state-changing requests', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/v1/auth/csrf') {
        document.cookie = 'XSRF-TOKEN=abc%3D123; path=/'
        return new Response(null, { status: 204 })
      }
      return jsonResponse({ id: 1 }, 201)
    })
    vi.stubGlobal('fetch', fetchMock)

    await apiRequest('/routines', { method: 'POST', body: JSON.stringify({ name: 'x' }) })

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(['/api/v1/auth/csrf', '/api/v1/routines'])
    const init = fetchMock.mock.calls[1][1] as RequestInit
    const headers = new Headers(init.headers)
    expect(headers.get('X-XSRF-TOKEN')).toBe('abc=123')
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  test('prefers the CSRF token from the response header, for an API on another domain', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/v1/auth/csrf') return new Response(null, { status: 204, headers: { 'X-XSRF-TOKEN': 'masked-token' } })
      return jsonResponse({ id: 1 }, 201)
    })
    vi.stubGlobal('fetch', fetchMock)

    await apiRequest('/routines', { method: 'POST', body: '{}' })

    expect(new Headers((fetchMock.mock.calls[1][1] as RequestInit).headers).get('X-XSRF-TOKEN')).toBe('masked-token')
  })

  test('returns undefined for 204 responses', async () => {
    document.cookie = 'XSRF-TOKEN=t; path=/'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))

    await expect(apiRequest<void>('/routines/1', { method: 'DELETE' })).resolves.toBeUndefined()
  })

  test('uses the API error message, falling back to the status code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ code: 'VALIDATION_ERROR', message: '入力内容を確認してください。' }, 400)))
    await expect(apiRequest('/exercises')).rejects.toThrow('入力内容を確認してください。')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 502 })))
    await expect(apiRequest('/exercises')).rejects.toThrow('APIエラー (502)')
  })

  test('downloads a file as a Blob with the session cookie and the same error handling', async () => {
    const fetchMock = vi.fn(async () => new Response('日付', { status: 200, headers: { 'Content-Type': 'text/csv;charset=UTF-8' } }))
    vi.stubGlobal('fetch', fetchMock)

    const blob = await apiDownload('/exports/training-sessions.csv')

    expect(blob.type).toContain('text/csv')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/v1/exports/training-sessions.csv')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ code: 'UNAUTHENTICATED', message: 'ログインしてください。' }, 401)))
    await expect(apiDownload('/exports/body-measurements.csv')).rejects.toThrow('ログインしてください。')
  })

  test('fails when the CSRF token cannot be obtained', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 500 })))

    await expect(apiRequest('/routines', { method: 'POST', body: '{}' })).rejects.toThrow('CSRFトークンを取得できませんでした')
  })
})
describe('セッションが失われたとき', () => {
  beforeEach(() => {
    localStorage.clear()
    document.cookie = 'XSRF-TOKEN=t; path=/'
  })
  afterEach(() => { vi.unstubAllGlobals() })

  function server(resumeStatus: number) {
    let loggedIn = false
    return vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/v1/auth/csrf') return new Response(null, { status: 204 })
      if (url === '/api/v1/auth/resume') {
        loggedIn = resumeStatus === 200
        return jsonResponse({}, resumeStatus)
      }
      return loggedIn ? jsonResponse({ id: 1 }) : jsonResponse({ message: 'ログインしてください。' }, 401)
    })
  }

  test('端末の鍵でログインし直して、同じ要求を送り直す', async () => {
    localStorage.setItem('trainingapp:remember', 'key')
    const fetchMock = server(200)
    vi.stubGlobal('fetch', fetchMock)

    await expect(Promise.all([apiRequest('/auth/me'), apiRequest('/routines')])).resolves.toEqual([{ id: 1 }, { id: 1 }])

    const resumes = fetchMock.mock.calls.filter((call) => call[0] === '/api/v1/auth/resume')
    expect(resumes).toHaveLength(1)
    expect((resumes[0][1] as RequestInit).body).toBe(JSON.stringify({ token: 'key' }))
  })

  test('鍵が使えなければ、消して未ログインのままにする', async () => {
    localStorage.setItem('trainingapp:remember', 'old')
    vi.stubGlobal('fetch', server(401))

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({ status: 401 })
    expect(localStorage.getItem('trainingapp:remember')).toBeNull()
  })

  test('サーバーが答えられないあいだは、鍵を残す', async () => {
    localStorage.setItem('trainingapp:remember', 'key')
    vi.stubGlobal('fetch', server(503))

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({ status: 503 })
    expect(localStorage.getItem('trainingapp:remember')).toBe('key')
  })
})
