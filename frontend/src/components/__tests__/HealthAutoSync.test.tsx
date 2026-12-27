import React from 'react'
import { act, render, waitFor } from '@testing-library/react'
import HealthAutoSync, { AUTO_SYNC_INTERVAL_MS } from '../HealthAutoSync'
import { getGoogleHealthStatus, syncGoogleHealth } from '../../api/health'
import { getCurrentAccount } from '../../api/auth'
import { notifyAuthChanged } from '../../api/authEvents'
import { useAuth } from '../../auth/AuthContext'
import { notifyHealthSynced } from '../../utils/healthSync'

vi.mock('../../api/health', () => ({ getGoogleHealthStatus: vi.fn(), syncGoogleHealth: vi.fn() }))
vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))
vi.mock('../../api/authEvents', () => ({ notifyAuthChanged: vi.fn() }))
vi.mock('../../auth/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../../utils/healthSync', () => ({ notifyHealthSynced: vi.fn() }))

const NOW = new Date('2026-12-27T12:00:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const status = (extra: Record<string, unknown> = {}) => ({ configured: true, connected: true, connectedAt: ago(0), lastSyncedAt: null, ...extra })
const result = (extra: Record<string, unknown> = {}) => ({ weightsImported: 1, heightCm: null, heightApplied: false, stepDays: 1, syncedAt: ago(0), ...extra })

const auth = (authStatus: string, account: unknown = { id: 1 }) =>
  vi.mocked(useAuth).mockReturnValue({ status: authStatus, account, clear: vi.fn() } as never)

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

async function comeBack() {
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
}

describe('HealthAutoSync', () => {
  let now = NOW.getTime()

  beforeEach(() => {
    now = NOW.getTime()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    auth('authenticated')
    vi.mocked(getGoogleHealthStatus).mockReset().mockResolvedValue(status())
    vi.mocked(syncGoogleHealth).mockReset().mockResolvedValue(result())
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue({ id: 1, heightCm: 170 } as never)
    vi.mocked(notifyAuthChanged).mockReset()
    vi.mocked(notifyHealthSynced).mockReset()
  })
  afterEach(() => { vi.restoreAllMocks() })

  test('syncs in the background when nothing has been imported yet and tells the open screens', async () => {
    const { container } = render(<HealthAutoSync />)

    await waitFor(() => expect(notifyHealthSynced).toHaveBeenCalledTimes(1))
    expect(syncGoogleHealth).toHaveBeenCalledWith({ background: true })
    expect(container).toBeEmptyDOMElement()
  })

  test('waits until the interval has passed since the last import', async () => {
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status({ lastSyncedAt: ago(AUTO_SYNC_INTERVAL_MS - 60000) }))
    render(<HealthAutoSync />)
    await flush()
    await comeBack()
    expect(syncGoogleHealth).not.toHaveBeenCalled()
    expect(getGoogleHealthStatus).toHaveBeenCalledTimes(1)

    now += 60000
    await comeBack()
    expect(syncGoogleHealth).toHaveBeenCalledTimes(1)
  })

  test.each([{ connected: false }, { configured: false, connected: false }])('does nothing when it cannot import: %o', async (extra) => {
    vi.mocked(getGoogleHealthStatus).mockResolvedValue(status(extra))
    render(<HealthAutoSync />)
    await flush()

    expect(syncGoogleHealth).not.toHaveBeenCalled()
  })

  test('does not ask the server while logged out', async () => {
    auth('anonymous', null)
    render(<HealthAutoSync />)
    await flush()

    expect(getGoogleHealthStatus).not.toHaveBeenCalled()
  })

  test('stays silent when the import fails and does not retry each time the app comes back', async () => {
    vi.mocked(syncGoogleHealth).mockRejectedValue(new Error('失敗'))
    const { container } = render(<HealthAutoSync />)
    await flush()
    await comeBack()

    expect(syncGoogleHealth).toHaveBeenCalledTimes(1)
    expect(notifyHealthSynced).not.toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
  })

  test('refreshes the account when the height was filled in', async () => {
    vi.mocked(syncGoogleHealth).mockResolvedValue(result({ heightApplied: true, heightCm: 170 }))
    render(<HealthAutoSync />)

    await waitFor(() => expect(notifyAuthChanged).toHaveBeenCalledWith({ id: 1, heightCm: 170 }))
  })
})
