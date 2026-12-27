import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { approveUser, issueInvitation, listPendingUsers, PendingUser, rejectUser, revokeInvitation } from '../api/admin'
import { useAuth } from '../auth/AuthContext'
import { formatDateTime } from '../utils/date'
import { ui } from '../styles/ui'
import { PageContainer, PageHeader } from '../components/Layout'

const DEFAULT_EXPIRES_IN_DAYS = 7
const MAX_EXPIRES_IN_DAYS = 30

// 今回の画面で発行した招待。トークンは画面を離れると確認できないため、ここにだけ残す
type IssuedItem = { id: number; token: string; expiresAt: string; revoked: boolean }

// ルートは RequireAuth で囲む。ここでは ADMIN 以外に管理の操作を見せない
export default function Admin(): JSX.Element {
  const { account } = useAuth()

  if (account?.role !== 'ADMIN') {
    return (
      <PageContainer>
        <PageHeader title="管理" />
        <div className={`${ui.card} !p-4`}>
          <p className={ui.muted}>この画面は管理者（Admin）だけが利用できます。</p>
          <Link to="/" className={`mt-4 inline-block ${ui.link}`}>ホームへ戻る</Link>
        </div>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <PageHeader title="管理" />
      <div className="space-y-4">
        <PendingUsersPanel />
        <InvitationForm />
      </div>
    </PageContainer>
  )
}

// 招待の発行。発行したトークンを申請用の案内として表示し、コピーと失効ができる
function InvitationForm(): JSX.Element {
  const [days, setDays] = useState<number | ''>(DEFAULT_EXPIRES_IN_DAYS)
  const [issued, setIssued] = useState<IssuedItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function issue(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    if (days === '' || !Number.isInteger(days) || days < 1 || days > MAX_EXPIRES_IN_DAYS) {
      setError(`有効日数は1〜${MAX_EXPIRES_IN_DAYS}日の整数で入力してください`)
      return
    }
    setBusy(true)
    try {
      const invitation = await issueInvitation(days)
      setIssued((list) => [{ ...invitation, revoked: false }, ...list])
      setError(null)
      setMessage('招待を発行しました。下の招待コードを申請する人に伝えてください。')
    } catch (e) {
      setError(e instanceof Error ? e.message : '招待を発行できませんでした')
    } finally { setBusy(false) }
  }

  async function revoke(item: IssuedItem) {
    setMessage(null)
    try {
      await revokeInvitation(item.id)
      setIssued((list) => list.map((current) => current.id === item.id ? { ...current, revoked: true } : current))
      setError(null)
      setMessage('招待を失効しました。このコードでは登録できません。')
    } catch (e) {
      setError(e instanceof Error ? e.message : '招待を失効できませんでした')
    }
  }

  async function copy(token: string) {
    setMessage(null)
    try {
      await navigator.clipboard.writeText(token)
      setError(null)
      setMessage('招待コードをコピーしました。')
    } catch {
      setError('コピーできませんでした。招待コードを選んで手動でコピーしてください。')
    }
  }

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="admin-invitation-heading">
      <h3 id="admin-invitation-heading" className={ui.cardTitle}>招待の発行</h3>
      {/* 範囲の検査は画面の案内文で出す（ブラウザ標準の吹き出しにしない） */}
      <form onSubmit={issue} noValidate className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="admin-invitation-days" className={ui.label}>有効日数（1〜{MAX_EXPIRES_IN_DAYS}日）</label>
          <input
            id="admin-invitation-days"
            type="number"
            min={1}
            max={MAX_EXPIRES_IN_DAYS}
            step={1}
            value={days}
            onChange={(e) => setDays(e.target.value ? Number(e.target.value) : '')}
            className={`w-32 ${ui.input}`}
          />
        </div>
        <button type="submit" disabled={busy} className={ui.btnPrimary}>{busy ? '発行中...' : '招待を発行'}</button>
      </form>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}

      {issued.length > 0 && (
        <div className="mt-5">
          <p className={`mb-2 ${ui.muted}`}>
            申請用の案内: 申請する人は、ログイン画面の「新規登録」で下の招待コードを入力し、ユーザー名とパスワードを登録します。
            <strong className="block text-gray-100">このトークンは一度しか表示されません。</strong>
          </p>
          <ul className="space-y-3">
            {issued.map((item) => (
              <li key={item.id} className={ui.panel}>
                <p className={`mb-1 ${ui.muted}`}>有効期限: {formatDateTime(item.expiresAt)} まで</p>
                <p className="mb-2 break-all font-mono text-gray-100">{item.token}</p>
                {item.revoked ? (
                  <p className={ui.muted}>失効済み</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => copy(item.token)} className={ui.btnSecondary}>コピー</button>
                    <button type="button" onClick={() => revoke(item)} className={ui.btnDanger}>この招待を失効</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// 承認待ちの申請一覧。承認・却下は確認を挟み、実行後に一覧を取り直す
function PendingUsersPanel(): JSX.Element {
  const [users, setUsers] = useState<PendingUser[] | null>(null)
  const [confirming, setConfirming] = useState<{ id: number; action: 'approve' | 'reject' } | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setUsers(await listPendingUsers())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '承認待ちの申請を取得できませんでした')
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function decide(user: PendingUser, action: 'approve' | 'reject') {
    setBusyId(user.id)
    setMessage(null)
    try {
      if (action === 'approve') await approveUser(user.id)
      else await rejectUser(user.id)
      setConfirming(null)
      setMessage(`${user.displayName || user.username}さんを${action === 'approve' ? '承認' : '却下'}しました。`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作できませんでした')
    } finally { setBusyId(null) }
  }

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="admin-pending-heading">
      <h3 id="admin-pending-heading" className={ui.cardTitle}>承認待ちの申請</h3>
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mb-3 ${ui.success}`}>{message}</div>}
      {users === null && !error && <p className={ui.muted}>読み込み中...</p>}
      {users !== null && users.length === 0 && <p className={ui.muted}>承認待ちの申請はありません。</p>}
      {users !== null && users.length > 0 && (
        <ul className="space-y-2">
          {users.map((user) => {
            const name = user.displayName || user.username
            const busy = busyId === user.id
            return (
              <li key={user.id} className={`${ui.panel} !p-3`}>
                <p className="font-semibold text-gray-100">{name}</p>
                <p className={`mb-2 ${ui.muted}`}>ユーザー名: {user.username} ／ 申請日時: {formatDateTime(user.createdAt)}</p>
                {confirming?.id === user.id ? (
                  <div className="border-t border-white/10 pt-2">
                    <p className="mb-2 text-gray-100">
                      {confirming.action === 'approve'
                        ? `「${name}」を承認します。承認すると本人がログインできるようになります。`
                        : `「${name}」を却下します。却下するとログインできません。`}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(user, confirming.action)}
                        className={`${confirming.action === 'approve' ? ui.btnSuccess : ui.btnDanger} ${ui.btnSmall}`}
                      >
                        {confirming.action === 'approve' ? '承認する' : '却下する'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setConfirming(null)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>やめる</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => setConfirming({ id: user.id, action: 'approve' })} className={`${ui.btnSuccess} ${ui.btnSmall}`}>承認</button>
                    <button type="button" disabled={busy} onClick={() => setConfirming({ id: user.id, action: 'reject' })} className={`${ui.btnDanger} ${ui.btnSmall}`}>却下</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
