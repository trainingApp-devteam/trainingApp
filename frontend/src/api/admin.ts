import { apiRequest } from './client'

export type PendingUser = { id: number; username: string; displayName: string; createdAt: string }
export type IssuedInvitation = { id: number; token: string; expiresAt: string }

// 招待を発行する。トークンは発行の応答でだけ返るため、画面では一度だけ表示する
export function issueInvitation(expiresInDays: number): Promise<IssuedInvitation> {
  return apiRequest<IssuedInvitation>('/admin/invitations', { method: 'POST', body: JSON.stringify({ expiresInDays }) })
}

// 未使用の招待を失効させる（使用済み・失効済み・期限切れの招待は対象外）
export function revokeInvitation(id: number): Promise<void> {
  return apiRequest<void>(`/admin/invitations/${id}/revoke`, { method: 'POST' })
}

export function listPendingUsers(): Promise<PendingUser[]> {
  return apiRequest<PendingUser[]>('/admin/users/pending')
}

export function approveUser(id: number): Promise<unknown> {
  return apiRequest(`/admin/users/${id}/activate`, { method: 'POST' })
}

export function rejectUser(id: number): Promise<unknown> {
  return apiRequest(`/admin/users/${id}/reject`, { method: 'POST' })
}
