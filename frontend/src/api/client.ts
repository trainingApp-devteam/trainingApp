import { ApiError, isServerUnavailable } from './errors'
import { clearRememberToken, getRememberToken } from './remember'

// background は、画面の裏で行う通信。時間がかかっても、起動待ちの帯を出さない
type RequestOptions = RequestInit & { csrf?: boolean; background?: boolean }

// APIのURL。画面とAPIを別ドメインで配信する場合（GitHub Pages + Render など）は、
// ビルド時に VITE_API_BASE_URL=https://<api>.onrender.com を指定する。未指定なら同じドメインの /api/v1
export const API_BASE = `${(import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')}/api/v1`

// Renderの無料プランは停止後の初回アクセスに約40秒かかるため、応答が3秒以上返らないあいだ起動待ちを知らせる。
// 進行中のAPI呼び出しが1件もなくなったら消す（同時に複数あるときは全部終わるまで出す）。
export const WAKEUP_DELAY_MS = 3000
let requestsInFlight = 0
let wakeupTimer: ReturnType<typeof setTimeout> | null = null
let wakingUp = false
const wakeupListeners = new Set<() => void>()

export function isWakingUp(): boolean {
  return wakingUp
}

export function subscribeWakingUp(listener: () => void): () => void {
  wakeupListeners.add(listener)
  return () => { wakeupListeners.delete(listener) }
}

function setWakingUp(next: boolean): void {
  if (wakingUp === next) return
  wakingUp = next
  wakeupListeners.forEach((listener) => listener())
}

// API呼び出し1回（CSRFトークンの取得を含む）を進行中として数える
async function tracked<T>(task: () => Promise<T>): Promise<T> {
  requestsInFlight++
  if (requestsInFlight === 1) {
    wakeupTimer = setTimeout(() => {
      wakeupTimer = null
      setWakingUp(true)
    }, WAKEUP_DELAY_MS)
  }
  try {
    return await task()
  } finally {
    requestsInFlight--
    if (requestsInFlight === 0) {
      if (wakeupTimer !== null) clearTimeout(wakeupTimer)
      wakeupTimer = null
      setWakingUp(false)
    }
  }
}

let csrfRequest: Promise<string | null> | null = null

// CSRFトークンを取得する。別ドメインの画面はAPIのクッキーを読めないため、レスポンスヘッダーの値を使う
async function fetchCsrfToken(): Promise<string | null> {
  if (!csrfRequest) {
    csrfRequest = fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' })
      .then((response) => {
        if (!response.ok) throw new Error('CSRFトークンを取得できませんでした')
        return response.headers.get('X-XSRF-TOKEN')
      })
      .finally(() => { csrfRequest = null })
  }
  return csrfRequest
}

function csrfCookie(): string | null {
  const token = document.cookie.split('; ').find((cookie) => cookie.startsWith('XSRF-TOKEN='))?.split('=').slice(1).join('=')
  return token ? decodeURIComponent(token) : null
}

export function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.background) return sendApiRequest<T>(path, options)
  return tracked(() => sendApiRequest<T>(path, options))
}

// 通信そのものができないときは TypeError のまま、利用者向けの文言にする
async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new TypeError('通信できません。電波の状態を確認してください')
  }
}

// これらの401はログインの失敗そのものなので、ログインし直さない
const NO_RESUME_PATHS = ['/auth/login', '/auth/resume', '/invitations/accept']

let resumeRequest: Promise<boolean> | null = null

// セッションが失われていたら、端末の鍵でログインし直す。同時に呼ばれても1回だけ送る
function resumeSession(): Promise<boolean> {
  const token = getRememberToken()
  if (!token) return Promise.resolve(false)
  resumeRequest ??= sendApiRequest<unknown>('/auth/resume', { method: 'POST', body: JSON.stringify({ token }) })
    .then(() => true)
    .catch((error) => {
      // サーバーが答えられないだけなら、鍵は残して、未ログインとも判断しない
      if (isServerUnavailable(error)) throw error
      if (error instanceof ApiError && error.status === 401) clearRememberToken()
      return false
    })
    .finally(() => { resumeRequest = null })
  return resumeRequest
}

async function sendApiRequest<T>(path: string, options: RequestOptions, retried = false): Promise<T> {
  const { csrf, background: _background, headers: suppliedHeaders, ...init } = options
  const method = (init.method || 'GET').toUpperCase()
  const needsCsrf = csrf ?? !['GET', 'HEAD', 'OPTIONS'].includes(method)
  const headerToken = needsCsrf ? await fetchCsrfToken() : null

  const headers = new Headers(suppliedHeaders)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (needsCsrf) {
    const token = headerToken || csrfCookie()
    if (token) headers.set('X-XSRF-TOKEN', token)
  }

  const response = await request(`${API_BASE}${path}`, { ...init, method, headers, credentials: 'include' })
  // 401の要求はサーバーで実行されていないので、ログインし直せたら同じ内容を送り直せる
  if (response.status === 401 && !retried && !NO_RESUME_PATHS.includes(path) && await resumeSession()) {
    return sendApiRequest<T>(path, options, true)
  }
  await throwIfFailed(response)
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

// CSVなどのファイルを取得してBlobで返す（GETのみ。別ドメインでもセッションクッキーを送る）
export function apiDownload(path: string): Promise<Blob> {
  return tracked(async () => {
    const send = () => request(`${API_BASE}${path}`, { method: 'GET', credentials: 'include' })
    let response = await send()
    if (response.status === 401 && await resumeSession()) response = await send()
    await throwIfFailed(response)
    return response.blob()
  })
}

async function throwIfFailed(response: Response): Promise<void> {
  if (response.ok) return
  let message = `APIエラー (${response.status})`
  try {
    const error = await response.json()
    message = error.message || error.detail || message
  } catch {}
  throw new ApiError(message, response.status)
}
