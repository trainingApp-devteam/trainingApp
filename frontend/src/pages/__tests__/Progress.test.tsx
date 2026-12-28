import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Progress from '../Progress'
import { getCategoryStats, getExerciseProgress, getPeriodSummary, getStepStatistics, listRecordedExercises } from '../../api/statistics'
import { listMeasurementHistory } from '../../api/bodyMeasurements'

vi.mock('../../api/statistics', () => ({
  listRecordedExercises: vi.fn(),
  getExerciseProgress: vi.fn(),
  getCategoryStats: vi.fn(),
  getPeriodSummary: vi.fn(),
  getStepStatistics: vi.fn(),
}))
vi.mock('../../api/bodyMeasurements', () => ({ listMeasurementHistory: vi.fn() }))

const point = (date: string, extra: Record<string, unknown>) => ({
  sessionId: 1, trainingDate: date, maxWeightKg: null, volumeKg: null, totalReps: 0, totalDurationSeconds: 0, setCount: 1, estimatedCaloriesKcal: null, ...extra,
})

function renderPage() {
  return render(<MemoryRouter><Progress /></MemoryRouter>)
}

const openTab = (name: string) => userEvent.click(screen.getByRole('tab', { name }))

describe('Progress page', () => {
  beforeEach(() => {
    vi.mocked(listRecordedExercises).mockReset().mockResolvedValue([
      { exerciseId: 6, exerciseName: 'ベンチプレス', category: '胸', sessionCount: 2, lastTrainingDate: '2026-10-08' },
      { exerciseId: 1, exerciseName: 'トレッドミル', category: '有酸素', sessionCount: 1, lastTrainingDate: '2026-10-01' },
    ])
    vi.mocked(getExerciseProgress).mockReset().mockImplementation(async (id) => id === 6
      ? { exerciseId: 6, exerciseName: 'ベンチプレス', points: [
          point('2026-10-01', { maxWeightKg: 45, estimatedOneRmKg: 57, volumeKg: 760, totalReps: 18 }),
          point('2026-10-08', { maxWeightKg: 50, volumeKg: 800, totalReps: 16, estimatedCaloriesKcal: 3.2 }),
        ] }
      : { exerciseId: 1, exerciseName: 'トレッドミル', points: [point('2026-10-01', { totalDurationSeconds: 1200 })] })
    vi.mocked(getCategoryStats).mockReset().mockResolvedValue([])
    vi.mocked(getStepStatistics).mockReset().mockResolvedValue({ from: '2026-09-01', to: '2026-10-01', days: [], totalSteps: 0, totalCaloriesKcal: null, rate: { metValue: 3.5, stepsPerMinute: 100 } })
    vi.mocked(getPeriodSummary).mockReset().mockImplementation(async (from, to) => ({
      from, to, sessionCount: 0, trainingDays: 0, setCount: 0, volumeKg: 0, estimatedCaloriesKcal: null, hasUnestimatedSets: false,
    }))
    vi.mocked(listMeasurementHistory).mockReset().mockResolvedValue([])
  })

  test('shows max weight and volume for the most recently recorded exercise over 3 months', async () => {
    renderPage()
    await openTab('種目別')

    expect(await screen.findByRole('img', { name: /最大重量の推移（2件）/ })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '推定1RM(kg)' })).toBeInTheDocument()
    // グラフはタブで1つずつ見る
    expect(screen.queryByRole('img', { name: /トレーニング量/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: '時間' })).not.toBeInTheDocument()
    await openTab('量')
    expect(screen.getByRole('img', { name: /トレーニング量の推移（2件）/ })).toBeInTheDocument()
    await openTab('kcal')
    expect(screen.getByRole('img', { name: /推定消費カロリーの推移（1件）/ })).toBeInTheDocument()
    const [id, from] = vi.mocked(getExerciseProgress).mock.calls[0]
    expect(id).toBe(6)
    expect(from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  test('switches exercise and period', async () => {
    const user = userEvent.setup()
    renderPage()
    await openTab('種目別')
    await screen.findByRole('img', { name: /最大重量/ })

    await user.selectOptions(screen.getByLabelText('種目'), 'トレッドミル（1回）')
    expect(await screen.findByRole('img', { name: /合計時間の推移（1件）/ })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /最大重量/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: '全期間' }))
    expect(vi.mocked(getExerciseProgress).mock.calls.slice(-1)[0]).toEqual([1, null])
  })

  test('guides to recording when nothing has been recorded', async () => {
    vi.mocked(listRecordedExercises).mockResolvedValue([])
    renderPage()
    await openTab('種目別')

    expect(await screen.findByText(/まだ記録がありません/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'トレーニングを記録' })).toHaveAttribute('href', '/record/select')
    expect(getExerciseProgress).not.toHaveBeenCalled()
  })

  test('splits the page into tabs and shows the summary first', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(screen.getByRole('tab', { name: 'まとめ' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('まとめ')
    // 歩数を取り込んでいない人には、歩数のタブを出さない
    expect(screen.queryByRole('tab', { name: '歩数' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: '部位別' }))
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('部位別')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'まとめ' })).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('まとめ')
  })

  test('adds the steps tab when steps have been imported', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({ from: '2026-09-01', to: '2026-10-01', days: [{ date: '2026-10-01', steps: 8000, estimatedCaloriesKcal: null }], totalSteps: 8000, totalCaloriesKcal: null, rate: { metValue: 3.5, stepsPerMinute: 100 } })
    renderPage()

    await userEvent.click(await screen.findByRole('tab', { name: '歩数' }))
    expect(screen.getByRole('img', { name: /歩数の推移/ })).toBeInTheDocument()
  })
})
