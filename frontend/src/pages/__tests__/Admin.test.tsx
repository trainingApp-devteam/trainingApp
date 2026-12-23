import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Admin from '../Admin'
import { approveUser, issueInvitation, listPendingUsers, rejectUser, revokeInvitation } from '../../api/admin'
import { useAuth } from '../../auth/AuthContext'

vi.mock('../../api/admin', () => ({
  issueInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
  listPendingUsers: vi.fn(),
  approveUser: vi.fn(),
  rejectUser: vi.fn(),
}))
vi.mock('../../auth/AuthContext', () => ({ useAuth: vi.fn() }))

const admin = { id: 1, username: 'admin', displayName: '管理者', role: 'ADMIN' as const }
const member = { id: 2, username: 'taro', displayName: '太郎', role: 'USER' as const }
const pendingHanako = { id: 7, username: 'hanako', displayName: '花子', createdAt: '2026-12-22T01:00:00Z' }

function signInAs(account: typeof admin | typeof member) {
  vi.mocked(useAuth).mockReturnValue({ status: 'authenticated', account, clear: vi.fn() })
}

function renderAdmin() {
  return render(<MemoryRouter><Admin /></MemoryRouter>)
}

describe('Admin page for a general user', () => {
  beforeEach(() => {
    signInAs(member)
    vi.mocked(listPendingUsers).mockReset()
  })

  test('shows a notice and a link home instead of the admin operations', () => {
    renderAdmin()

    expect(screen.getByText('この画面は管理者（Admin）だけが利用できます。')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ホームへ戻る' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button', { name: '招待を発行' })).not.toBeInTheDocument()
    expect(listPendingUsers).not.toHaveBeenCalled()
  })
})

describe('Admin page for an administrator', () => {
  beforeEach(() => {
    signInAs(admin)
    vi.mocked(issueInvitation).mockReset()
    vi.mocked(revokeInvitation).mockReset()
    vi.mocked(approveUser).mockReset()
    vi.mocked(rejectUser).mockReset()
    vi.mocked(listPendingUsers).mockReset().mockResolvedValue([pendingHanako])
  })

  test('issues an invitation for 7 days by default and shows the token once with a copy button', async () => {
    const user = userEvent.setup()
    vi.mocked(issueInvitation).mockResolvedValue({ id: 5, token: 'TOKEN-abc_123', expiresAt: '2026-12-30T00:00:00Z' })
    renderAdmin()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    expect(screen.getByLabelText('有効日数（1〜30日）')).toHaveValue(7)
    await user.click(screen.getByRole('button', { name: '招待を発行' }))

    expect(issueInvitation).toHaveBeenCalledWith(7)
    expect(await screen.findByText('TOKEN-abc_123')).toBeInTheDocument()
    expect(screen.getByText('このトークンは一度しか表示されません。')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'コピー' }))
    expect(writeText).toHaveBeenCalledWith('TOKEN-abc_123')
    expect(await screen.findByText('招待コードをコピーしました。')).toBeInTheDocument()
  })

  test('sends the number of days the administrator entered', async () => {
    const user = userEvent.setup()
    vi.mocked(issueInvitation).mockResolvedValue({ id: 6, token: 'T2', expiresAt: '2026-12-30T00:00:00Z' })
    renderAdmin()

    const days = screen.getByLabelText('有効日数（1〜30日）')
    await user.clear(days)
    await user.type(days, '30')
    await user.click(screen.getByRole('button', { name: '招待を発行' }))

    expect(issueInvitation).toHaveBeenCalledWith(30)
  })

  test('rejects a number of days outside 1 to 30 without calling the API', async () => {
    const user = userEvent.setup()
    renderAdmin()

    const days = screen.getByLabelText('有効日数（1〜30日）')
    await user.clear(days)
    await user.type(days, '31')
    await user.click(screen.getByRole('button', { name: '招待を発行' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('有効日数は1〜30日の整数で入力してください')
    expect(issueInvitation).not.toHaveBeenCalled()
  })

  test('revokes an issued invitation and no longer offers its token', async () => {
    const user = userEvent.setup()
    vi.mocked(issueInvitation).mockResolvedValue({ id: 5, token: 'T1', expiresAt: '2026-12-30T00:00:00Z' })
    vi.mocked(revokeInvitation).mockResolvedValue(undefined)
    renderAdmin()

    await user.click(screen.getByRole('button', { name: '招待を発行' }))
    await user.click(await screen.findByRole('button', { name: 'この招待を失効' }))

    expect(revokeInvitation).toHaveBeenCalledWith(5)
    expect(await screen.findByText('失効済み')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'コピー' })).not.toBeInTheDocument()
  })

  test('approves a pending account only after confirming, then refreshes the list', async () => {
    const user = userEvent.setup()
    vi.mocked(approveUser).mockResolvedValue({})
    vi.mocked(listPendingUsers).mockReset().mockResolvedValueOnce([pendingHanako]).mockResolvedValueOnce([])
    renderAdmin()

    expect(await screen.findByText(/ユーザー名: hanako/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '承認' }))
    expect(screen.getByText('「花子」を承認します。承認すると本人がログインできるようになります。')).toBeInTheDocument()
    expect(approveUser).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '承認する' }))

    expect(approveUser).toHaveBeenCalledWith(7)
    expect(await screen.findByText('承認待ちの申請はありません。')).toBeInTheDocument()
    expect(listPendingUsers).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent('花子さんを承認しました。')
  })

  test('cancels a rejection without calling the API, and rejects after confirming', async () => {
    const user = userEvent.setup()
    vi.mocked(rejectUser).mockResolvedValue({})
    vi.mocked(listPendingUsers).mockReset().mockResolvedValueOnce([pendingHanako]).mockResolvedValueOnce([])
    renderAdmin()

    await user.click(await screen.findByRole('button', { name: '却下' }))
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(rejectUser).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '却下' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '却下' }))
    await user.click(screen.getByRole('button', { name: '却下する' }))

    expect(rejectUser).toHaveBeenCalledWith(7)
    expect(await screen.findByText('承認待ちの申請はありません。')).toBeInTheDocument()
  })

  test('shows the empty state when no account is awaiting approval', async () => {
    vi.mocked(listPendingUsers).mockReset().mockResolvedValue([])
    renderAdmin()

    expect(await screen.findByText('承認待ちの申請はありません。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '承認' })).not.toBeInTheDocument()
  })

  test('shows an error when the pending list cannot be loaded', async () => {
    vi.mocked(listPendingUsers).mockReset().mockRejectedValue(new Error('ネットワークエラー'))
    renderAdmin()

    expect(await screen.findByRole('alert')).toHaveTextContent('ネットワークエラー')
    expect(screen.queryByText('承認待ちの申請はありません。')).not.toBeInTheDocument()
  })
})
