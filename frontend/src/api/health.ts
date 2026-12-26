import { apiRequest } from './client'

export type GoogleHealthStatus = {
  // サーバーに、連携に必要な設定（OAuthクライアント・暗号化の鍵・公開URL）がそろっているか
  configured: boolean
  connected: boolean
  connectedAt: string | null
  lastSyncedAt: string | null
}

// 取り込みの結果
export type GoogleHealthSyncResult = {
  // 追加した体重の測定の数（取り込み済みのものは数えない）
  weightsImported: number
  heightCm: number | null
  // アカウントに身長が未登録で、Google Healthの身長を反映したか（登録済みなら上書きしない）
  heightApplied: boolean
  // 歩数を保存・更新した日数
  stepDays: number
  syncedAt: string
}

export function getGoogleHealthStatus(): Promise<GoogleHealthStatus> {
  return apiRequest<GoogleHealthStatus>('/health/google')
}

// Googleの同意画面のURLを受け取る。画面は、そのURLへ移動する（同意のあと、サーバーが連携を済ませてアカウント画面へ戻す）
export async function startGoogleHealthConnect(): Promise<string> {
  const result = await apiRequest<{ authorizationUrl: string }>('/health/google/authorize', { method: 'POST' })
  return result.authorizationUrl
}

// 体重・身長・歩数を取り込む（サーバーが、Google Healthから読む）
export function syncGoogleHealth(): Promise<GoogleHealthSyncResult> {
  return apiRequest<GoogleHealthSyncResult>('/health/google/sync', { method: 'POST' })
}

// 連携を解除する（サーバーがGoogleでトークンを失効させ、保存したトークンを消す）
export function disconnectGoogleHealth(): Promise<void> {
  return apiRequest<void>('/health/google', { method: 'DELETE' })
}
