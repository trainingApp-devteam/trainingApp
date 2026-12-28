import React, { useEffect, useState } from "react"
import { useLocation, useNavigate } from 'react-router-dom'
import { acceptInvitation, Account as AccountInfo, changePassword, deleteAccount, login, updateAccount } from '../api/auth'
import { onAuthChanged } from '../api/authEvents'
import { createSessionCheck } from '../auth/sessionCheck'
import ConnectingNotice from '../components/ConnectingNotice'
import { ConnectorStatus, getConnectorStatus, issueConnectorUrl, revokeConnectorUrl } from '../api/connector'
import { downloadExport, ExportKind } from '../api/exports'
import GoogleHealthCard from '../components/GoogleHealthCard'
import { formatDateTime } from '../utils/date'
import { ui } from '../styles/ui'
import { useConfirm } from '../components/ConfirmDialog'
import { PageContainer, PageHeader } from '../components/Layout'

export default function Account(): JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = (location.state as { from?: string } | null)?.from
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [invitationToken, setInvitationToken] = useState('')
  const [current, setCurrent] = useState<AccountInfo | null>(null)
  // サーバーの答えが出るまでは、ログインのフォームを出さない
  const [server, setServer] = useState<'checking' | 'unreachable' | 'answered'>('checking')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const check = createSessionCheck({
      onAccount(account) { setCurrent(account); setServer('answered') },
      onRejected() { setCurrent(null); setServer('answered') },
      onUnavailable() { setServer('unreachable'); return true },
    })
    check.run()
    window.addEventListener('online', check.retryNow)
    const unsubscribe = onAuthChanged(check.run)
    return () => {
      check.cancel()
      window.removeEventListener('online', check.retryNow)
      unsubscribe()
    }
  }, [])

  async function submitLogin() {
    setBusy(true); setError(null); setMessage(null)
    try {
      setCurrent(await login(username, password))
      navigate(returnTo || '/', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ログインできませんでした')
    } finally { setBusy(false) }
  }

  function switchMode(next: 'login' | 'register') {
    setMode(next)
    setError(null)
    setMessage(null)
  }

  async function submitRegistration() {
    setBusy(true); setError(null); setMessage(null)
    try {
      await acceptInvitation({ token: invitationToken, username, displayName, password })
      setMessage('申請を受け付けました。管理者の承認後にログインできます。')
      setPassword('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '登録できませんでした')
    } finally { setBusy(false) }
  }

  return (
    <PageContainer>
      <PageHeader title="アカウント" />
      <div className="space-y-4">
        {!current && server === 'answered' && <p className={ui.muted}>筋トレの記録と、体重の推移を確認できるアプリです。</p>}
        <div className={`${ui.card} !p-4`}>
          {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
          {message && <div role="status" className={`mb-3 ${ui.success}`}>{message}</div>}
          {!current && server === 'checking' && <p className="text-gray-300">読み込み中...</p>}
          {!current && server === 'unreachable' && <ConnectingNotice />}
          {!current && server === 'answered' && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (mode === 'login') submitLogin()
              else submitRegistration()
            }}
          >
            <h3 className="mb-3 text-lg font-semibold text-gray-100">{mode === 'login' ? 'ログイン' : '新規登録'}</h3>
            {mode === 'login' && returnTo && !message && <p className={`mb-3 ${ui.muted}`}>この画面を利用するにはログインが必要です。</p>}
            {mode === 'register' && <>
              <div className="mb-3"><label htmlFor="account-invitation" className={ui.label}>招待コード</label>
                <input id="account-invitation" value={invitationToken} onChange={e => setInvitationToken(e.target.value)} className={ui.input} /></div>
              <div className="mb-3"><label htmlFor="account-display-name" className={ui.label}>表示名</label>
                <input id="account-display-name" value={displayName} onChange={e => setDisplayName(e.target.value)} className={ui.input} /></div>
            </>}
            <div className="mb-3"><label htmlFor="account-username" className={ui.label}>ユーザー名</label>
              <input id="account-username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} className={ui.input} /></div>
            <div className="mb-4"><label htmlFor="account-password" className={ui.label}>パスワード</label>
              <input id="account-password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} className={ui.input} /></div>
            <button type="submit" disabled={busy} className={`w-full py-2.5 ${ui.btnPrimary}`}>
              {busy ? '処理中...' : mode === 'login' ? 'ログイン' : '登録申請'}
            </button>
            <p className={`mt-4 ${ui.muted}`}>
              {mode === 'login' ? (
                <>アカウントをお持ちでない方は <button type="button" onClick={() => switchMode('register')} className={ui.link}>新規登録</button></>
              ) : (
                <>登録済みの方は <button type="button" onClick={() => switchMode('login')} className={ui.link}>ログインへ戻る</button></>
              )}
            </p>
          </form>
          )}

          {current && (
            <div className="text-gray-100">
              ログイン中: <strong className="text-lg">{current.displayName || current.username}</strong>（{current.role}）
              <div className={`mt-1 ${ui.muted}`}>ユーザー名（ログインID）: {current.username}</div>
            </div>
          )}
        </div>

        {current && (
          <>
            {/* 項目が多いので種類ごとにまとめ、上から直接移れるようにする */}
            <nav aria-label="設定の目次" className="flex flex-wrap gap-2">
              {SETTING_GROUPS.map((group) => (
                <a key={group.id} href={`#${group.id}`} className="rounded-full bg-gray-700 px-3 py-1 text-sm text-gray-100 hover:bg-gray-600">{group.title}</a>
              ))}
            </nav>

            <SettingGroup group={SETTING_GROUPS[0]}>
              <DisplayNameForm current={current} onChanged={setCurrent} />
              <TargetWeightForm current={current} onChanged={setCurrent} />
            </SettingGroup>
            <SettingGroup group={SETTING_GROUPS[1]}>
              <GoogleHealthCard />
              <ClaudeConnectorForm />
            </SettingGroup>
            <SettingGroup group={SETTING_GROUPS[2]}>
              <DataExportForm />
            </SettingGroup>
            <SettingGroup group={SETTING_GROUPS[3]}>
              <PasswordForm />
              <DeleteAccountForm />
            </SettingGroup>
          </>
        )}
      </div>
    </PageContainer>
  )
}

const SETTING_GROUPS = [
  { id: 'account-profile', title: 'プロフィール' },
  { id: 'account-connections', title: '連携' },
  { id: 'account-data', title: 'データ' },
  { id: 'account-security', title: 'パスワードと削除' },
]

function SettingGroup({ group, children }: { group: { id: string; title: string }; children: React.ReactNode }): JSX.Element {
  return (
    <div id={group.id} className="scroll-mt-20 space-y-4">
      <p className="pt-2 text-sm font-semibold text-gray-300">{group.title}</p>
      {children}
    </div>
  )
}

// アカウント名（ヘッダー等に表示する表示名）の変更
function DisplayNameForm({ current, onChanged }: { current: AccountInfo; onChanged: (account: AccountInfo) => void }): JSX.Element {
  const [displayName, setDisplayName] = useState(current.displayName)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    const name = displayName.trim()
    if (!name) return setError('アカウント名を入力してください')
    if (name.length > 100) return setError('アカウント名は100文字以内で入力してください')
    setBusy(true)
    try {
      onChanged(await updateAccount({ displayName: name }))
      setError(null)
      setMessage('アカウント名を変更しました')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'アカウント名を変更できませんでした')
    } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} className={`${ui.card} !p-4`} aria-labelledby="account-name-heading">
      <h3 id="account-name-heading" className={ui.cardTitle}>アカウント名の変更</h3>
      <label htmlFor="account-new-display-name" className={ui.label}>アカウント名</label>
      <input id="account-new-display-name" maxLength={100} value={displayName} onChange={e => setDisplayName(e.target.value)} className={`mb-3 ${ui.input}`} />
      <p className={`mb-3 ${ui.muted}`}>ヘッダーなどに表示される名前です。ログインに使うユーザー名は変わりません。</p>
      <button type="submit" disabled={busy} className={ui.btnSuccess}>{busy ? '処理中...' : 'アカウント名を変更'}</button>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
    </form>
  )
}

// 目標体重の登録・変更・解除。身体測定画面で最新の体重との差に使う
function TargetWeightForm({ current, onChanged }: { current: AccountInfo; onChanged: (account: AccountInfo) => void }): JSX.Element {
  const registered = current.targetWeightKg ?? null
  const [target, setTarget] = useState<number | ''>(registered ?? '')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function change(targetWeightKg: number | null, done: string): Promise<boolean> {
    setBusy(true)
    try {
      onChanged(await updateAccount({ targetWeightKg }))
      setError(null)
      setMessage(done)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '目標体重を変更できませんでした')
      return false
    } finally { setBusy(false) }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    if (target === '' || target < 20 || target > 300) return setError('目標体重は20〜300の範囲で入力してください')
    if (Math.abs(Math.round(target * 10) - target * 10) > 1e-9) return setError('目標体重は小数第1位までで入力してください')
    await change(Number(target), registered === null ? '目標体重を登録しました' : '目標体重を変更しました')
  }

  async function clear() {
    setMessage(null)
    if (await change(null, '目標体重を解除しました')) setTarget('')
  }

  return (
    <form onSubmit={save} className={`${ui.card} !p-4`} aria-labelledby="account-target-heading">
      <h3 id="account-target-heading" className={ui.cardTitle}>目標体重</h3>
      <label htmlFor="account-target-weight" className={ui.label}>目標体重(kg)</label>
      <input id="account-target-weight" type="number" step="0.1" value={target as any} onChange={e => setTarget(e.target.value ? Number(e.target.value) : '')} className={`mb-3 ${ui.input}`} />
      <p className={`mb-3 ${ui.muted}`}>身体測定の画面で、最新の体重との差を表示します。</p>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={ui.btnSuccess}>{registered === null ? '登録' : '保存'}</button>
        {registered !== null && <button type="button" disabled={busy} onClick={clear} className={ui.btnSecondary}>目標体重を解除</button>}
      </div>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
    </form>
  )
}

// Claude（チャット）から記録するための秘密のURLの発行・再発行・無効化。
// URLはサーバーにハッシュしか残らないため、発行した直後のこの画面でだけ表示する
function ClaudeConnectorForm(): JSX.Element {
  const [status, setStatus] = useState<ConnectorStatus | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getConnectorStatus().then(setStatus).catch(() => setStatus(null))
  }, [])

  const { confirm, dialog } = useConfirm()

  async function issue() {
    if (status?.issued && !await confirm({ message: '今のURLは使えなくなります。新しいURLを発行しますか？', actionLabel: '再発行する', danger: false })) return
    setBusy(true); setError(null); setMessage(null)
    try {
      const issued = await issueConnectorUrl()
      setUrl(issued.url)
      setStatus({ issued: true, createdAt: issued.createdAt, lastUsedAt: null })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'URLを発行できませんでした')
    } finally { setBusy(false) }
  }

  async function revoke() {
    if (!await confirm({ message: 'URLを無効にすると、Claudeから記録できなくなります。無効にしますか？', actionLabel: '無効にする' })) return
    setBusy(true); setError(null); setMessage(null)
    try {
      await revokeConnectorUrl()
      setUrl(null)
      setStatus({ issued: false, createdAt: null, lastUsedAt: null })
      setMessage('URLを無効にしました')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'URLを無効にできませんでした')
    } finally { setBusy(false) }
  }

  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setMessage('URLをコピーしました')
    } catch {
      setError('コピーできませんでした。URLを選択してコピーしてください')
    }
  }

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="account-connector-heading">
      <h3 id="account-connector-heading" className={ui.cardTitle}>Claudeから記録する</h3>
      <p className={`mb-3 ${ui.muted}`}>
        URLをClaudeのカスタムコネクタに登録すると、チャットに「ベンチプレス 60kg×10回×3セット」のように書くだけで記録できます。
        URLを知っている人は誰でもあなたの記録を書き込めるため、人に見せないでください。
      </p>
      {status?.issued && !url && (
        <p className={`mb-3 ${ui.muted}`}>
          発行済み（{status.createdAt ? formatDateTime(status.createdAt) : '-'}）
          {status.lastUsedAt ? `・最後に使われた日時 ${formatDateTime(status.lastUsedAt)}` : '・まだ使われていません'}。
          URLは発行したときにだけ表示します。分からなくなったら再発行してください。
        </p>
      )}
      {url && (
        <div className={`mb-3 ${ui.panel}`}>
          <label htmlFor="account-connector-url" className={ui.label}>あなた専用のURL（この画面を離れると再表示できません）</label>
          <input id="account-connector-url" readOnly value={url} onFocus={e => e.target.select()} className={`mb-2 ${ui.input}`} />
          <button type="button" onClick={copy} className={`${ui.btnSecondary} ${ui.btnSmall}`}>コピー</button>
          <p className={`mt-3 ${ui.muted}`}>
            Claudeの「設定」→「コネクタ」→「カスタムコネクタを追加」で、名前（例: TrainingApp）とこのURLを入力して追加します。
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || status === null} onClick={issue} className={ui.btnSuccess}>
          {busy ? '処理中...' : status?.issued ? 'URLを再発行' : 'URLを発行'}
        </button>
        {status?.issued && <button type="button" disabled={busy} onClick={revoke} className={ui.btnSecondary}>URLを無効にする</button>}
      </div>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
      {dialog}
    </section>
  )
}

// 本人のデータをCSVで保存する（認証済みの利用者だけに表示する）
function DataExportForm(): JSX.Element {
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function download(kind: ExportKind) {
    setBusy(kind)
    setError(null)
    try {
      await downloadExport(kind)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ダウンロードできませんでした')
    } finally { setBusy(null) }
  }

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="account-export-heading">
      <h3 id="account-export-heading" className={ui.cardTitle}>データをダウンロード</h3>
      <p className={`mb-3 ${ui.muted}`}>自分の記録だけをCSVで保存します。Excelで開けます。</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => download('training-sessions')} className={ui.btnSecondary}>
          {busy === 'training-sessions' ? '準備中...' : 'トレーニング記録CSV'}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => download('body-measurements')} className={ui.btnSecondary}>
          {busy === 'body-measurements' ? '準備中...' : '身体測定CSV'}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => download('daily-steps')} className={ui.btnSecondary}>
          {busy === 'daily-steps' ? '準備中...' : '歩数CSV'}
        </button>
      </div>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
    </section>
  )
}

// アカウントと本人のデータの削除（元に戻せない操作）。現在のパスワードと確認チェックがそろったときだけ実行できる
function DeleteAccountForm(): JSX.Element {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!password) return setError('現在のパスワードを入力してください')
    if (!confirmed) return setError('削除することを確認するチェックを入れてください')
    setBusy(true)
    try {
      await deleteAccount(password)
      navigate('/', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'アカウントを削除できませんでした')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className={`${ui.dangerCard} !p-4`} aria-labelledby="account-delete-heading">
      <h3 id="account-delete-heading" className={ui.cardTitle}>アカウントを削除</h3>
      <p className={`mb-3 ${ui.muted}`}>アカウントと、記録・身体測定・メニューなど本人のデータをすべて削除します。削除したデータは元に戻せません。</p>
      <div className="mb-3"><label htmlFor="account-delete-password" className={ui.label}>現在のパスワード（本人確認）</label>
        <input id="account-delete-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className={ui.input} /></div>
      <label className={`mb-4 flex items-start gap-2 ${ui.muted}`}>
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />
        <span>元に戻せないことを理解したうえで、このアカウントと本人のデータを削除します</span>
      </label>
      <button type="submit" disabled={busy || !password || !confirmed} className={ui.btnDanger}>{busy ? '削除中...' : 'アカウントを削除'}</button>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
    </form>
  )
}

function PasswordForm(): JSX.Element {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    if (!currentPassword) return setError('現在のパスワードを入力してください')
    if (newPassword.length < 12 || newPassword.length > 128) return setError('新しいパスワードは12〜128文字で入力してください')
    if (newPassword !== confirmation) return setError('新しいパスワード（確認）が一致しません')
    if (newPassword === currentPassword) return setError('現在と異なるパスワードを入力してください')
    setBusy(true)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword(''); setNewPassword(''); setConfirmation('')
      setError(null)
      setMessage('パスワードを変更しました。次回から新しいパスワードでログインしてください')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'パスワードを変更できませんでした')
    } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} className={`${ui.card} !p-4`} aria-labelledby="account-password-heading">
      <h3 id="account-password-heading" className={ui.cardTitle}>パスワードの変更</h3>
      <div className="mb-3"><label htmlFor="account-current-password" className={ui.label}>現在のパスワード</label>
        <input id="account-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className={ui.input} /></div>
      <div className="mb-3"><label htmlFor="account-new-password" className={ui.label}>新しいパスワード（12文字以上）</label>
        <input id="account-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className={ui.input} /></div>
      <div className="mb-4"><label htmlFor="account-confirm-password" className={ui.label}>新しいパスワード（確認）</label>
        <input id="account-confirm-password" type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} className={ui.input} /></div>
      <button type="submit" disabled={busy} className={ui.btnSuccess}>{busy ? '処理中...' : 'パスワードを変更'}</button>
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
    </form>
  )
}