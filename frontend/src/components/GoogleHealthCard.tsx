import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getCurrentAccount } from '../api/auth'
import { notifyAuthChanged } from '../api/authEvents'
import { disconnectGoogleHealth, getGoogleHealthStatus, GoogleHealthStatus, GoogleHealthSyncResult, startGoogleHealthConnect, syncGoogleHealth } from '../api/health'
import { formatDateTime } from '../utils/date'
import { useHealthSyncCount } from '../utils/healthSync'
import { ui } from '../styles/ui'
import { useConfirm } from './ConfirmDialog'

// 連携のあと、サーバーがアカウント画面へ戻すときに付ける ?health= の値に対応する案内
const RETURN_MESSAGES: Record<string, { text: string; ok: boolean }> = {
  connected: { text: 'Google Healthと連携しました。', ok: true },
  denied: { text: '連携を中止しました（Googleの画面で許可されませんでした）。', ok: false },
  partial: { text: '体重・身長と歩数の両方の読み取りを許可する必要があります。もう一度連携して、すべての項目にチェックを入れてください。', ok: false },
  invalid: { text: '連携を完了できませんでした（確認の情報が一致しません）。もう一度、連携をやり直してください。', ok: false },
  error: { text: '連携を完了できませんでした。しばらくしてから、もう一度お試しください。', ok: false },
}

const SIGNUP_URL = 'https://fitbit.google.com/auth/signup'

// 取り込みの結果を、1行で知らせる
export function describeSync(result: GoogleHealthSyncResult): string {
  const parts = [`体重 ${result.weightsImported}件`, `歩数 ${result.stepDays}日分`]
  if (result.heightApplied && result.heightCm !== null) parts.push(`身長 ${result.heightCm}cm を登録`)
  return `取り込みました（${parts.join('、')}）。`
}

// エラーの文に、Google Healthの登録ページのURLが含まれていたら、押せるリンクにする
function ErrorText({ message }: { message: string }): JSX.Element {
  const index = message.indexOf(SIGNUP_URL)
  if (index < 0) return <>{message}</>
  return <>{message.slice(0, index)}<a href={SIGNUP_URL} target="_blank" rel="noreferrer" className={ui.link}>{SIGNUP_URL}</a>{message.slice(index + SIGNUP_URL.length)}</>
}

// Google Health（旧Fitbit）に記録された体重・身長・歩数を取り込むための連携。読み取りだけを許可し、いつでも解除できる
export default function GoogleHealthCard({ navigateTo = (url: string) => window.location.assign(url) }: { navigateTo?: (url: string) => void }): JSX.Element {
  const [searchParams] = useSearchParams()
  const [status, setStatus] = useState<GoogleHealthStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const returnedKey = searchParams.get('health') ?? ''
  const returned = RETURN_MESSAGES[returnedKey]
  const autoSynced = useRef(false)
  const synced = useHealthSyncCount()

  const loadStatus = useCallback(() => getGoogleHealthStatus().then(setStatus), [])

  // 取り込む。結果を知らせ、状態（最後の取り込み）を読み直し、身長が反映されたらアカウントの表示も更新する
  const runSync = useCallback(async () => {
    setBusy(true)
    setError(null)
    setSyncMessage(null)
    try {
      const result = await syncGoogleHealth()
      setSyncMessage(describeSync(result))
      if (result.heightApplied) getCurrentAccount().then(notifyAuthChanged).catch(() => undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : '取り込めませんでした')
    } finally {
      // 連携が切れた（トークンの失効）場合も、状態を読み直して画面に反映する
      await loadStatus().catch(() => undefined)
      setBusy(false)
    }
  }, [loadStatus])

  useEffect(() => {
    let cancelled = false
    loadStatus().catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : '連携の状態を取得できませんでした') })
    return () => { cancelled = true }
  }, [loadStatus, searchParams, synced])

  // 連携した直後は、自動で最初の取り込みを行う（1回だけ）
  useEffect(() => {
    if (returnedKey === 'connected' && status?.connected && !autoSynced.current) {
      autoSynced.current = true
      void runSync()
    }
  }, [returnedKey, status?.connected, runSync])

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

  const { confirm, dialog } = useConfirm()

  async function disconnect() {
    if (!await confirm({ message: 'Google Healthとの連携を解除しますか？（取り込み済みのデータは残ります）', actionLabel: '解除する' })) return
    setBusy(true)
    setError(null)
    setSyncMessage(null)
    try {
      await disconnectGoogleHealth()
      setStatus((current) => current && { ...current, connected: false, connectedAt: null, lastSyncedAt: null })
    } catch (e) {
      setError(e instanceof Error ? e.message : '連携を解除できませんでした')
    } finally { setBusy(false) }
  }

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="google-health-heading">
      <h3 id="google-health-heading" className={ui.cardTitle}>Google Healthと連携</h3>
      <p className={`mb-3 ${ui.muted}`}>
        Google Health（旧Fitbit）に記録した体重・身長・歩数を取り込みます。読み取りだけを許可し、取り込むのはこの3つだけです。いつでも解除できます。
      </p>
      {returned && <div role={returned.ok ? 'status' : 'alert'} className={`mb-3 ${returned.ok ? ui.success : ui.error}`}>{returned.text}</div>}
      {syncMessage && <div role="status" className={`mb-3 ${ui.success}`}>{syncMessage}</div>}
      {error && <div role="alert" className={`mb-3 ${ui.error}`}><ErrorText message={error} /></div>}
      <p className={`mb-3 ${ui.muted}`}>
        取り扱いの詳細は、<a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noreferrer" className={ui.link}>プライバシーポリシー</a>をご覧ください。
      </p>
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
            <div className={`mt-1 ${ui.muted}`}>アプリを開いたとき、前回から3時間以上たっていれば自動で取り込みます。</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void runSync()} className={ui.btnPrimary}>{busy ? '取り込み中...' : '今すぐ取り込む'}</button>
            <button type="button" disabled={busy} onClick={disconnect} className={ui.btnSecondary}>連携を解除</button>
          </div>
        </div>
      )}
      {dialog}
    </section>
  )
}
