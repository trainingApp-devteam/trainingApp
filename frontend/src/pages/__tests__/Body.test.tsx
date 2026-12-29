import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BodyPage from '../Body'
import { createBodyMeasurement, deleteBodyMeasurement, listAllBodyMeasurements, listMeasurementHistory, updateBodyMeasurement } from '../../api/bodyMeasurements'
import { getCurrentAccount, updateAccount } from '../../api/auth'
import { notifyAuthChanged } from '../../api/authEvents'
import { AuthProvider } from '../../auth/AuthContext'
import { formatDateTime } from '../../utils/date'

vi.mock('../../api/bodyMeasurements', () => ({
  listAllBodyMeasurements: vi.fn(),
  createBodyMeasurement: vi.fn(async () => ({})),
  deleteBodyMeasurement: vi.fn(async () => undefined),
  updateBodyMeasurement: vi.fn(async () => ({})),
  listMeasurementHistory: vi.fn(async () => []),
}))
vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn(), updateAccount: vi.fn() }))

const member = { id: 2, username: 'taro', displayName: '太郎', role: 'USER' as const, heightCm: null as number | null }

function Body() {
  return <AuthProvider><BodyPage /></AuthProvider>
}

// 画面は「登録・表示・推移」のタブに分かれている。最初は「登録」
const openTab = (name: '登録' | '表示' | '推移') => userEvent.click(screen.getByRole('tab', { name }))

const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 0).toISOString()
const row = (id: string, type: 'height_cm' | 'weight_kg' | 'body_fat_pct' | 'waist_cm' | 'arm_cm', value: number, measuredAt: string) => ({ id, type, value, measuredAt, date: measuredAt.slice(0, 10) })

describe('Body page', () => {
  beforeEach(() => {
    vi.mocked(listAllBodyMeasurements).mockReset().mockResolvedValue([])
    vi.mocked(createBodyMeasurement).mockClear()
    vi.mocked(deleteBodyMeasurement).mockClear()
    vi.mocked(updateBodyMeasurement).mockReset().mockResolvedValue({})
    vi.mocked(listMeasurementHistory).mockReset().mockResolvedValue([])
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue({ ...member })
    vi.mocked(updateAccount).mockReset().mockImplementation(async (changes) => {
      const account = { ...member, ...changes }
      notifyAuthChanged(account)
      return account
    })
  })

  test('registers weight, body fat, waist and arm as measurements (no height field in the measurement form)', async () => {
    render(<Body />)
    const form = await screen.findByRole('form', { name: '身体測定を登録' })

    expect(within(form).getByLabelText('体重(kg)')).toBeInTheDocument()
    expect(within(form).getByLabelText('体脂肪率(%)')).toBeInTheDocument()
    expect(within(form).getByLabelText('ウエスト(cm)')).toBeInTheDocument()
    expect(within(form).getByLabelText('腕まわり(cm)')).toBeInTheDocument()
    expect(within(form).queryByLabelText('身長(cm)')).not.toBeInTheDocument()
  })

  test('saves the waist and the arm like the other measurements and rejects an out-of-range waist', async () => {
    const user = userEvent.setup()
    render(<Body />)
    const form = await screen.findByRole('form', { name: '身体測定を登録' })

    await user.type(within(form).getByLabelText('ウエスト(cm)'), '20')
    await user.click(within(form).getByRole('button', { name: '保存' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('ウエストは30〜250の範囲で入力してください')
    expect(createBodyMeasurement).not.toHaveBeenCalled()

    await user.clear(within(form).getByLabelText('ウエスト(cm)'))
    await user.type(within(form).getByLabelText('ウエスト(cm)'), '82.5')
    await user.type(within(form).getByLabelText('腕まわり(cm)'), '34')
    await user.click(within(form).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(createBodyMeasurement).toHaveBeenCalledTimes(2))
    expect(createBodyMeasurement).toHaveBeenCalledWith(expect.any(String), 'waist_cm', 82.5)
    expect(createBodyMeasurement).toHaveBeenCalledWith(expect.any(String), 'arm_cm', 34)
  })

  test('registers the height once, then shows it with a correction button instead of the input', async () => {
    const user = userEvent.setup()
    render(<Body />)
    const height = await screen.findByRole('region', { name: '身長' })

    await user.type(await within(height).findByLabelText('身長(cm)'), '171.5')
    await user.click(within(height).getByRole('button', { name: '登録' }))

    expect(updateAccount).toHaveBeenCalledWith({ heightCm: 171.5 })
    expect(createBodyMeasurement).not.toHaveBeenCalled()
    expect(await within(height).findByRole('status')).toHaveTextContent('身長を登録しました')
    expect(within(height).getByText('171.5')).toBeInTheDocument()
    expect(within(height).queryByLabelText('身長(cm)')).not.toBeInTheDocument()
    expect(within(height).getByRole('button', { name: '修正' })).toBeInTheDocument()
  })

  test('lets the user correct a registered height', async () => {
    const user = userEvent.setup()
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: 170 })
    render(<Body />)
    const height = await screen.findByRole('region', { name: '身長' })

    await user.click(await within(height).findByRole('button', { name: '修正' }))
    const input = within(height).getByLabelText('身長(cm)')
    expect(input).toHaveValue(170)
    await user.clear(input)
    await user.type(input, '171')
    await user.click(within(height).getByRole('button', { name: '保存' }))

    expect(updateAccount).toHaveBeenCalledWith({ heightCm: 171 })
    expect(await within(height).findByRole('status')).toHaveTextContent('身長を修正しました')
  })

  test('rejects an out-of-range height without calling the server', async () => {
    const user = userEvent.setup()
    render(<Body />)
    const height = await screen.findByRole('region', { name: '身長' })

    await user.type(await within(height).findByLabelText('身長(cm)'), '30')
    await user.click(within(height).getByRole('button', { name: '登録' }))

    expect(within(height).getByRole('alert')).toHaveTextContent('身長は50〜300')
    expect(updateAccount).not.toHaveBeenCalled()
  })

  test('has a date-time input (not only a date) for the measurement time', async () => {
    render(<Body />)
    const input = await screen.findByLabelText('測定日時')

    expect(input).toHaveAttribute('type', 'datetime-local')
    expect((input as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  })

  test('saves the entered values at the chosen measurement time as one UTC instant', async () => {
    const user = userEvent.setup()
    render(<Body />)
    const when = await screen.findByLabelText('測定日時')
    await user.clear(when)
    await user.type(when, '2026-10-15T21:30')
    await user.type(screen.getByLabelText('体重(kg)'), '66.4')
    await user.type(screen.getByLabelText('体脂肪率(%)'), '18.2')
    await user.click(screen.getByRole('button', { name: '保存' }))

    const instant = new Date(2026, 9, 15, 21, 30).toISOString()
    expect(createBodyMeasurement).toHaveBeenCalledTimes(2)
    expect(createBodyMeasurement).toHaveBeenCalledWith(instant, 'weight_kg', 66.4)
    expect(createBodyMeasurement).toHaveBeenCalledWith(instant, 'body_fat_pct', 18.2)
    expect(await screen.findByRole('status')).toHaveTextContent('保存しました')
  })

  test('rejects an empty entry and an out-of-range weight without calling the server', async () => {
    const user = userEvent.setup()
    render(<Body />)
    await screen.findByLabelText('測定日時')

    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('測定値を1つ以上入力してください')

    await user.type(screen.getByLabelText('体重(kg)'), '10')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(screen.getByRole('alert')).toHaveTextContent('体重は20〜300')
    expect(createBodyMeasurement).not.toHaveBeenCalled()
  })

  test('lists measurements newest first with the date and time, grouped by measurement time', async () => {
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([
      row('1', 'weight_kg', 70, at(1, 8)),
      row('2', 'weight_kg', 66.4, at(15, 21)),
      row('3', 'body_fat_pct', 18.2, at(15, 21)),
    ])
    render(<Body />)

    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })
    const items = within(history).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent(formatDateTime(at(15, 21)))
    expect(items[0]).toHaveTextContent('体重66.4kg体脂肪率18.2%')
    expect(items[1]).toHaveTextContent(formatDateTime(at(1, 8)))
  })

  test('shows the waist and the arm in a row only when they are registered', async () => {
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([
      row('1', 'weight_kg', 70, at(1, 8)),
      row('2', 'weight_kg', 66.4, at(15, 21)),
      row('3', 'waist_cm', 80.5, at(15, 21)),
      row('4', 'arm_cm', 33, at(15, 21)),
    ])
    render(<Body />)

    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })
    const items = within(history).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('体重66.4kg体脂肪率—ウエスト80.5cm腕まわり33cm')
    expect(items[1]).toHaveTextContent('体重70kg体脂肪率—')
    expect(items[1]).not.toHaveTextContent('ウエスト')
  })

  test('draws the waist chart only when there are waist measurements in the period', async () => {
    vi.mocked(listMeasurementHistory).mockImplementation(async (type) => type === 'waist_cm'
      ? [row('3', 'waist_cm', 80.5, at(15, 21)), row('5', 'waist_cm', 80, at(20, 21))]
      : [])
    render(<Body />)

    await openTab('推移')
    const trend = await screen.findByRole('region', { name: '推移' })
    // 体重・体脂肪率は記録が無くてもタブを出し、腕まわりは値がないので出さない
    expect(await within(trend).findByRole('tab', { name: 'ウエスト' })).toBeInTheDocument()
    expect(within(trend).getByRole('tab', { name: '体重' })).toHaveAttribute('aria-selected', 'true')
    expect(within(trend).getByRole('tab', { name: '体脂肪率' })).toBeInTheDocument()
    expect(within(trend).queryByRole('tab', { name: '腕まわり' })).not.toBeInTheDocument()
    await userEvent.click(within(trend).getByRole('tab', { name: 'ウエスト' }))
    expect(within(trend).getByRole('img', { name: /ウエストの推移（2件）/ })).toBeInTheDocument()
  })

  test('deletes every value saved at that measurement time after confirmation', async () => {
    const user = userEvent.setup()
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([
      row('2', 'weight_kg', 66.4, at(15, 21)),
      row('3', 'body_fat_pct', 18.2, at(15, 21)),
    ])
    render(<Body />)

    await openTab('表示')
    await user.click(await screen.findByRole('button', { name: '削除' }))
    await user.click(within(screen.getByRole('dialog', { name: '確認' })).getByRole('button', { name: '削除する' }))

    expect(deleteBodyMeasurement).toHaveBeenCalledTimes(2)
    expect(deleteBodyMeasurement).toHaveBeenCalledWith('2')
    expect(deleteBodyMeasurement).toHaveBeenCalledWith('3')
  })

  test('charts weight and body fat separately for the chosen period', async () => {
    const user = userEvent.setup()
    vi.mocked(listMeasurementHistory).mockImplementation(async (type) => type === 'weight_kg'
      ? [row('1', 'weight_kg', 70, at(1, 8)), row('2', 'weight_kg', 68.5, at(15, 8))]
      : [])
    render(<Body />)

    await openTab('推移')
    const trend = await screen.findByRole('region', { name: '推移' })
    expect(await within(trend).findByRole('img', { name: /体重の推移（2件）/ })).toBeInTheDocument()
    await user.click(within(trend).getByRole('tab', { name: '体脂肪率' }))
    expect(within(trend).getByText('この期間のデータがありません')).toBeInTheDocument()
    // the default period is 3 months
    expect(within(trend).getByRole('radio', { name: '3か月' })).toHaveAttribute('aria-checked', 'true')
    const [, from] = vi.mocked(listMeasurementHistory).mock.calls[0]
    expect(from).toBeInstanceOf(Date)

    await user.click(within(trend).getByRole('radio', { name: '全期間' }))
    expect(within(trend).getByRole('radio', { name: '全期間' })).toHaveAttribute('aria-checked', 'true')
    const last = vi.mocked(listMeasurementHistory).mock.calls.slice(-1)[0]
    expect(last[1]).toBeNull()
  })

  test('overlays the 7-day moving average of the weight and loads 6 extra days before the period', async () => {
    vi.mocked(listMeasurementHistory).mockImplementation(async (type) => type === 'weight_kg'
      ? [row('1', 'weight_kg', 70, at(1, 8)), row('2', 'weight_kg', 72, at(2, 8))]
      : [])
    render(<Body />)

    await openTab('推移')
    const trend = await screen.findByRole('region', { name: '推移' })
    expect(await within(trend).findByText('7日移動平均')).toBeInTheDocument()
    // 期間の最初の点でも7日分の平均を出せるよう、体重だけ期間の開始より6日前から取得する
    const calls = vi.mocked(listMeasurementHistory).mock.calls
    const weightFrom = calls.find(([type]) => type === 'weight_kg')![1] as Date
    const bodyFatFrom = calls.find(([type]) => type === 'body_fat_pct')![1] as Date
    expect(bodyFatFrom.getTime() - weightFrom.getTime()).toBe(6 * 24 * 60 * 60 * 1000)
  })

  test('does not draw a moving average for a single weight measurement', async () => {
    vi.mocked(listMeasurementHistory).mockImplementation(async (type) => type === 'weight_kg'
      ? [row('1', 'weight_kg', 70, at(1, 8))]
      : [])
    render(<Body />)

    await openTab('推移')
    const trend = await screen.findByRole('region', { name: '推移' })
    expect(await within(trend).findByRole('img', { name: /体重の推移（1件）/ })).toBeInTheDocument()
    expect(within(trend).queryByText('7日移動平均')).not.toBeInTheDocument()
  })

  test('edits the time and the values of a row, then refreshes the list and the charts', async () => {
    const user = userEvent.setup()
    vi.mocked(listAllBodyMeasurements)
      .mockResolvedValueOnce([row('2', 'weight_kg', 66.4, at(15, 21)), row('3', 'body_fat_pct', 18.2, at(15, 21))])
      .mockResolvedValueOnce([row('2', 'weight_kg', 65.2, at(16, 7)), row('3', 'body_fat_pct', 17.9, at(16, 7))])
    render(<Body />)
    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })

    await user.click(within(history).getByRole('button', { name: '編集' }))
    const form = screen.getByRole('form', { name: '測定値の修正' })
    const when = within(form).getByLabelText('測定日時')
    expect(when).toHaveValue('2026-10-15T21:00')
    await user.clear(when)
    await user.type(when, '2026-10-16T07:00')
    await user.clear(within(form).getByLabelText('体重(kg)'))
    await user.type(within(form).getByLabelText('体重(kg)'), '65.2')
    await user.clear(within(form).getByLabelText('体脂肪率(%)'))
    await user.type(within(form).getByLabelText('体脂肪率(%)'), '17.9')
    const chartLoadsBefore = vi.mocked(listMeasurementHistory).mock.calls.length
    await user.click(within(form).getByRole('button', { name: '保存' }))

    const instant = new Date(2026, 9, 16, 7, 0).toISOString()
    expect(updateBodyMeasurement).toHaveBeenCalledWith('2', instant, 'weight_kg', 65.2)
    expect(updateBodyMeasurement).toHaveBeenCalledWith('3', instant, 'body_fat_pct', 17.9)
    expect(createBodyMeasurement).not.toHaveBeenCalled()
    expect(await within(history).findByText('測定値を修正しました')).toBeInTheDocument()
    expect(within(history).getAllByRole('listitem')[0]).toHaveTextContent('体重65.2kg体脂肪率17.9%')
    expect(screen.queryByRole('form', { name: '測定値の修正' })).not.toBeInTheDocument()
    // 測定IDは変わらないが、値と日時が変わったので推移のグラフも取り直す
    await waitFor(() => expect(vi.mocked(listMeasurementHistory).mock.calls.length).toBeGreaterThan(chartLoadsBefore))
  })

  test('adds a value that was not registered yet at the same measurement time', async () => {
    const user = userEvent.setup()
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([row('2', 'weight_kg', 66.4, at(15, 21))])
    render(<Body />)
    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })

    await user.click(within(history).getByRole('button', { name: '編集' }))
    const form = screen.getByRole('form', { name: '測定値の修正' })
    await user.type(within(form).getByLabelText('体脂肪率(%)'), '18.2')
    await user.click(within(form).getByRole('button', { name: '保存' }))

    expect(updateBodyMeasurement).toHaveBeenCalledWith('2', at(15, 21), 'weight_kg', 66.4)
    expect(createBodyMeasurement).toHaveBeenCalledWith(at(15, 21), 'body_fat_pct', 18.2)
  })

  test('does not save an edit that empties a registered value', async () => {
    const user = userEvent.setup()
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([row('2', 'weight_kg', 66.4, at(15, 21)), row('3', 'body_fat_pct', 18.2, at(15, 21))])
    render(<Body />)
    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })

    await user.click(within(history).getByRole('button', { name: '編集' }))
    const form = screen.getByRole('form', { name: '測定値の修正' })
    await user.clear(within(form).getByLabelText('体重(kg)'))
    await user.click(within(form).getByRole('button', { name: '保存' }))

    expect(within(form).getByRole('alert')).toHaveTextContent('登録済みの体重は空にできません')
    expect(updateBodyMeasurement).not.toHaveBeenCalled()
    expect(createBodyMeasurement).not.toHaveBeenCalled()
  })

  test('shows the server validation error in the edit form and keeps the form open', async () => {
    const user = userEvent.setup()
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([row('2', 'weight_kg', 66.4, at(15, 21))])
    vi.mocked(updateBodyMeasurement).mockRejectedValueOnce(new Error('入力内容を確認してください。'))
    render(<Body />)
    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })

    await user.click(within(history).getByRole('button', { name: '編集' }))
    const form = screen.getByRole('form', { name: '測定値の修正' })
    await user.click(within(form).getByRole('button', { name: '保存' }))

    expect(await within(form).findByRole('alert')).toHaveTextContent('入力内容を確認してください。')
    expect(screen.getByRole('form', { name: '測定値の修正' })).toBeInTheDocument()
  })

  test('splits the page into 登録・表示・推移 and shows one of them at a time', async () => {
    render(<Body />)
    await screen.findByRole('form', { name: '身体測定を登録' })

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['登録', '表示', '推移'])
    expect(screen.queryByRole('region', { name: '履歴' })).not.toBeInTheDocument()

    await openTab('表示')
    expect(screen.getByRole('region', { name: '履歴' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '身体測定を登録' })).not.toBeInTheDocument()
  })

  test('shows five measurements at first and more on request', async () => {
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([1, 2, 3, 4, 5, 6, 7].map((day) => row(String(day), 'weight_kg', 60 + day, at(day, 8))))
    render(<Body />)
    await openTab('表示')
    const history = await screen.findByRole('region', { name: '履歴' })

    expect(await within(history).findAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(history).getByRole('button', { name: 'さらに表示' }))
    expect(within(history).getAllByRole('listitem')).toHaveLength(7)
  })

  test('shows the BMI from the latest weight and the height, and the difference to the target weight', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: 170, targetWeightKg: 65 })
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([
      row('1', 'weight_kg', 70, at(1, 8)),
      row('2', 'weight_kg', 68, at(15, 8)),
    ])
    render(<Body />)

    await openTab('表示')
    const goal = await screen.findByRole('region', { name: 'BMI・目標体重' })
    // 68 ÷ 1.7^2 = 23.529… → 23.5（最新の体重は1日前の70kgではなく68kg）
    expect(await within(goal).findByText('23.5')).toBeInTheDocument()
    expect(goal).toHaveTextContent('目標体重65kg')
    expect(goal).toHaveTextContent('目標まであと3.0kg')
  })

  test('shows the goal as reached when the latest weight equals the target', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: 170, targetWeightKg: 68 })
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([row('2', 'weight_kg', 68, at(15, 8))])
    render(<Body />)

    await openTab('表示')
    const goal = await screen.findByRole('region', { name: 'BMI・目標体重' })
    expect(await within(goal).findByText('目標達成')).toBeInTheDocument()
  })

  test('explains what is missing when the height or the weight is not registered', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: null, targetWeightKg: null })
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([row('2', 'weight_kg', 68, at(15, 8))])
    const { unmount } = render(<Body />)
    await openTab('表示')
    const goal = await screen.findByRole('region', { name: 'BMI・目標体重' })
    expect(await within(goal).findByText('身長を登録するとBMIを表示します（「登録」で入力）。')).toBeInTheDocument()
    expect(within(goal).getByText('目標体重は未設定です（アカウント画面で登録できます）。')).toBeInTheDocument()
    unmount()

    vi.mocked(getCurrentAccount).mockResolvedValue({ ...member, heightCm: 170 })
    vi.mocked(listAllBodyMeasurements).mockResolvedValue([])
    render(<Body />)
    await openTab('表示')
    const noWeight = await screen.findByRole('region', { name: 'BMI・目標体重' })
    expect(await within(noWeight).findByText('体重を登録するとBMIを表示します。')).toBeInTheDocument()
  })
})
