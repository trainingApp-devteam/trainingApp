// ログインを保つための端末の鍵。セッションのCookieが失われたときに、ログインし直すために使う。
// 保存できない環境（一部のプライベートモード）では、何もしない
const KEY = 'trainingapp:remember'

export function getRememberToken(): string | null {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function saveRememberToken(token: string | undefined): void {
  try {
    if (token) localStorage.setItem(KEY, token)
    else localStorage.removeItem(KEY)
  } catch {}
}

export function clearRememberToken(): void {
  saveRememberToken(undefined)
}
