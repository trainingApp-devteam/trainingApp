import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import GoogleHealthCard from '../GoogleHealthCard'
import { disconnectGoogleHealth, getGoogleHealthStatus, startGoogleHealthConnect } from '../../api/health'

vi.mock('../../api/health', () => ({
  getGoogleHealthStatus: vi.fn(),
  startGoogleHealthConnect: vi.fn(),
  disconnectGoogleHealth: vi.fn(),
}))

function renderCard(path = '/account', navigateTo: (url: string) => void = vi.fn()) {
  return render(<MemoryRouter initialEntries={[path]}><GoogleHealthCard navigateTo={navigateTo} /></MemoryRouter>)
}

const status = (extra: Record<string, unknown> = {}) => ({ configured: true, connected: false, connectedAt: null, lastSyncedAt: null, ...extra })

describe('GoogleHealthCard', () => {
  beforeEach(() => {
    vi.mocked(getGoogleHealthStatus).mockReset().mockResolvedValue(status())
    vi.mocked(startGoogleHealthConnect).mockReset().mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?state=abc')
    vi.mocked(disconnectGoogleHealth).mockReset().mockResolvedValue(undefined)
  })

  test('explains what is read and starts the connection by moving to the consent screen', async () => {
    const user = userEvent.setup()
    const navigateTo = vi.fn()
    renderCard('/account', navigateTo)

    expect(await screen.findByText(/取り込むのはこの3つだけです/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Google Healthと連携する' }))

    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=abc'))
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
