import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import Account from '../Account'
import { acceptInvitation, changePassword, deleteAccount, getCurrentAccount, login, updateAccount } from '../../api/auth'
import { downloadExport } from '../../api/exports'
import { getConnectorStatus, issueConnectorUrl, revokeConnectorUrl } from '../../api/connector'

vi.mock('../../api/auth', () => ({
  getCurrentAccount: vi.fn(),
  login: vi.fn(),
  acceptInvitation: vi.fn(),
  updateAccount: vi.fn(),
  changePassword: vi.fn(),
  deleteAccount: vi.fn(),
}))
vi.mock('../../api/exports', () => ({ downloadExport: vi.fn() }))
vi.mock('../../api/health', () => ({
  getGoogleHealthStatus: vi.fn(() => Promise.resolve({ configured: false, connected: false, connectedAt: null, lastSyncedAt: null })),
  startGoogleHealthConnect: vi.fn(),
  disconnectGoogleHealth: vi.fn(),
}))
vi.mock('../../api/connector', () => ({
  getConnectorStatus: vi.fn(() => Promise.resolve({ issued: false, createdAt: null, lastUsedAt: null })),
  issueConnectorUrl: vi.fn(),
  revokeConnectorUrl: vi.fn(),
}))

const member = { id: 2, username: 'taro', displayName: '太郎', role: 'USER' as const }

function Destination() {
  const location = useLocation()
  return <div>moved to {location.pathname}{location.search}</div>
}

function renderAccount(entry: string | { pathname: string; state: unknown } = '/account') {
  return render(
    <MemoryRouter initialEntries={[entry as any]}>
      <Routes>
        <Route path="/account" element={<Account />} />
        <Route path="*" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  )
}

// ログイン後の設定はタブに分かれている。最初は「プロフィール」
const openTab = async (name: 'プロフィール' | '連携' | 'データ' | '安全') => userEvent.click(await screen.findByRole('tab', { name }))

describe('Account screen when logged out', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(getCurrentAccount).mockReset().mockRejectedValue(new Error('unauthenticated'))
    vi.mocked(login).mockReset().mockResolvedValue(member)
    vi.mocked(acceptInvitation).mockReset().mockResolvedValue({ status: 'PENDING_APPROVAL' })
  })

  test('has exactly one login button and no logout button', async () => {
    renderAccount()

    expect(await screen.findByRole('button', { name: 'ログイン' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /ログイン/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'トレーニング記録CSV' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
  })

  test('does not show the login form before the server answers', () => {
    vi.mocked(getCurrentAccount).mockReturnValue(new Promise(() => {}))
    renderAccount()

    expect(screen.getByText('読み込み中...')).toBeInTheDocument()
    expect(screen.queryByLabelText('パスワード')).not.toBeInTheDocument()
  })

  test('waits, without the login form, while the server is restarting', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(getCurrentAccount).mockRejectedValueOnce(new TypeError('通信できません')).mockResolvedValue(member)
      renderAccount()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(screen.getByRole('status')).toHaveTextContent('サーバーに接続しています')
      expect(screen.queryByLabelText('パスワード')).not.toBeInTheDocument()

      await act(() => vi.advanceTimersByTimeAsync(3000))

      expect(screen.getByText('ログイン中:', { exact: false })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  test('logs in with the form and goes to the home screen', async () => {
    const user = userEvent.setup()
    renderAccount()

    await user.type(await screen.findByLabelText('ユーザー名'), 'taro')
    await user.type(screen.getByLabelText('パスワード'), 'secret-password')
    await user.click(screen.getByRole('button', { name: 'ログイン' }))

    expect(login).toHaveBeenCalledWith('taro', 'secret-password')
    expect(await screen.findByText('moved to /')).toBeInTheDocument()
  })

  test('submits with the Enter key', async () => {
    const user = userEvent.setup()
    renderAccount()

    await user.type(await screen.findByLabelText('ユーザー名'), 'taro')
    await user.type(screen.getByLabelText('パスワード'), 'secret-password{Enter}')

    expect(login).toHaveBeenCalledWith('taro', 'secret-password')
  })

  test('returns to the page that required login', async () => {
    const user = userEvent.setup()
    renderAccount({ pathname: '/account', state: { from: '/record?menuId=3&autoStart=1' } })

    expect(await screen.findByText('この画面を利用するにはログインが必要です。')).toBeInTheDocument()
    await user.type(screen.getByLabelText('ユーザー名'), 'taro')
    await user.type(screen.getByLabelText('パスワード'), 'secret-password')
    await user.click(screen.getByRole('button', { name: 'ログイン' }))

    expect(await screen.findByText('moved to /record?menuId=3&autoStart=1')).toBeInTheDocument()
  })

  test('shows the login error and stays on the screen', async () => {
    const user = userEvent.setup()
    vi.mocked(login).mockRejectedValue(new Error('ユーザー名またはパスワードが正しくありません。'))
    renderAccount()

    await user.type(await screen.findByLabelText('ユーザー名'), 'taro')
    await user.type(screen.getByLabelText('パスワード'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'ログイン' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('ユーザー名またはパスワードが正しくありません。')
    expect(screen.queryByText(/moved to/)).not.toBeInTheDocument()
  })

  test('switches to 新規登録 (not 招待で登録) and registers with an invitation code', async () => {
    const user = userEvent.setup()
    renderAccount()

    expect(screen.queryByText('招待で登録')).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: '新規登録' }))

    expect(screen.getByRole('heading', { name: '新規登録' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ログイン' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('招待コード'), 'invite-token')
    await user.type(screen.getByLabelText('表示名'), '太郎')
    await user.type(screen.getByLabelText('ユーザー名'), 'taro')
    await user.type(screen.getByLabelText('パスワード'), 'long-enough-password')
    await user.click(screen.getByRole('button', { name: '登録申請' }))

    expect(acceptInvitation).toHaveBeenCalledWith({ token: 'invite-token', username: 'taro', displayName: '太郎', password: 'long-enough-password' })
    expect(await screen.findByRole('status')).toHaveTextContent('申請を受け付けました')

    await user.click(screen.getByRole('button', { name: 'ログインへ戻る' }))
    expect(screen.getByRole('button', { name: 'ログイン' })).toBeInTheDocument()
    expect(screen.queryByLabelText('招待コード')).not.toBeInTheDocument()
  })
})

describe('Account screen when logged in', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
  })

  test('shows who is logged in, without login, logout, or body weight controls', async () => {
    renderAccount()

    expect(await screen.findByText('太郎')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ログイン/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('体重（kg）')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument()
  })

  test('no longer explains the body weight used for calorie estimates', async () => {
    renderAccount()

    await screen.findByText('太郎')
    expect(screen.queryByText(/カロリー推定に使う体重/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '身体測定' })).not.toBeInTheDocument()
  })

  test('changes the account name', async () => {
    const user = userEvent.setup()
    vi.mocked(updateAccount).mockReset().mockResolvedValue({ ...member, displayName: '次郎' })
    renderAccount()
    const form = await screen.findByRole('form', { name: 'アカウント名の変更' })

    const input = within(form).getByLabelText('アカウント名')
    expect(input).toHaveValue('太郎')
    await user.clear(input)
    await user.type(input, '  次郎 ')
    await user.click(within(form).getByRole('button', { name: 'アカウント名を変更' }))

    expect(updateAccount).toHaveBeenCalledWith({ displayName: '次郎' })
    expect(await within(form).findByRole('status')).toHaveTextContent('アカウント名を変更しました')
    expect(screen.getByText('次郎')).toBeInTheDocument()
  })

  test('rejects an empty account name without calling the server', async () => {
    const user = userEvent.setup()
    vi.mocked(updateAccount).mockReset()
    renderAccount()
    const form = await screen.findByRole('form', { name: 'アカウント名の変更' })

    await user.clear(within(form).getByLabelText('アカウント名'))
    await user.click(within(form).getByRole('button', { name: 'アカウント名を変更' }))

    expect(within(form).getByRole('alert')).toHaveTextContent('アカウント名を入力してください')
    expect(updateAccount).not.toHaveBeenCalled()
  })

  test('registers the target weight, then clears it with null', async () => {
    const user = userEvent.setup()
    vi.mocked(updateAccount).mockReset().mockImplementation(async (changes) => ({ ...member, ...changes }))
    renderAccount()
    const form = await screen.findByRole('form', { name: '目標体重' })

    await user.type(within(form).getByLabelText('目標体重(kg)'), '65.5')
    await user.click(within(form).getByRole('button', { name: '登録' }))

    expect(updateAccount).toHaveBeenCalledWith({ targetWeightKg: 65.5 })
    expect(await within(form).findByRole('status')).toHaveTextContent('目標体重を登録しました')
    await user.click(within(form).getByRole('button', { name: '目標体重を解除' }))

    expect(updateAccount).toHaveBeenLastCalledWith({ targetWeightKg: null })
    expect(await within(form).findByRole('status')).toHaveTextContent('目標体重を解除しました')
    expect(within(form).getByLabelText('目標体重(kg)')).toHaveValue(null)
    expect(within(form).queryByRole('button', { name: '目標体重を解除' })).not.toBeInTheDocument()
  })

  test('shows the registered target weight and rejects an out-of-range value without calling the server', async () => {
    const user = userEvent.setup()
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, targetWeightKg: 70 })
    vi.mocked(updateAccount).mockReset()
    renderAccount()
    const form = await screen.findByRole('form', { name: '目標体重' })
    expect(within(form).getByLabelText('目標体重(kg)')).toHaveValue(70)

    await user.clear(within(form).getByLabelText('目標体重(kg)'))
    await user.type(within(form).getByLabelText('目標体重(kg)'), '19.9')
    await user.click(within(form).getByRole('button', { name: '保存' }))

    expect(within(form).getByRole('alert')).toHaveTextContent('目標体重は20〜300の範囲で入力してください')
    expect(updateAccount).not.toHaveBeenCalled()
  })

  test('downloads the training session, body measurement and steps CSVs', async () => {
    const user = userEvent.setup()
    vi.mocked(downloadExport).mockReset().mockResolvedValue(undefined)
    renderAccount()

    await openTab('データ')
    await user.click(await screen.findByRole('button', { name: 'トレーニング記録CSV' }))
    expect(downloadExport).toHaveBeenLastCalledWith('training-sessions')
    await user.click(screen.getByRole('button', { name: '身体測定CSV' }))
    expect(downloadExport).toHaveBeenLastCalledWith('body-measurements')
    await user.click(screen.getByRole('button', { name: '歩数CSV' }))
    expect(downloadExport).toHaveBeenLastCalledWith('daily-steps')
    expect(downloadExport).toHaveBeenCalledTimes(3)
  })

  test('shows the error when the CSV download fails', async () => {
    const user = userEvent.setup()
    vi.mocked(downloadExport).mockReset().mockRejectedValue(new Error('APIエラー (500)'))
    renderAccount()

    await openTab('データ')
    await user.click(await screen.findByRole('button', { name: 'トレーニング記録CSV' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('APIエラー (500)')
  })

  test('deletes the account only after the password and the confirmation, then goes to the home screen', async () => {
    const user = userEvent.setup()
    vi.mocked(deleteAccount).mockReset().mockResolvedValue(undefined)
    renderAccount()
    await openTab('安全')
    const form = await screen.findByRole('form', { name: 'アカウントを削除' })
    const button = within(form).getByRole('button', { name: 'アカウントを削除' })

    expect(button).toBeDisabled()
    await user.type(within(form).getByLabelText('現在のパスワード（本人確認）'), 'test-password-123')
    expect(button).toBeDisabled()
    await user.click(within(form).getByRole('checkbox'))
    expect(button).toBeEnabled()
    await user.click(button)

    expect(deleteAccount).toHaveBeenCalledWith('test-password-123')
    expect(await screen.findByText('moved to /')).toBeInTheDocument()
  })

  test('keeps the account and shows the error when the password is wrong', async () => {
    const user = userEvent.setup()
    vi.mocked(deleteAccount).mockReset().mockRejectedValue(new Error('現在のパスワードが正しくありません。'))
    renderAccount()
    await openTab('安全')
    const form = await screen.findByRole('form', { name: 'アカウントを削除' })

    await user.type(within(form).getByLabelText('現在のパスワード（本人確認）'), 'wrong-password')
    await user.click(within(form).getByRole('checkbox'))
    await user.click(within(form).getByRole('button', { name: 'アカウントを削除' }))

    expect(await within(form).findByRole('alert')).toHaveTextContent('現在のパスワードが正しくありません。')
    expect(screen.queryByText(/moved to/)).not.toBeInTheDocument()
    expect(screen.getByText('太郎')).toBeInTheDocument()
  })

  test('changes the password after confirming the new one', async () => {
    const user = userEvent.setup()
    vi.mocked(changePassword).mockReset().mockResolvedValue(undefined)
    renderAccount()
    await openTab('安全')
    const form = await screen.findByRole('form', { name: 'パスワードの変更' })

    await user.type(within(form).getByLabelText('現在のパスワード'), 'old-password-123')
    await user.type(within(form).getByLabelText('新しいパスワード（12文字以上）'), 'new-password-456')
    await user.type(within(form).getByLabelText('新しいパスワード（確認）'), 'new-password-456')
    await user.click(within(form).getByRole('button', { name: 'パスワードを変更' }))

    expect(changePassword).toHaveBeenCalledWith('old-password-123', 'new-password-456')
    expect(await within(form).findByRole('status')).toHaveTextContent('パスワードを変更しました')
    expect(within(form).getByLabelText('現在のパスワード')).toHaveValue('')
  })

  test('checks the new password locally and shows a server error for a wrong current password', async () => {
    const user = userEvent.setup()
    vi.mocked(changePassword).mockReset().mockRejectedValue(new Error('現在のパスワードが正しくありません。'))
    renderAccount()
    await openTab('安全')
    const form = await screen.findByRole('form', { name: 'パスワードの変更' })
    const newPassword = within(form).getByLabelText('新しいパスワード（12文字以上）')
    const confirmation = within(form).getByLabelText('新しいパスワード（確認）')

    await user.type(within(form).getByLabelText('現在のパスワード'), 'old-password-123')
    await user.type(newPassword, 'short')
    await user.click(within(form).getByRole('button', { name: 'パスワードを変更' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('12〜128文字')

    await user.clear(newPassword)
    await user.type(newPassword, 'new-password-456')
    await user.type(confirmation, 'new-password-789')
    await user.click(within(form).getByRole('button', { name: 'パスワードを変更' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('一致しません')
    expect(changePassword).not.toHaveBeenCalled()

    await user.clear(confirmation)
    await user.type(confirmation, 'new-password-456')
    await user.click(within(form).getByRole('button', { name: 'パスワードを変更' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('現在のパスワードが正しくありません。')
  })
})

describe('Claude connector on the account screen', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(getConnectorStatus).mockReset().mockResolvedValue({ issued: false, createdAt: null, lastUsedAt: null })
    vi.mocked(issueConnectorUrl).mockReset().mockResolvedValue({ url: 'https://api.example.com/mcp/secret-key', createdAt: '2026-12-23T12:00:00Z' })
    vi.mocked(revokeConnectorUrl).mockReset().mockResolvedValue(undefined)
  })

  test('issues a secret URL and shows it once with how to register it', async () => {
    const user = userEvent.setup()
    renderAccount()
    await openTab('連携')
    const section = (await screen.findByRole('heading', { name: 'Claudeから記録する' })).closest('section') as HTMLElement

    await user.click(await within(section).findByRole('button', { name: 'URLを発行' }))

    expect(issueConnectorUrl).toHaveBeenCalled()
    expect(within(section).getByLabelText(/あなた専用のURL/)).toHaveValue('https://api.example.com/mcp/secret-key')
    expect(within(section).getByText(/カスタムコネクタを追加/)).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'URLを再発行' })).toBeInTheDocument()
  })

  test('shows when the issued URL was last used and can invalidate it after confirmation', async () => {
    vi.mocked(getConnectorStatus).mockResolvedValue({ issued: true, createdAt: '2026-12-20T00:00:00Z', lastUsedAt: '2026-12-22T10:00:00Z' })
    const user = userEvent.setup()
    renderAccount()
    await openTab('連携')
    const section = (await screen.findByRole('heading', { name: 'Claudeから記録する' })).closest('section') as HTMLElement

    expect(await within(section).findByText(/最後に使われた日時/)).toBeInTheDocument()
    expect(within(section).queryByLabelText(/あなた専用のURL/)).not.toBeInTheDocument()
    await user.click(within(section).getByRole('button', { name: 'URLを無効にする' }))
    await user.click(within(screen.getByRole('dialog', { name: '確認' })).getByRole('button', { name: '無効にする' }))

    expect(revokeConnectorUrl).toHaveBeenCalled()
    expect(await within(section).findByRole('status')).toHaveTextContent('URLを無効にしました')
    expect(within(section).getByRole('button', { name: 'URLを発行' })).toBeInTheDocument()
  })

  test('asks before replacing an issued URL', async () => {
    vi.mocked(getConnectorStatus).mockResolvedValue({ issued: true, createdAt: '2026-12-20T00:00:00Z', lastUsedAt: null })
    const user = userEvent.setup()
    renderAccount()
    await openTab('連携')
    const section = (await screen.findByRole('heading', { name: 'Claudeから記録する' })).closest('section') as HTMLElement

    await user.click(await within(section).findByRole('button', { name: 'URLを再発行' }))

    await user.click(within(screen.getByRole('dialog', { name: '確認' })).getByRole('button', { name: 'キャンセル' }))
    expect(issueConnectorUrl).not.toHaveBeenCalled()
  })
})
