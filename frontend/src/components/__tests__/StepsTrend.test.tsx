import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import StepsTrend from '../StepsTrend'
import { getStepStatistics } from '../../api/statistics'

vi.mock('../../api/statistics', () => ({ getStepStatistics: vi.fn() }))

const rate = { metValue: 3.5, stepsPerMinute: 100 }

describe('StepsTrend', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 27, 12, 0))
    vi.mocked(getStepStatistics).mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('shows the steps and the estimated calories of the last month', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({
      from: '2026-11-27', to: '2026-12-27', totalSteps: 18000, totalCaloriesKcal: 771.75, rate,
      days: [
        { date: '2026-12-25', steps: 8000, estimatedCaloriesKcal: 343 },
        { date: '2026-12-26', steps: 10000, estimatedCaloriesKcal: 428.75 },
      ],
    })
    render(<StepsTrend />)

    const region = await screen.findByRole('region', { name: '歩数の推移' })
    expect(await within(region).findByTestId('steps-total')).toHaveTextContent('合計 18,000歩・約 772 kcal')
    expect(within(region).getByRole('img', { name: /歩数の推移/ })).toBeInTheDocument()
    await userEvent.click(within(region).getByRole('tab', { name: 'kcal' }))
    expect(within(region).getByRole('img', { name: /歩数の消費カロリー（目安）の推移/ })).toBeInTheDocument()
    expect(getStepStatistics).toHaveBeenCalledWith('2026-11-27', '2026-12-27')
  })

  test('explains that the calories need a weight', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({
      from: '2026-11-27', to: '2026-12-27', totalSteps: 5000, totalCaloriesKcal: null, rate,
      days: [{ date: '2026-12-26', steps: 5000, estimatedCaloriesKcal: null }],
    })
    render(<StepsTrend />)

    expect(await screen.findByText(/体重の測定がないため、消費カロリーは計算できません/)).toBeInTheDocument()
  })

  test('renders nothing when no steps were ever imported', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({ from: '', to: '', days: [], totalSteps: 0, totalCaloriesKcal: null, rate })
    const { container } = render(<StepsTrend />)

    await waitFor(() => expect(getStepStatistics).toHaveBeenCalled())
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  test('keeps the section when a wider period has no steps, and asks the API for a year for all time', async () => {
    const user = userEvent.setup({ advanceTimers: () => {} })
    vi.mocked(getStepStatistics).mockImplementation(async (from) => from === '2025-12-27'
      ? { from, to: '2026-12-27', totalSteps: 0, totalCaloriesKcal: null, rate, days: [] }
      : { from, to: '2026-12-27', totalSteps: 8000, totalCaloriesKcal: 343, rate, days: [{ date: '2026-12-26', steps: 8000, estimatedCaloriesKcal: 343 }] })
    render(<StepsTrend />)
    await screen.findByRole('region', { name: '歩数の推移' })

    await user.click(screen.getByRole('radio', { name: '全期間' }))

    expect(await screen.findByText('この期間の歩数はありません。期間を広げてください。')).toBeInTheDocument()
    expect(getStepStatistics).toHaveBeenLastCalledWith('2025-12-27', '2026-12-27')
  })

  test('shows the error', async () => {
    vi.mocked(getStepStatistics).mockRejectedValue(new Error('APIエラー (500)'))
    render(<StepsTrend />)

    expect(await screen.findByRole('alert')).toHaveTextContent('APIエラー (500)')
  })
})
