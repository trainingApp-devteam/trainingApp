import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { disconnectGoogleHealth, getGoogleHealthStatus, GoogleHealthStatus, startGoogleHealthConnect } from '../api/health'
import { formatDateTime } from '../utils/date'
import { ui } from '../styles/ui'

// 連携のあと、サーバーがアカウント画面へ戻すときに付ける ?health= の値に対応する案内
const RETURN_MESSAGES: Record<string, { text: string; ok: boolean }> = {
  connected: { text: 'Google Healthと連携しました。', ok: true },
  denied: { text: '連携を中止しました（Googleの画面で許可されませんでした）。', ok: false },
  partial: { text: '体重・身長と歩数の両方の読み取りを許可する必要があります。もう一度連携して、すべての項目にチェックを入れてください。', ok: false },
  invalid: { text: '連携を完了できませんでした（確認の情報が一致しません）。もう一度、連携をやり直してください。', ok: false },
  error: { text: '連携を完了できませんでした。しばらくしてから、もう一度お試しください。', ok: false },
}

// Google Health（旧Fitbit）に記録された体重・身長・歩数を取り込むための連携。読み取りだけを許可し、いつでも解除できる
export default function GoogleHealthCard({ navigateTo = (url: string) => window.location.assign(url) }: { navigateTo?: (url: string) => void }): JSX.Element {
  const [searchParams] = useSearchParams()
  const [status, setStatus] = useState<GoogleHealthStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const returned = RETURN_MESSAGES[searchParams.get('health') ?? '']

  useEffect(() => {
    let cancelled = false
    getGoogleHealthStatus()
      .then((result) => { if (!cancelled) setStatus(result) })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : '連携の状態を取得できませんでした') })
    return () => { cancelled = true }
  }, [searchParams])

  async function connect() {
    setBusy(true)
    setError(null)
    try {
      navigateTo(await startGoogleHealthConnect())
    } catch (e) {
      setError(e instanceof Error ? e.message : '連携を始められませんでした')
      setBusy(false)
    }
  }

  async function disconnect() {
    if (!window.confirm('Google Healthとの連携を解除しますか？（取り込み済みのデータは残ります）')) return
    setBusy(true)
    setError(null)
    try {
      await disconnectGoogleHealth()
      setStatus((current) => current && { ...current, connected: false, connectedAt: null, lastSyncedAt: null })
    } catch (e) {
      setError(e instanceof Error ? e.message : '連携を解除できませんでした')
    } finally { setBusy(false) }
  }

  return (
    <section className={ui.card} aria-labelledby="google-health-heading">
      <h3 id="google-health-heading" className={ui.cardTitle}>Google Healthと連携</h3>
      <p className={`mb-3 ${ui.muted}`}>
        Google Health（旧Fitbit）に記録した体重・身長・歩数を取り込みます。読み取りだけを許可し、取り込むのはこの3つだけです。いつでも解除できます。
      </p>
      {returned && <div role={returned.ok ? 'status' : 'alert'} className={`mb-3 ${returned.ok ? ui.success : ui.error}`}>{returned.text}</div>}
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {status === null && !error && <div className="text-gray-300">読み込み中...</div>}
      {status !== null && !status.configured && <p className={ui.muted}>この機能は、まだサーバーに設定されていません（管理者の設定が必要です）。</p>}
      {status !== null && status.configured && !status.connected && (
        <button type="button" disabled={busy} onClick={connect} className={ui.btnPrimary}>{busy ? '移動中...' : 'Google Healthと連携する'}</button>
      )}
      {status !== null && status.configured && status.connected && (
        <div className="space-y-3">
          <div className="text-gray-100">
            連携中です（{status.connectedAt ? formatDateTime(status.connectedAt) : '-'}から）。
            <div className={`mt-1 ${ui.muted}`}>最後の取り込み: {status.lastSyncedAt ? formatDateTime(status.lastSyncedAt) : 'まだありません'}</div>
          </div>
          <button type="button" disabled={busy} onClick={disconnect} className={ui.btnSecondary}>連携を解除</button>
        </div>
      )}
    </section>
  )
}
