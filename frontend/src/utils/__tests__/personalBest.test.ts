import { getExerciseProgress } from '../../api/statistics'
import { bestsOfSets, estimatedOneRm, findPersonalBests } from '../personalBest'
import type { SetItem } from '../../api/records'

vi.mock('../../api/statistics', () => ({ getExerciseProgress: vi.fn() }))

const set = (weight: number | undefined, reps: number): SetItem => ({ exerciseId: '6', exerciseName: 'ベンチプレス', type: 'reps', reps, weight })
const point = (maxWeightKg: number | null, estimatedOneRmKg: number | null, volumeKg: number | null) => ({
  sessionId: 1, trainingDate: '2026-12-01', maxWeightKg, estimatedOneRmKg, volumeKg, totalReps: 8, totalDurationSeconds: 0, setCount: 1, estimatedCaloriesKcal: null,
})

describe('personal bests', () => {
  beforeEach(() => { vi.mocked(getExerciseProgress).mockReset() })

  test('uses the Epley formula, keeping the weight itself for one rep', () => {
    expect(estimatedOneRm(100, 1)).toBe(100)
    expect(estimatedOneRm(45, 8)).toBeCloseTo(57)
    expect(bestsOfSets([set(40, 10), set(45, 8), set(undefined, 20)])).toEqual({ maxWeightKg: 45, estimatedOneRmKg: 57, volumeKg: 760 })
  })

  test('leaves warm-up sets out', () => {
    expect(bestsOfSets([{ ...set(100, 10), kind: 'WARMUP' }, set(40, 10), { ...set(20, 12), kind: 'DROP' }]).maxWeightKg).toBe(40)
  })

  test('reports only the values that beat every earlier record', async () => {
    vi.mocked(getExerciseProgress).mockResolvedValue({ exerciseId: 6, exerciseName: 'ベンチプレス', points: [point(45, 57, 1000), point(40, 50, 2000)] })
    expect(await findPersonalBests([set(50, 5)])).toEqual([
      { exerciseName: 'ベンチプレス', label: '最大重量', value: 50 },
      { exerciseName: 'ベンチプレス', label: '推定1RM', value: 58.33 },
    ])
  })

  test('says nothing for the first record, for time sets, or when the history cannot be read', async () => {
    vi.mocked(getExerciseProgress).mockResolvedValue({ exerciseId: 6, exerciseName: 'ベンチプレス', points: [] })
    expect(await findPersonalBests([set(50, 5)])).toEqual([])
    expect(await findPersonalBests([{ exerciseId: '1', type: 'time', timeSeconds: 600 }])).toEqual([])
    vi.mocked(getExerciseProgress).mockRejectedValue(new Error('network'))
    expect(await findPersonalBests([set(50, 5)])).toEqual([])
  })
})
