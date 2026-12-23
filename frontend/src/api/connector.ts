import { apiRequest } from './client'

// Claude（チャット）のカスタムコネクタに登録する秘密のURL。URLは発行した直後の1回だけ受け取れる
export type ConnectorStatus = { issued: boolean; createdAt: string | null; lastUsedAt: string | null }
export type ConnectorIssued = { url: string; createdAt: string }

export function getConnectorStatus(): Promise<ConnectorStatus> {
  return apiRequest<ConnectorStatus>('/auth/me/connector')
}

// 発行（発行済みなら置き換え、前のURLは使えなくなる）
export function issueConnectorUrl(): Promise<ConnectorIssued> {
  return apiRequest<ConnectorIssued>('/auth/me/connector', { method: 'POST' })
}

export function revokeConnectorUrl(): Promise<void> {
  return apiRequest<void>('/auth/me/connector', { method: 'DELETE' })
}
