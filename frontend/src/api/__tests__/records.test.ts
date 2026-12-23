import { createRecord, getPreviousSets, getRecord, listRecordPage, updateRecord, withCalorieEstimates } from '../records'
import { apiRequest } from '../client'

vi.mock('../client', () => ({ apiRequest: vi.fn() }))

const backendSession = {
  id: 9,
  trainingDate: '2026-10-13',
  note: 'メモ',
  exercises: [
    { exerciseId: 5, exerciseName: 'チェストプレス', category: '胸', sets: [{ reps: 10, durationSeconds: null, weightKg: 40, rpe: 7, calorieEstimateId: 3, estimatedCaloriesKcal: 3.15, estimateRpe: 8 }] },
    { exerciseId: 1, exerciseName: 'トレッドミル', category: '有酸素', sets: [{ reps: null, durationSeconds: 600, weightKg: null }] },
  ],
}

describe('records API mapping', () => {
  beforeEach(() => { vi.mocked(apiRequest).mockReset() })

  test('flattens a backend session into screen sets', async () => {
    vi.mocked(apiRequest).mockResolvedValue(backendSession)

    const record = await getRecord('9')

    expect(apiRequest).toHaveBeenCalledWith('/training-sessions/9')
    expect(record).toMatchObject({ id: '9', date: '2026-10-13', note: 'メモ', exerciseId: '5' })
    expect(record.sets).toEqual([
      { exerciseId: '5', exerciseName: 'チェストプレス', exerciseGroup: '胸', type: 'reps', reps: 10, timeSeconds: undefined, weight: 40, rpe: 7, estimateRpe: 8, calorieEstimateId: 3, estimatedCaloriesKcal: 3.15 },
      { exerciseId: '1', exerciseName: 'トレッドミル', exerciseGroup: '有酸素', type: 'time', reps: undefined, timeSeconds: 600, weight: undefined, calorieEstimateId: undefined, estimatedCaloriesKcal: undefined },
    ])
  })

  test('groups sets by exercise when creating and keeps calorie estimate ids', async () => {
    vi.mocked(apiRequest).mockResolvedValue(backendSession)

    await createRecord({
      date: '2026-10-13',
      exerciseId: '5',
      sets: [
        { exerciseId: '5', type: 'reps', reps: 10, weight: 40, rpe: 9, calorieEstimateId: 3 },
        { exerciseId: '1', type: 'time', timeSeconds: 600 },
        { exerciseId: '5', type: 'reps', reps: 8 },
      ],
    })

    const [path, init] = vi.mocked(apiRequest).mock.calls[0] as [string, RequestInit]
    expect(path).toBe('/training-sessions')
    expect(init.method).toBe('POST')
    const body = JSON.parse(init.body as string)
    expect(body.exercises).toHaveLength(2)
    expect(body.exercises[0]).toMatchObject({ exerciseId: 5, displayOrder: 1 })
    expect(body.exercises[0].sets).toEqual([
      { reps: 10, weightKg: 40, rpe: 9, calorieEstimateId: 3 },
      { reps: 8 },
    ])
    expect(body.exercises[1]).toMatchObject({ exerciseId: 1, displayOrder: 2, sets: [{ durationSeconds: 600 }] })
  })

  test('updates with PUT and rejects sets without an exercise', async () => {
    vi.mocked(apiRequest).mockResolvedValue(backendSession)

    await updateRecord('9', { date: '2026-10-14', note: '更新', exerciseId: '5', sets: [{ type: 'reps', reps: 5 }] })
    const [path, init] = vi.mocked(apiRequest).mock.calls[0] as [string, RequestInit]
    expect(path).toBe('/training-sessions/9')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toMatchObject({ trainingDate: '2026-10-14', note: '更新' })

    await expect(createRecord({ date: '2026-10-14', exerciseId: '', sets: [{ type: 'reps', reps: 5 }] })).rejects.toThrow('種目を選択してください')
  })
})
describe('withCalorieEstimates', () => {
  beforeEach(() => { vi.mocked(apiRequest).mockReset() })

  test('estimates only target sets that have no estimate yet, using the RPE and the latest body weight', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ estimateId: 11, estimatedCaloriesKcal: 2.45, note: '推定値' })

    const sets = await withCalorieEstimates([
      { exerciseId: '5', type: 'reps', reps: 10, weight: 40, rpe: 8, calorieEnabled: true },
      { exerciseId: '5', type: 'reps', reps: 10, calorieEnabled: true, calorieEstimateId: 3, estimatedCaloriesKcal: 3.15 },
      { exerciseId: '99', type: 'reps', reps: 10, calorieEnabled: false },
    ], 70)

    expect(apiRequest).toHaveBeenCalledTimes(1)
    expect(JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string)).toEqual({
      exerciseId: 5, basis: 'REP', rpe: 8, bodyWeightKg: 70, externalLoadKg: 40, reps: 10,
    })
    expect(sets[0]).toMatchObject({ calorieEstimateId: 11, estimatedCaloriesKcal: 2.45 })
    expect(sets[1]).toMatchObject({ calorieEstimateId: 3, estimatedCaloriesKcal: 3.15 })
    expect(sets[2].calorieEstimateId).toBeUndefined()
  })

  test('re-estimates with the RPE of the original estimate when it is known', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ estimateId: 12, estimatedCaloriesKcal: 1.5, note: '推定値' })

    await withCalorieEstimates([{ exerciseId: '5', type: 'reps', reps: 12, rpe: 9, estimateRpe: 6, calorieEnabled: true }], 70)

    expect(JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string)).toMatchObject({ rpe: 6 })
  })

  test('keeps a set uncalculated instead of failing the save when the estimate is rejected', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error('この種目・入力方式・RPEでは消費カロリーを推定できません。'))

    const sets = await withCalorieEstimates([{ exerciseId: '1', type: 'reps', reps: 10, calorieEnabled: true }], 70)

    expect(sets[0].calorieEstimateId).toBeUndefined()
  })

  test('does not estimate without a body weight', async () => {
    const sets = await withCalorieEstimates([{ exerciseId: '5', type: 'time', timeSeconds: 60, calorieEnabled: true }], null)

    expect(apiRequest).not.toHaveBeenCalled()
    expect(sets[0].calorieEstimateId).toBeUndefined()
  })
})

describe('getPreviousSets', () => {
  beforeEach(() => { vi.mocked(apiRequest).mockReset() })

  test('reads the newest session with the exercise and keeps only that exercise\'s sets', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ content: [backendSession] })

    const previous = await getPreviousSets('5')

    expect(apiRequest).toHaveBeenCalledWith('/training-sessions?exerciseId=5&page=0&size=1')
    expect(previous).toEqual({
      date: '2026-10-13',
      sets: [expect.objectContaining({ exerciseId: '5', type: 'reps', reps: 10, weight: 40 })],
    })
  })

  test('returns null when the exercise has never been recorded', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ content: [] })

    expect(await getPreviousSets('5')).toBeNull()
  })
})

describe('listRecordPage', () => {
  beforeEach(() => { vi.mocked(apiRequest).mockReset() })

  test('sends only the filters that are set, followed by the page and size', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ content: [backendSession], page: 1, totalPages: 3, totalElements: 41 })

    const result = await listRecordPage({ from: '2026-10-01', to: '2026-10-31', exerciseId: '5' }, 1, 20)

    expect(apiRequest).toHaveBeenCalledWith('/training-sessions?from=2026-10-01&to=2026-10-31&exerciseId=5&page=1&size=20')
    expect(result).toMatchObject({ page: 1, totalPages: 3, totalElements: 41 })
    expect(result.items[0]).toMatchObject({ id: '9', date: '2026-10-13' })
  })

  test('omits empty filters and defaults to the first page', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ content: [] })

    await listRecordPage({ from: '', to: '', exerciseId: '' })

    expect(apiRequest).toHaveBeenCalledWith('/training-sessions?page=0&size=20')
  })
})
