import { expect, type Browser, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

// 新しい E2E の spec で共通に使う補助関数。既存の spec は同じ処理を各ファイルに持っている

export const adminUsername = process.env.E2E_ADMIN_USERNAME || 'e2e-admin'
export const adminPassword = process.env.E2E_ADMIN_PASSWORD || 'e2e-password-123'

export type Credentials = { username: string; password: string }

// 画面と同じ流儀でAPIを呼ぶ（CSRFトークンをクッキーから付ける）
export async function api(page: Page, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, data?: unknown) {
  await page.request.get('/api/v1/auth/csrf')
  const token = (await page.context().cookies()).find((cookie) => cookie.name === 'XSRF-TOKEN')?.value
  const response = await page.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : undefined,
  })
  expect(response.ok(), `${method} ${path}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// 画面からログインする（ログイン画面は /account）
export async function loginThroughForm(page: Page, credentials: Credentials) {
  await page.goto('/account')
  await page.getByLabel('ユーザー名').fill(credentials.username)
  await page.getByLabel('パスワード').fill(credentials.password)
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
  await expect(page).toHaveURL('/')
}

// 管理者が招待を出し、利用者が登録申請し、管理者が承認するまでを行い、ログインできる利用者を作る。
// 利用者名は他のテストと衝突しないように一意な値にする
export async function createApprovedUser(browser: Browser, baseURL: string | undefined, label: string): Promise<Credentials & { displayName: string }> {
  const id = randomUUID().slice(0, 8)
  const user = {
    username: `e2e-${label}-${id}`,
    password: 'e2e-user-password-123',
    displayName: `E2E ${label} ${id}`,
  }
  const context = await browser.newContext({ baseURL })
  try {
    const admin = await context.newPage()
    await api(admin, 'POST', '/auth/login', { username: adminUsername, password: adminPassword })
    const invitation = await api(admin, 'POST', '/admin/invitations')
    await api(admin, 'POST', '/invitations/accept', {
      token: invitation.token,
      username: user.username,
      displayName: user.displayName,
      password: user.password,
    })
    const pending: Array<{ id: number; username: string }> = await api(admin, 'GET', '/admin/users/pending')
    const applicant = pending.find((item) => item.username === user.username)
    expect(applicant, '承認待ちの利用者').toBeTruthy()
    await api(admin, 'POST', `/admin/users/${applicant!.id}/activate`)
  } finally {
    await context.close()
  }
  return user
}

export async function findExerciseId(page: Page, name: string): Promise<number> {
  const list: Array<{ id: number; name: string }> = await api(page, 'GET', '/exercises?q=' + encodeURIComponent(name))
  const found = list.find((exercise) => exercise.name === name)
  expect(found, `種目 ${name}`).toBeTruthy()
  return found!.id
}

// ローカル日付のYYYY-MM-DD（toISOString はUTCになるため使わない）
export function formatLocalDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
}
