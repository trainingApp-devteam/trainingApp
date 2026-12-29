import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PeriodSummary from '../PeriodSummary'
import { getPeriodSummary } from '../../api/statistics'
import { listMeasurementHistory } from '../../api/bodyMeasurements'
import { summaryRanges } from '../../utils/summaryPeriods'

vi.mock('../../api/statistics', () => ({ getPeriodSummary: vi.fn() }))
vi.mock('../../api/bodyMeasurements', () => ({ listMeasurementHistory: vi.fn() }))

const summary = (from: string | null, to: string, extra: Record<string, unknown> = {}) => ({
  from, to, sessionCount: 0, trainingDays: 0, setCount: 0, volumeKg: 0, estimatedCaloriesKcal: null, hasUnestimatedSets: false, ...extra,
})

// カードの値は、数字と単位が別の要素なので、まとめた文字列で探す
const value = (text: string) => (_: string, element: Element | null) => element?.tagName === 'DD' && element.textContent === text

describe('PeriodSummary', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 23, 12, 0))
    vi.mocked(getPeriodSummary).mockReset()
    vi.mocked(listMeasurementHistory).mockReset().mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('shows this week with the difference from the previous week', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => from === '2026-12-21'
      ? summary(from, to, { sessionCount: 3, trainingDays: 3, setCount: 24, volumeKg: 8200.5, estimatedCaloriesKcal: 420.4 })
      : summary(from, to, { sessionCount: 2, trainingDays: 2, setCount: 30, volumeKg: 8200.5, estimatedCaloriesKcal: 500 }))
    render(<PeriodSummary />)

    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })
    await waitFor(() => expect(within(region).getByText(value('3回'))).toBeInTheDocument())
    expect(within(region).getByText('▲ +1回')).toBeInTheDocument()
    expect(within(region).getByText(value('24セット'))).toBeInTheDocument()
    expect(within(region).getByText('▼ -6セット')).toBeInTheDocument()
    // 同じ値は「同じ」と出し、符号を付けない
    expect(within(region).getByText(value('8,200.5kg'))).toBeInTheDocument()
    expect(within(region).getByText('±0')).toBeInTheDocument()
    expect(within(region).getByText(value('420kcal'))).toBeInTheDocument()
    expect(getPeriodSummary).toHaveBeenCalledWith('2026-12-21', '2026-12-27')
    expect(getPeriodSummary).toHaveBeenCalledWith('2026-12-14', '2026-12-20')
  })

  test('switching to this month asks for the calendar month and the previous one', async () => {
    const user = userEvent.setup()
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to, { sessionCount: from === '2026-12-01' ? 9 : 12 }))
    render(<PeriodSummary />)
    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })

    await user.selectOptions(within(region).getByLabelText('まとめる期間'), '今月')

    await waitFor(() => expect(within(region).getByText(value('9回'))).toBeInTheDocument())
    expect(within(region).getByText('▼ -3回')).toBeInTheDocument()
    const { current, previous } = summaryRanges('thisMonth', new Date(2026, 11, 23))
    expect(getPeriodSummary).toHaveBeenCalledWith(current.from, current.to)
    expect(getPeriodSummary).toHaveBeenCalledWith(previous!.from, previous!.to)
  })

  test('compares the last year with the year before it', async () => {
    const user = userEvent.setup()
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to, { sessionCount: from === '2025-12-24' ? 120 : 100 }))
    render(<PeriodSummary />)
    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })

    await user.selectOptions(within(region).getByLabelText('まとめる期間'), '1年')

    expect(await within(region).findByText(value('120回'))).toBeInTheDocument()
    expect(within(region).getByText('▲ +20回')).toBeInTheDocument()
    expect(within(region).getByText('2025/12/24〜2026/12/23（▲▼は前の1年比）')).toBeInTheDocument()
    expect(getPeriodSummary).toHaveBeenCalledWith('2024-12-24', '2025-12-23')
  })

  test('shows all the records without a comparison', async () => {
    const user = userEvent.setup()
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from ?? '2024-03-05', to, { sessionCount: from === null ? 300 : 1, estimatedCaloriesKcal: 100, stepCount: 52000, stepDays: 5, stepCaloriesKcal: 900 }))
    vi.mocked(listMeasurementHistory).mockResolvedValue([
      { id: '1', type: 'weight_kg', value: 75, measuredAt: new Date(2023, 0, 10, 7).toISOString(), date: '2023-01-10' },
      { id: '2', type: 'weight_kg', value: 69.8, measuredAt: new Date(2026, 11, 23, 7).toISOString(), date: '2026-12-23' },
    ])
    render(<PeriodSummary />)
    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })

    await user.selectOptions(within(region).getByLabelText('まとめる期間'), '全期間')

    expect(await within(region).findByText(value('300回'))).toBeInTheDocument()
    expect(within(region).getByText('2024/3/5〜2026/12/23')).toBeInTheDocument()
    expect(within(region).getByText('75 kg → 69.8 kg')).toBeInTheDocument()
    expect(within(region).queryByText(/▲|▼|±/)).not.toBeInTheDocument()
    expect(getPeriodSummary).toHaveBeenLastCalledWith(null, '2026-12-23')
    expect(listMeasurementHistory).toHaveBeenLastCalledWith('weight_kg', null)
  })

  test('shows the weight change from the first and the last weight of the period', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to, { sessionCount: 1 }))
    vi.mocked(listMeasurementHistory).mockResolvedValue([
      { id: '1', type: 'weight_kg', value: 71, measuredAt: new Date(2026, 11, 16, 7).toISOString(), date: '2026-12-16' },
      { id: '2', type: 'weight_kg', value: 70.4, measuredAt: new Date(2026, 11, 22, 7).toISOString(), date: '2026-12-22' },
      { id: '3', type: 'weight_kg', value: 69.8, measuredAt: new Date(2026, 11, 23, 7).toISOString(), date: '2026-12-23' },
    ])
    render(<PeriodSummary />)

    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })
    expect(await within(region).findByText(value('-0.6kg'))).toBeInTheDocument()
    expect(within(region).getByText('70.4 kg → 69.8 kg')).toBeInTheDocument()
  })

  test('explains the missing weight change, the empty period and the uncalculated calories', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to))
    render(<PeriodSummary />)

    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })
    expect(await within(region).findByText('この期間の記録はありません。')).toBeInTheDocument()
    expect(within(region).getByText('2回測ると表示')).toBeInTheDocument()
    expect(within(region).getByText('未計算')).toBeInTheDocument()
  })

  test('shows the error and keeps the screen usable', async () => {
    vi.mocked(getPeriodSummary).mockRejectedValue(new Error('APIエラー (500)'))
    render(<PeriodSummary />)

    expect(await screen.findByRole('alert')).toHaveTextContent('APIエラー (500)')
  })

  test('shows the steps and their estimated calories next to the previous period', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => from === '2026-12-21'
      ? summary(from, to, { sessionCount: 1, stepCount: 52000, stepDays: 5, stepCaloriesKcal: 2229.5 })
      : summary(from, to, { sessionCount: 1, stepCount: 40000, stepDays: 4, stepCaloriesKcal: null }))
    render(<PeriodSummary />)

    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })
    expect(await within(region).findByText(value('52,000歩'))).toBeInTheDocument()
    expect(within(region).getByText('▲ +12,000歩')).toBeInTheDocument()
    expect(within(region).getByText(value('2,230kcal'))).toBeInTheDocument()
    // 先週は体重がなくて計算できなかったので、歩数の消費カロリーは比較を出さない（比較が出るのは回数・歩数などの比べられる値だけ）
    expect(within(region).getByText('歩数の消費').parentElement).not.toHaveTextContent(/▲|▼|±/)
  })

  test('leaves out the steps when none were imported in either period', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to, { sessionCount: 1, stepCount: 0, stepDays: 0, stepCaloriesKcal: null }))
    render(<PeriodSummary />)

    const region = await screen.findByRole('region', { name: '週次・月次のまとめ' })
    await within(region).findByText(value('1回'))
    expect(within(region).queryByText('歩数')).not.toBeInTheDocument()
  })

  test('notes that the calories only count the sets that could be estimated', async () => {
    vi.mocked(getPeriodSummary).mockImplementation(async (from, to) => summary(from, to, { sessionCount: 1, estimatedCaloriesKcal: 100, hasUnestimatedSets: true }))
    render(<PeriodSummary />)

    expect(await screen.findByText('消費は推定できたセットの合計です。')).toBeInTheDocument()
  })
})
