import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CategoryStats, { categoryPeriodRange } from '../CategoryStats'
import { getCategoryStats } from '../../api/statistics'

vi.mock('../../api/statistics', () => ({
  getCategoryStats: vi.fn(),
}))

const chest = { category: '胸', sessionCount: 2, setCount: 3, totalReps: 30, totalDurationSeconds: 0, volumeKg: 760 }
const aerobic = { category: '有酸素', sessionCount: 1, setCount: 1, totalReps: 0, totalDurationSeconds: 600, volumeKg: 0 }

// 集計の期間は現在の日付から決まるため、日付だけを固定する
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 23, 10, 0))
  vi.mocked(getCategoryStats).mockReset().mockResolvedValue([chest, aerobic])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('categoryPeriodRange', () => {
  test('uses the calendar month for this month and last month, across the year boundary', () => {
    const now = new Date(2026, 0, 10)
    expect(categoryPeriodRange('thisMonth', now)).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(categoryPeriodRange('lastMonth', now)).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  })

  test('uses the start of the last three months without an end date', () => {
    expect(categoryPeriodRange('threeMonths', new Date(2026, 11, 23))).toEqual({ from: '2026-09-23', to: null })
  })
})

describe('CategoryStats', () => {
  test('shows stretching time in minutes like aerobic machines', async () => {
    vi.mocked(getCategoryStats).mockResolvedValue([
      { category: 'ストレッチ', sessionCount: 1, setCount: 1, totalReps: 0, totalDurationSeconds: 900, volumeKg: 0 },
    ])
    render(<CategoryStats />)

    const item = (await screen.findByText('ストレッチ')).closest('li') as HTMLElement
    expect(within(item).getByText('時間(分)')).toBeInTheDocument()
    expect(within(item).getByText('15')).toBeInTheDocument()
    expect(within(item).queryByText('トレーニング量(kg)')).not.toBeInTheDocument()
  })

  test('shows sets, volume and reps per category, and aerobic time in minutes', async () => {
    render(<CategoryStats />)

    const chestItem = (await screen.findByText('胸')).closest('li') as HTMLElement
    expect(within(chestItem).getByText('セット数')).toBeInTheDocument()
    expect(within(chestItem).getByText('3')).toBeInTheDocument()
    expect(within(chestItem).getByText('トレーニング量(kg)')).toBeInTheDocument()
    expect(within(chestItem).getByText('760')).toBeInTheDocument()
    expect(within(chestItem).getByText('回数')).toBeInTheDocument()
    expect(within(chestItem).getByText('30')).toBeInTheDocument()

    const aerobicItem = screen.getByText('有酸素').closest('li') as HTMLElement
    expect(within(aerobicItem).getByText('時間(分)')).toBeInTheDocument()
    expect(within(aerobicItem).getByText('10')).toBeInTheDocument()
    expect(within(aerobicItem).queryByText('トレーニング量(kg)')).not.toBeInTheDocument()

    // バーの長さはセット数の比（最も多い部位が100%）
    const chestBar = chestItem.querySelector('[aria-hidden="true"] > div') as HTMLElement
    const aerobicBar = aerobicItem.querySelector('[aria-hidden="true"] > div') as HTMLElement
    expect(chestBar.style.width).toBe('100%')
    expect(parseFloat(aerobicBar.style.width)).toBeLessThan(100)
  })

  test('requests this month by default and passes the selected period to the API', async () => {
    const user = userEvent.setup()
    render(<CategoryStats />)
    await screen.findByText('胸')

    expect(vi.mocked(getCategoryStats)).toHaveBeenLastCalledWith('2026-12-01', '2026-12-31')

    await user.selectOptions(screen.getByLabelText('集計期間'), '先月')
    await waitFor(() => expect(vi.mocked(getCategoryStats)).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'))

    await user.selectOptions(screen.getByLabelText('集計期間'), '3か月')
    await waitFor(() => expect(vi.mocked(getCategoryStats)).toHaveBeenLastCalledWith('2026-09-23', null))
  })

  test('shows an empty message when there are no records in the period', async () => {
    vi.mocked(getCategoryStats).mockResolvedValue([])
    render(<CategoryStats />)

    expect(await screen.findByText(/この期間に部位別の記録はありません/)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})
