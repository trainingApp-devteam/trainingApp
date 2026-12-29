import { apiRequest } from './client'
import { notifyAuthChanged } from './authEvents'
import { clearRememberToken, saveRememberToken } from './remember'

export type Account = { id: number; username: string; displayName: string; role: 'USER' | 'ADMIN'; heightCm?: number | null; targetWeightKg?: number | null }

export function getCurrentAccount(): Promise<Account> {
  return apiRequest<Account>('/auth/me')
}

export async function login(username: string, password: string): Promise<Account> {
  const { rememberToken, ...account } = await apiRequest<Account & { rememberToken?: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
  saveRememberToken(rememberToken)
  notifyAuthChanged(account)
  return account
}

export async function logout(): Promise<void> {
  await apiRequest<void>('/auth/logout', { method: 'POST' })
  clearRememberToken()
  notifyAuthChanged(null)
}

export function acceptInvitation(input: { token: string; username: string; displayName: string; password: string }): Promise<{ status: string }> {
  return apiRequest<{ status: string }>('/invitations/accept', { method: 'POST', body: JSON.stringify(input) })
}

// 指定した項目（表示名・身長・目標体重）だけを変更し、ヘッダー等の表示にも即時反映する。目標体重の解除は null
export async function updateAccount(changes: { displayName?: string; heightCm?: number; targetWeightKg?: number | null }): Promise<Account> {
  const account = await apiRequest<Account>('/auth/me', { method: 'PATCH', body: JSON.stringify(changes) })
  notifyAuthChanged(account)
  return account
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiRequest<void>('/auth/me/password', { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) })
}

// 現在のパスワードで本人確認し、本人のアカウントと全データを削除する。サーバー側でセッションも無効化されるため、ログアウト状態にする
export async function deleteAccount(password: string): Promise<void> {
  await apiRequest<void>('/auth/me', { method: 'DELETE', body: JSON.stringify({ password }) })
  clearRememberToken()
  notifyAuthChanged(null)
}
