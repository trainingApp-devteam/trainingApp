import React, { useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { discard, flushOutbox, getOutboxState, refreshOutbox, subscribeOutbox } from '../offline/outbox'
import { applyUpdate, hasUpdate, subscribeUpdate } from '../offline/register'
import { ui } from '../styles/ui'
import { useConfirm } from './ConfirmDialog'

const RETRY_MS = 30000

// ヘッダーの下に、送信待ちの件数と、新しい版の知らせを出す
export default function OfflineStatus(): JSX.Element | null {
  const { status } = useAuth()
  const { items, needsLogin, sentCount } = useSyncExternalStore(subscribeOutbox, getOutboxState)
  const updatable = useSyncExternalStore(subscribeUpdate, hasUpdate)
  const waiting = items.filter((item) => !item.error)
  const { confirm, dialog } = useConfirm()

  useEffect(() => {
    void refreshOutbox()
    const retry = () => { void flushOutbox() }
    const onVisible = () => { if (document.visibilityState === 'visible') retry() }
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    if (waiting.length === 0) return
    const id = window.setInterval(() => { void flushOutbox() }, RETRY_MS)
    return () => window.clearInterval(id)
  }, [waiting.length])

  if (!updatable && items.length === 0 && sentCount === 0) return null
  return (
    <div className="container mx-auto space-y-2 px-4 pt-3 text-sm">
      {updatable && (
        <div role="status" className={`flex flex-wrap items-center justify-between gap-2 ${ui.notice}`}>
          <span>新しい版があります</span>
          <button type="button" onClick={applyUpdate} className={`${ui.btnSecondary} ${ui.btnSmall}`}>更新する</button>
        </div>
      )}
      {waiting.length > 0 && (
        <div role="status" className={`flex flex-wrap items-center justify-between gap-2 ${ui.notice}`}>
          <span>送信待ちの記録 {waiting.length}件（この端末に保存しています）</span>
          {needsLogin || status === 'anonymous'
            ? <Link to="/account" className="underline">ログインして送る</Link>
            : <button type="button" onClick={() => { void flushOutbox() }} className={`${ui.btnSecondary} ${ui.btnSmall}`}>今すぐ送る</button>}
        </div>
      )}
      {items.filter((item) => item.error).map((item) => (
        <div key={item.id} role="alert" className={`flex flex-wrap items-center justify-between gap-2 ${ui.notice}`}>
          <span>{item.record.date}の記録を保存できませんでした（{item.error}）</span>
          <button type="button" onClick={async () => { if (await confirm({ message: 'この送信待ちの記録を破棄しますか？', actionLabel: '破棄する' })) void discard(item.id) }} className={`${ui.btnSecondary} ${ui.btnSmall}`}>破棄</button>
        </div>
      ))}
      {items.length === 0 && sentCount > 0 && (
        <div role="status" className={ui.success}>
          送信待ちの記録を保存しました。<Link to="/history" reloadDocument className="underline">履歴を見る</Link>
        </div>
      )}
      {dialog}
    </div>
  )
}
