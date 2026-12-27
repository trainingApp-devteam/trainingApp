import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import GoogleHealthCard, { describeSync } from '../GoogleHealthCard'
import { disconnectGoogleHealth, getGoogleHealthStatus, startGoogleHealthConnect, syncGoogleHealth } from '../../api/health'
import { getCurrentAccount } from '../../api/auth'
import { notifyAuthChanged } from '../../api/authEvents'

vi.mock('../../api/health', () => ({
  getGoogleHealthStatus: vi.fn(),
  startGoogleHealthConnect: vi.fn(),
  disconnectGoogleHealth: vi.fn(),
  syncGoogleHealth: vi.fn(),
}))
vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))
vi.mock('../../api/authEvents', () => ({ notifyAuthChanged: vi.fn() }))

function renderCard(path = '/account', navigateTo: (url: string) => void = vi.fn()) {
  return render(<MemoryRouter initialEntries={[path]}><GoogleHealthCard navigateTo={navigateTo} /></MemoryRouter>)
}

const status = (extra: Record<string, unknown> = {}) => ({ configured: true, connected: false, connectedAt: null, lastSyncedAt: null, ...extra })

const syncResult = (extra: Record<string, unknown> = {}) => ({
  weightsImported: 3, heightCm: null, heightApplied: false, stepDays: 14, syncedAt: '2026-12-27T01:00:00Z', ...extra,
})

describe('GoogleHealthCard', () => {
  beforeEach(() => {
    vi.mocked(getGoogleHealthStatus).mockReset().mockResolvedValue(status())
    vi.mocked(startGoogleHealthConnect).mockReset().mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?state=abc')
    vi.mocked(disconnectGoogleHealth).mockReset().mockResolvedValue(undefined)
    vi.mocked(syncGoogleHealth).mockReset().mockResolvedValue(syncResult())
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue({ id: 1, username: 'taro', displayName: '', role: 'USER', heightCm: 171.5 } as never)
    vi.mocked(notifyAuthChanged).mockReset()
  })

  test('explains what is read and starts the connection by moving to the consent screen', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    renderCard('/account', navigateTo)

    expect(await screen.findByText(/取り込むのはこの3つだけです/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Google Healthと連携する' }))

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=abc'))
  })

  test('links to the privacy policy page', async () => {
    renderCard()

    const link = await screen.findByRole('link', { name: 'プライバシーポリシー' })
    expect(link).toHaveAttribute('href', '/privacy.html')
    expect(link).toHaveAttribute('target', '_blank')
  })

  test('shows the server error and stays on the page when the connection cannot be started', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    vi.mocked(startGoogleHealthConnect).mockRejectedValue(new Error('Google Healthとの連携は、まだ設定されていません。'))
    renderCard('/account', navigateTo)

    await user.click(await screen.findByRole('button', { name: 'Google Healthと連携する' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('まだ設定されていません')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  test('says it is not configured on the server and offers no button', async () => {
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ configured: false }))
    renderCard()

    expect(await screen.findByText(/まだサーバーに設定されていません/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Google Healthと連携する' })).not.toBeInTheDocument()
  })

  test('shows the connected state with the last sync and disconnects after confirmation', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z', lastSyncedAt: null }))
    renderCard()

    expect(await screen.findByText(/連携中です/)).toBeInTheDocument()
    expect(screen.getByText(/最後の取り込み: まだありません/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '連携を解除' }))

    expect(disconnectGoogleHealth).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: 'Google Healthと連携する' })).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  test('does not disconnect when the confirmation is cancelled', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
    renderCard()

    await user.click(await screen.findByRole('button', { name: '連携を解除' }))

    expect(disconnectGoogleHealth).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  test('imports on demand, reports what was imported and reloads the last sync time', async () => {
    const user = userEvent.setup()
    vi.mocked(getGoogleHealthStatus)
      .mockResolvedValueOnce(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
      .mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z', lastSyncedAt: '2026-12-27T02:00:00Z' }))
    renderCard()

    await user.click(await screen.findByRole('button', { name: '今すぐ取り込む' }))

    expect(await screen.findByText('取り込みました（体重 3件、歩数 14日分）。')).toBeInTheDocument()
    expect(syncGoogleHealth).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByText(/最後の取り込み: まだありません/)).not.toBeInTheDocument())
  })

  test('imports once automatically right after connecting', async () => {
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
    renderCard('/account?health=connected')

    expect(await screen.findByText('取り込みました（体重 3件、歩数 14日分）。')).toBeInTheDocument()
    expect(syncGoogleHealth).toHaveBeenCalledTimes(1)
  })

  test('does not import automatically on a normal visit', async () => {
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
    renderCard()

    await screen.findByRole('button', { name: '今すぐ取り込む' })
    expect(syncGoogleHealth).not.toHaveBeenCalled()
  })

  test('refreshes the account when the height was set from Google Health', async () => {
    const user = userEvent.setup()
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
    vi.mocked(syncGoogleHealth).mockResolvedValue(syncResult({ heightApplied: true, heightCm: 171.5 }))
    renderCard()

    await user.click(await screen.findByRole('button', { name: '今すぐ取り込む' }))

    expect(await screen.findByText(/身長 171.5cm を登録/)).toBeInTheDocument()
    await waitFor(() => expect(notifyAuthChanged).toHaveBeenCalledTimes(1))
  })

  test('guides to the Google Health sign-up page when the account is not registered', async () => {
    const user = userEvent.setup()
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
    vi.mocked(syncGoogleHealth).mockRejectedValue(new Error('このGoogleアカウントは、Google Healthに登録されていません。https://fitbit.google.com/auth/signup で登録してから、もう一度お試しください。'))
    renderCard()

    await user.click(await screen.findByRole('button', { name: '今すぐ取り込む' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('登録されていません')
    expect(screen.getByRole('link', { name: 'https://fitbit.google.com/auth/signup' })).toHaveAttribute('href', 'https://fitbit.google.com/auth/signup')
  })

  test('asks to connect again when the server says the connection expired', async () => {
    const user = userEvent.setup()
    vi.mocked(getGoogleHealthStatus)
      .mockResolvedValueOnce(status({ connected: true, connectedAt: '2026-12-27T01:00:00Z' }))
      .mockResolvedValue(status({ connected: false }))
    vi.mocked(syncGoogleHealth).mockRejectedValue(new Error('Google Healthとの連携が切れました。アカウント画面で、もう一度連携してください。'))
    renderCard()

    await user.click(await screen.findByRole('button', { name: '今すぐ取り込む' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('連携が切れました')
    expect(await screen.findByRole('button', { name: 'Google Healthと連携する' })).toBeInTheDocument()
  })

  test('describes the result of an import', () => {
    expect(describeSync(syncResult())).toBe('取り込みました（体重 3件、歩数 14日分）。')
    expect(describeSync(syncResult({ weightsImported: 0, stepDays: 0 }))).toBe('取り込みました（体重 0件、歩数 0日分）。')
    expect(describeSync(syncResult({ heightApplied: true, heightCm: 171.5 }))).toContain('身長 171.5cm を登録')
  })

  test('shows the result that the server puts in the query when it returns to the account page', async () => {
    renderCard('/account?health=connected')
    expect(await screen.findByRole('status')).toHaveTextContent('Google Healthと連携しました')
  })

  test.each([
    ['denied', '連携を中止しました'],
    ['partial', '両方の読み取りを許可する必要があります'],
    ['invalid', '確認の情報が一致しません'],
    ['error', '連携を完了できませんでした'],
  ])('shows a clear message for %s', async (value, text) => {
    renderCard(`/account?health=${value}`)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  test('ignores an unknown value in the query', async () => {
    renderCard('/account?health=something')
    await screen.findByRole('button', { name: 'Google Healthと連携する' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
