import { apiRequest } from './client'

export type GoogleHealthStatus = {
  // サーバーに、連携に必要な設定（OAuthクライアント・暗号化の鍵・公開URL）がそろっているか
  configured: boolean
  connected: boolean
  connectedAt: string | null
  lastSyncedAt: string | null
}

export function getGoogleHealthStatus(): Promise<GoogleHealthStatus> {
  return apiRequest<GoogleHealthStatus>('/health/google')
}

// Googleの同意画面のURLを受け取る。画面は、そのURLへ移動する（同意のあと、サーバーが連携を済ませてアカウント画面へ戻す）
export async function startGoogleHealthConnect(): Promise<string> {
  const result = await apiRequest<{ authorizationUrl: string }>('/health/google/authorize', { method: 'POST' })
  return result.authorizationUrl
}

// 連携を解除する（サーバーがGoogleでトークンを失効させ、保存したトークンを消す）
export function disconnectGoogleHealth(): Promise<void> {
  return apiRequest<void>('/health/google', { method: 'DELETE' })
}
