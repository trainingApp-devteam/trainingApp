import { getCurrentAccount } from '../../api/auth'
import { ApiError } from '../../api/errors'
import { createRecord } from '../../api/records'
import { flushOutbox, getOutboxState, saveThroughOutbox } from '../outbox'
import { rememberAccount } from '../session'

vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))
vi.mock('../../api/records', () => ({ createRecord: vi.fn(), withCalorieEstimates: vi.fn(async (sets) => sets) }))

const account = { id: 1, username: 'a', displayName: 'A', role: 'USER' as const }
const record = { date: '2026-12-24', exerciseId: '1', sets: [{ exerciseId: '1', type: 'reps' as const, reps: 5 }] }

describe('outbox', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(account)
    vi.mocked(createRecord).mockReset().mockResolvedValue({ id: '1', ...record })
  })

  test('sends at once when online', async () => {
    await expect(saveThroughOutbox(1, record, null)).resolves.toBe('sent')
    expect(getOutboxState().items).toHaveLength(0)
  })

  test('keeps the record while offline and sends it once with the same id', async () => {
    vi.mocked(createRecord).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(saveThroughOutbox(1, record, null)).resolves.toBe('queued')
    expect(getOutboxState().items).toHaveLength(1)

    await Promise.all([flushOutbox(), flushOutbox()])
    const calls = vi.mocked(createRecord).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[1][1]).toBe(calls[0][1])
    expect(getOutboxState().items).toHaveLength(0)
  })

  test('keeps the record and asks to log in when the session expired', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new ApiError('認証が必要です', 401))
    await expect(saveThroughOutbox(1, record, null)).resolves.toBe('queued')
    expect(getOutboxState().needsLogin).toBe(true)
    expect(createRecord).not.toHaveBeenCalled()
  })

  test('reports a rejected record instead of retrying it', async () => {
    vi.mocked(createRecord).mockRejectedValue(new ApiError('入力が不正です', 400))
    await expect(saveThroughOutbox(1, record, null)).rejects.toThrow('入力が不正です')
    expect(getOutboxState().items).toHaveLength(0)
  })

  test('never sends a record as another user, and drops it when that user logs in', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...account, id: 2 })
    await expect(saveThroughOutbox(1, record, null)).resolves.toBe('queued')
    expect(createRecord).not.toHaveBeenCalled()
    await rememberAccount({ ...account, id: 2 })
    expect(getOutboxState().items).toHaveLength(0)
  })
})
