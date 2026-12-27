import React from 'react'
import { render, screen, within } from '@testing-library/react'
import Home from '../Home'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../../auth/AuthContext'
import { getCurrentAccount } from '../../api/auth'
import { listRecords } from '../../api/records'
import { listBodyMeasurements } from '../../api/bodyMeasurements'
import { getStepStatistics } from '../../api/statistics'
import { formatDateTime } from '../../utils/date'
import '@testing-library/jest-dom/vitest';

vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))
vi.mock('../../api/records', () => ({ listRecords: vi.fn(async () => []) }))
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
describe('Home page weekly summary', () => {
  const session = (id: string, date: string, kcal: Array<number | undefined>) => ({
    id,
    date,
    exerciseId: '1',
    sets: kcal.map((value) => ({ exerciseId: '1', exerciseName: 'スクワット', type: 'reps' as const, reps: 10, estimatedCaloriesKcal: value })),
  })

  beforeEach(() => {
    // 2026-12-23 (Wednesday) 08:00 local time
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 23, 8, 0))
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
    vi.mocked(listBodyMeasurements).mockReset().mockResolvedValue([])
    vi.mocked(listRecords).mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('shows the number of sessions and the estimated calories from Monday to Sunday of this week', async () => {
    vi.mocked(listRecords).mockResolvedValue([
      session('3', '2026-12-23', [120.4, 30]),
      session('2', '2026-12-21', [1000.2]),
      session('1', '2026-12-20', [999]),
    ])
    renderHome()

    expect(await screen.findByTestId('weekly-sessions')).toHaveTextContent('2回')
    expect(screen.getByTestId('weekly-kcal')).toHaveTextContent('1,151kcal')
    expect(screen.getByTestId('weekly-range')).toHaveTextContent('12/21（月）〜12/27（日）')
    expect(screen.queryByText('推定できないセットは含みません')).not.toBeInTheDocument()
  })

  test('shows zero when nothing was recorded this week', async () => {
    vi.mocked(listRecords).mockResolvedValue([session('1', '2026-12-20', [50])])
    renderHome()

    expect(await screen.findByTestId('weekly-sessions')).toHaveTextContent('0回')
    expect(screen.getByTestId('weekly-kcal')).toHaveTextContent('0kcal')
  })

  test('says when the calories leave out sets that could not be estimated', async () => {
    vi.mocked(listRecords).mockResolvedValue([session('1', '2026-12-22', [40, undefined])])
    renderHome()

    expect(await screen.findByTestId('weekly-kcal')).toHaveTextContent('40kcal')
    expect(screen.getByText('推定できないセットは含みません')).toBeInTheDocument()
  })

  test('shows no estimate when no set of this week has one', async () => {
    vi.mocked(listRecords).mockResolvedValue([session('1', '2026-12-22', [undefined])])
    renderHome()

    expect(await screen.findByTestId('weekly-kcal')).toHaveTextContent('推定なし')
    expect(screen.getByTestId('weekly-sessions')).toHaveTextContent('1回')
  })

  test('does not show a misleading zero when the records could not be loaded', async () => {
    vi.mocked(listRecords).mockRejectedValue(new Error('network'))
    renderHome()

    expect(await screen.findByText(/まだ記録がありません/)).toBeInTheDocument()
    expect(screen.queryByTestId('weekly-sessions')).not.toBeInTheDocument()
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

    const link = await screen.findByRole('link', { name: /12\/22\(火\)/ })
    expect(link).toHaveAttribute('href', '/history/7')
    expect(link).toHaveTextContent('320 kcal')
    expect(link).toHaveTextContent('3種目・4セット')
    for (const group of ['胸', '背中', '有酸素']) expect(within(link).getByText(group)).toBeInTheDocument()
    expect(screen.queryByText(/チェストプレス/)).not.toBeInTheDocument()
  })

  test('leaves out the calories when none could be estimated and shows only the latest three', async () => {
    vi.mocked(listRecords).mockResolvedValue(['4', '3', '2', '1'].map((id) => (
      { id, date: `2026-12-0${id}`, exerciseId: '1', sets: [set('1', 'スクワット', '脚')] }
    )))
    renderHome()

    const link = await screen.findByRole('link', { name: /12\/4\(金\)/ })
    expect(link).not.toHaveTextContent('kcal')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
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