import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Home from '../Home'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../../auth/AuthContext'
import { getCurrentAccount } from '../../api/auth'
import { listRecordPage, listRecords } from '../../api/records'
import { listBodyMeasurements } from '../../api/bodyMeasurements'
import { getStepStatistics } from '../../api/statistics'
import { formatDateTime } from '../../utils/date'
import '@testing-library/jest-dom/vitest';

vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))
vi.mock('../../api/records', () => ({
  listRecords: vi.fn(async () => []),
  listRecordPage: vi.fn(async () => ({ items: [], page: 0, totalPages: 1, totalElements: 0 })),
}))
vi.mock('../../api/bodyMeasurements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/bodyMeasurements')>()),
  listBodyMeasurements: vi.fn(async () => []),
}))

vi.mock('../../api/statistics', () => ({ getStepStatistics: vi.fn() }))

const noSteps = { from: '', to: '', days: [], totalSteps: 0, totalCaloriesKcal: null, rate: { metValue: 3.5, stepsPerMinute: 100 } }

beforeEach(() => {
  // 歩数は、取り込んでいない（空）が既定
  vi.mocked(getStepStatistics).mockReset().mockResolvedValue(noSteps)
})

const member = { id: 1, username: 'taro', displayName: '太郎', role: 'USER' as const }

function renderHome() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <Home />
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('Home page when logged in', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(listRecords).mockClear()
    vi.mocked(listBodyMeasurements).mockReset().mockResolvedValue([])
  })

  test('quick action links exist and point to correct routes', async () => {
    renderHome()
    const recordLink = (await screen.findByText('今すぐ記録')).closest('a')
    const menuLink = screen.getByText('メニューを作成').closest('a')
    expect(recordLink).toHaveAttribute('href', '/record/select')
    expect(menuLink).toHaveAttribute('href', '/menu')
  })

  test('shows placeholder when no recent records', async () => {
    renderHome()
    expect(await screen.findByText(/まだ記録がありません/)).toBeInTheDocument()
  })

  test('does not duplicate the global navigation or the date shown in the header', async () => {
    renderHome()
    await screen.findByText('今すぐ記録')
    expect(screen.queryByText('クイックリンク')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /アカウント/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '履歴' })).not.toBeInTheDocument()
    expect(document.querySelector('time')).toBeNull()
  })
})

describe('Home page body data', () => {
  const measured = (id: string, type: 'height_cm' | 'weight_kg' | 'body_fat_pct', value: number, measuredAt: string) =>
    ({ id, type, value, measuredAt, date: measuredAt.slice(0, 10) })

  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(listBodyMeasurements).mockReset()
  })

  test('shows the registered height and the latest weight and body fat with their measurement date-time at the top', async () => {
    const newest = new Date(2026, 9, 15, 21, 30).toISOString()
    const older = new Date(2026, 9, 1, 8, 0).toISOString()
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: 171.5 })
    vi.mocked(listBodyMeasurements).mockResolvedValue([
      measured('1', 'weight_kg', 70, older),
      measured('2', 'weight_kg', 66.4, newest),
      measured('4', 'body_fat_pct', 18.2, newest),
    ])
    renderHome()

    const weight = await screen.findByTestId('body-weight_kg')
    expect(weight).toHaveTextContent('体重')
    expect(weight).toHaveTextContent('66.4')
    expect(weight).toHaveTextContent(`測定日時: ${formatDateTime(newest)}`)
    expect(screen.getByTestId('body-height_cm')).toHaveTextContent('171.5')
    // height is registered once on the account, so it has no measurement time
    expect(screen.getByTestId('body-height_cm')).not.toHaveTextContent('測定日時')
    expect(screen.getByTestId('body-body_fat_pct')).toHaveTextContent('18.2')
    expect(screen.queryByText(/まだ登録されていません/)).not.toBeInTheDocument()
    expect(screen.queryByText('未登録')).not.toBeInTheDocument()

    // the body data comes before the record actions
    const heading = screen.getByRole('heading', { name: '現在の身体データ' })
    const actions = screen.getByRole('heading', { name: 'トレーニングを記録' })
    expect(heading.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('asks the user to register when nothing has been measured', async () => {
    vi.mocked(listBodyMeasurements).mockResolvedValue([])
    renderHome()

    expect(await screen.findByText(/身長・体重・体脂肪率がまだ登録されていません/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '身体測定を登録する' })).toHaveAttribute('href', '/body')
    expect(screen.getAllByText('未登録')).toHaveLength(3)
  })

  test('marks only the missing items as unregistered when some are measured', async () => {
    vi.mocked(listBodyMeasurements).mockResolvedValue([measured('1', 'weight_kg', 66.4, new Date(2026, 9, 15, 9, 0).toISOString())])
    renderHome()

    expect(await screen.findByTestId('body-weight_kg')).toHaveTextContent('66.4')
    expect(screen.queryByText(/まだ登録されていません/)).not.toBeInTheDocument()
    expect(screen.getByTestId('body-height_cm')).toHaveTextContent('未登録')
    expect(screen.getByTestId('body-body_fat_pct')).toHaveTextContent('未登録')
    expect(within(screen.getByTestId('body-height_cm')).getByRole('link', { name: '身体測定で登録する' })).toHaveAttribute('href', '/body')
  })
})
describe('Home page calendar', () => {
  const record = (id: string, date: string) => ({
    id, date, exerciseId: '1', sets: [{ exerciseId: '1', exerciseGroup: '胸', type: 'reps' as const, reps: 10 }],
  })

  beforeEach(() => {
    // 2026-12-23 (Wednesday) 08:00 local time
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 23, 8, 0))
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(listBodyMeasurements).mockReset().mockResolvedValue([])
    vi.mocked(listRecords).mockReset().mockResolvedValue([])
    vi.mocked(listRecordPage).mockReset().mockResolvedValue({ items: [record('4', '2026-12-23')], page: 0, totalPages: 1, totalElements: 1 })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('shows this week with the trained days, and a link to the calendar page, instead of the weekly summary', async () => {
    renderHome()

    const link = await screen.findByRole('link', { name: /カレンダーを開く/ })
    expect(link).toHaveAttribute('href', '/calendar')
    expect(screen.getByRole('heading', { name: '2026年12/21〜12/27' })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: /カレンダー/ })
    // a day with one record goes straight to the record; a day without one is not clickable
    expect(await within(table).findByRole('link', { name: '12/23(水) 今日 の記録を見る' })).toHaveAttribute('href', '/history/4')
    expect(table.querySelector('[data-date="2026-12-22"]')).toBeInTheDocument()
    expect(within(table).getAllByRole('link')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /前の/ })).not.toBeInTheDocument()
    expect(screen.queryByText('今週のトレーニング')).not.toBeInTheDocument()
    expect(screen.queryByTestId('weekly-sessions')).not.toBeInTheDocument()
    // the day counts belong to the calendar page, not the home
    expect(screen.queryByTestId('calendar-month-days')).not.toBeInTheDocument()
  })

  test('lists the records of a day that has more than one, each linking to its detail', async () => {
    vi.mocked(listRecordPage).mockResolvedValue({
      items: [record('4', '2026-12-23'), record('3', '2026-12-22'), record('2', '2026-12-22')], page: 0, totalPages: 1, totalElements: 3,
    })
    renderHome()

    await userEvent.click(await screen.findByRole('button', { name: '12/22(火) の記録2件を表示' }))
    const section = await screen.findByRole('region', { name: '12/22(火)の記録' })
    expect(within(section).getAllByRole('link', { name: /1種目・1セット/ }).map((link) => link.getAttribute('href'))).toEqual(['/history/3', '/history/2'])
  })

  test('is not shown to a user who is not logged in', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new Error('unauthenticated'))
    renderHome()

    await screen.findByText('ログインしてください')
    expect(screen.queryByRole('link', { name: /カレンダーを開く/ })).not.toBeInTheDocument()
    expect(listRecordPage).not.toHaveBeenCalled()
  })

  test('switches between the week and the month', async () => {
    renderHome()
    await userEvent.click(await screen.findByRole('button', { name: '月' }))

    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
    expect(vi.mocked(listRecordPage)).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-31' }, 0, 100)
    expect(screen.getByRole('table', { name: /カレンダー/ }).querySelectorAll('tbody tr')).toHaveLength(5)
  })
})

describe('Home page recent records', () => {
  const set = (exerciseId: string, exerciseName: string, exerciseGroup: string, estimatedCaloriesKcal?: number) =>
    ({ exerciseId, exerciseName, exerciseGroup, type: 'reps' as const, reps: 10, estimatedCaloriesKcal })

  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(listBodyMeasurements).mockReset().mockResolvedValue([])
    vi.mocked(listRecords).mockReset()
  })

  test('summarizes each record by date, body parts, volume and calories instead of exercise names', async () => {
    vi.mocked(listRecords).mockResolvedValue([{
      id: '7', date: '2026-12-22', exerciseId: '1',
      sets: [set('1', 'チェストプレス', '胸', 200.2), set('1', 'チェストプレス', '胸', 100), set('2', 'ラットプルダウン', '背中', 20), set('3', 'トレッドミル', '有酸素')],
    }])
    renderHome()

    const link = await screen.findByRole('link', { name: /12月22日（火）/ })
    expect(link).toHaveAttribute('href', '/history/7')
    expect(link).toHaveTextContent('320kcal')
    expect(link).toHaveTextContent('3種目・4セット')
    for (const group of ['胸', '背中', '有酸素']) expect(within(link).getByText(group)).toBeInTheDocument()
    expect(screen.queryByText(/チェストプレス/)).not.toBeInTheDocument()
  })

  test('leaves out the calories when none could be estimated and shows only the latest three', async () => {
    vi.mocked(listRecords).mockResolvedValue(['4', '3', '2', '1'].map((id) => (
      { id, date: `2026-12-0${id}`, exerciseId: '1', sets: [set('1', 'スクワット', '脚')] }
    )))
    renderHome()

    const link = await screen.findByRole('link', { name: /12月4日（金）/ })
    expect(link).not.toHaveTextContent('kcal')
    expect(screen.getAllByRole('link', { name: /2026年12月\d+日/ })).toHaveLength(3)
  })

  test('shows the latest imported steps with the estimated calories', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({
      from: '2026-12-21', to: '2026-12-27', totalSteps: 18000, totalCaloriesKcal: 771.75, rate: { metValue: 3.5, stepsPerMinute: 100 },
      days: [
        { date: '2026-12-25', steps: 8000, estimatedCaloriesKcal: 343 },
        { date: '2026-12-26', steps: 10000, estimatedCaloriesKcal: 428.75 },
      ],
    })
    renderHome()

    expect(await screen.findByTestId('recent-steps')).toHaveTextContent('10,000歩')
    expect(screen.getByTestId('recent-steps-kcal')).toHaveTextContent('429kcal')
    expect(screen.getByTestId('recent-steps-date')).toHaveTextContent('12/26（土）')
  })

  test('explains that the steps calories need a weight', async () => {
    vi.mocked(getStepStatistics).mockResolvedValue({
      from: '2026-12-21', to: '2026-12-27', totalSteps: 5000, totalCaloriesKcal: null, rate: { metValue: 3.5, stepsPerMinute: 100 },
      days: [{ date: '2026-12-26', steps: 5000, estimatedCaloriesKcal: null }],
    })
    renderHome()

    expect(await screen.findByTestId('recent-steps-kcal')).toHaveTextContent('未計算')
    expect(screen.getByText('体重を身体測定で登録すると計算できます')).toBeInTheDocument()
  })

  test('shows nothing about steps when none were imported or the request fails', async () => {
    renderHome()
    await screen.findByText('今すぐ記録')
    expect(screen.queryByTestId('recent-steps')).not.toBeInTheDocument()

    vi.mocked(getStepStatistics).mockRejectedValue(new Error('APIエラー (500)'))
    renderHome()
    await screen.findAllByText('今すぐ記録')
    expect(screen.queryByTestId('recent-steps')).not.toBeInTheDocument()
  })
})

describe('Home page when not logged in', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockRejectedValue(new Error('unauthenticated'))
    vi.mocked(listRecords).mockClear()
  })

  test('asks the user to log in instead of offering to record or create menus', async () => {
    renderHome()

    expect(await screen.findByText('ログインしてください')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ログイン画面へ' })).toHaveAttribute('href', '/account')
    expect(screen.queryByText('今すぐ記録')).not.toBeInTheDocument()
    expect(screen.queryByText('メニューを作成')).not.toBeInTheDocument()
    expect(listRecords).not.toHaveBeenCalled()
  })

  test('shows neither the actions nor the login prompt while the login state is unknown', () => {
    vi.mocked(getCurrentAccount).mockReturnValue(new Promise(() => {}))
    renderHome()

    expect(screen.getByText('読み込み中...')).toBeInTheDocument()
    expect(screen.queryByText('今すぐ記録')).not.toBeInTheDocument()
    expect(screen.queryByText('ログインしてください')).not.toBeInTheDocument()
  })
})