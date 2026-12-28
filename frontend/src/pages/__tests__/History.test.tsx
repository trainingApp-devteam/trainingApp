import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import History from '../History'
import { deleteRecord, listRecordPage } from '../../api/records'

vi.mock('../../api/records', () => ({
  listRecordPage: vi.fn(),
  deleteRecord: vi.fn(async () => undefined),
}))
vi.mock('../../api/exercises', () => ({
  searchExercises: vi.fn(async () => [
    { id: '5', name: 'チェストプレス', group: '胸' },
    { id: '7', name: 'レッグプレス', group: '脚' },
  ]),
}))

const records = [
  { id: '2', date: '2026-10-13', exerciseId: '5', sets: [{ exerciseId: '5', exerciseName: 'チェストプレス', exerciseGroup: '胸', type: 'reps', reps: 10, weight: 40, estimatedCaloriesKcal: 3.15 }, { exerciseId: '5', type: 'reps', reps: 8, estimatedCaloriesKcal: 1.5 }] },
  { id: '1', date: '2026-10-12', exerciseId: '5', sets: [{ exerciseId: '5', type: 'time', timeSeconds: 600 }] },
]
const third = { id: '0', date: '2026-10-01', exerciseId: '7', sets: [{ exerciseId: '7', type: 'reps', reps: 12, weight: 60 }] }

const page = (items: unknown[], totalPages = 1, totalElements = items.length) => ({ items, page: 0, totalPages, totalElements }) as any

describe('History page', () => {
  beforeEach(() => {
    vi.mocked(listRecordPage).mockReset().mockResolvedValue(page(records))
    vi.mocked(deleteRecord).mockClear()
  })
  afterEach(() => { vi.restoreAllMocks() })

  test('shows each record with the same date, tags and summary as the detail page', async () => {
    render(<MemoryRouter><History /></MemoryRouter>)

    const first = (await screen.findByText('2026年10月13日（火）')).closest('li') as HTMLElement
    expect(within(first).getByRole('heading', { name: 'チェストプレス' })).toBeInTheDocument()
    expect(within(first).getByText('胸')).toBeInTheDocument()
    expect(within(first).getByText('40kg × 10回')).toBeInTheDocument()
    expect(within(first).getByText('400')).toBeInTheDocument()
    expect(within(first).getByText('5')).toBeInTheDocument()
    const second = screen.getByText('2026年10月12日（月）').closest('li') as HTMLElement
    expect(within(second).getByText('600秒')).toBeInTheDocument()
    expect(within(second).getByText('種目数')).toBeInTheDocument()
    expect(within(second).getByText('—')).toBeInTheDocument()
  })

  test('opens only the newest record and lets each one be folded or unfolded', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><History /></MemoryRouter>)

    const newest = await screen.findByRole('button', { name: '2026年10月13日（火）' })
    const older = screen.getByRole('button', { name: '2026年10月12日（月）' })
    expect(newest).toHaveAttribute('aria-expanded', 'true')
    expect(older).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('600秒')).not.toBeVisible()
    expect(screen.getByText('1種目・1セット')).toBeInTheDocument()

    await user.click(older)
    expect(screen.getByText('600秒')).toBeVisible()
    await user.click(newest)
    expect(newest).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('40kg × 10回')).not.toBeVisible()
  })

  test('deletes a record after confirmation and reloads from the first page', async () => {
    const user = userEvent.setup()
    vi.mocked(listRecordPage).mockResolvedValueOnce(page(records)).mockResolvedValueOnce(page([records[1]]))
    render(<MemoryRouter><History /></MemoryRouter>)

    const row = (await screen.findByText('2026年10月13日（火）')).closest('li') as HTMLElement
    await user.click(within(row).getByRole('button', { name: '削除' }))
    await user.click(within(screen.getByRole('dialog', { name: '確認' })).getByRole('button', { name: '削除する' }))

    expect(deleteRecord).toHaveBeenCalledWith('2')
    await waitFor(() => expect(screen.queryByText('2026年10月13日（火）')).not.toBeInTheDocument())
    expect(listRecordPage).toHaveBeenLastCalledWith({ from: '', to: '', exerciseId: '' }, 0, 20)
  })

  test('keeps the record when deletion is cancelled', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><History /></MemoryRouter>)

    const row = (await screen.findByText('2026年10月13日（火）')).closest('li') as HTMLElement
    await user.click(within(row).getByRole('button', { name: '削除' }))
    await user.click(within(screen.getByRole('dialog', { name: '確認' })).getByRole('button', { name: 'キャンセル' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deleteRecord).not.toHaveBeenCalled()
  })

  test('sends the chosen period and exercise to the API as the filter', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><History /></MemoryRouter>)
    await screen.findByText('2026年10月13日（火）')
    expect(listRecordPage).toHaveBeenLastCalledWith({ from: '', to: '', exerciseId: '' }, 0, 20)

    fireEvent.change(screen.getByLabelText('開始日'), { target: { value: '2026-10-01' } })
    fireEvent.change(screen.getByLabelText('終了日'), { target: { value: '2026-10-31' } })
    await screen.findByRole('option', { name: 'レッグプレス' })
    await user.selectOptions(screen.getByLabelText('種目'), '7')

    await waitFor(() => expect(listRecordPage).toHaveBeenLastCalledWith({ from: '2026-10-01', to: '2026-10-31', exerciseId: '7' }, 0, 20))
  })

  test('does not query when the start date is after the end date', async () => {
    render(<MemoryRouter><History /></MemoryRouter>)
    await screen.findByText('2026年10月13日（火）')
    const callsBefore = vi.mocked(listRecordPage).mock.calls.length

    fireEvent.change(screen.getByLabelText('開始日'), { target: { value: '2026-10-31' } })
    fireEvent.change(screen.getByLabelText('終了日'), { target: { value: '2026-10-01' } })

    expect(await screen.findByRole('alert')).toHaveTextContent('開始日は終了日以前の日付を指定してください')
    const invalidQueries = vi.mocked(listRecordPage).mock.calls.slice(callsBefore).filter(([filter]) => filter?.from && filter?.to && filter.from > filter.to)
    expect(invalidQueries).toHaveLength(0)
  })

  test('loads the next page with "さらに表示" and keeps the earlier records', async () => {
    const user = userEvent.setup()
    vi.mocked(listRecordPage)
      .mockResolvedValueOnce(page(records, 2, 3))
      .mockResolvedValueOnce({ items: [third], page: 1, totalPages: 2, totalElements: 3 } as any)
    render(<MemoryRouter><History /></MemoryRouter>)

    await screen.findByText('2026年10月13日（火）')
    expect(screen.getByText('合計 3 件（2 件表示中）')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'さらに表示' }))

    expect(await screen.findByText('2026年10月1日（木）')).toBeInTheDocument()
    expect(screen.getByText('2026年10月13日（火）')).toBeInTheDocument()
    expect(listRecordPage).toHaveBeenLastCalledWith({ from: '', to: '', exerciseId: '' }, 1, 20)
    expect(screen.queryByRole('button', { name: 'さらに表示' })).not.toBeInTheDocument()
  })

  test('keeps the "さらに表示" button while later pages exist, using the current filter', async () => {
    const user = userEvent.setup()
    vi.mocked(listRecordPage).mockImplementation(async (_filter, pageNo) => (
      pageNo === 0 ? page(records, 3, 5) : { items: [third], page: 1, totalPages: 3, totalElements: 5 } as any
    ))
    render(<MemoryRouter><History /></MemoryRouter>)
    await screen.findByText('2026年10月13日（火）')

    fireEvent.change(screen.getByLabelText('終了日'), { target: { value: '2026-10-31' } })
    await waitFor(() => expect(listRecordPage).toHaveBeenLastCalledWith({ from: '', to: '2026-10-31', exerciseId: '' }, 0, 20))
    await screen.findByText('2026年10月13日（火）')

    await user.click(screen.getByRole('button', { name: 'さらに表示' }))
    await waitFor(() => expect(listRecordPage).toHaveBeenLastCalledWith({ from: '', to: '2026-10-31', exerciseId: '' }, 1, 20))
    expect(screen.getByRole('button', { name: 'さらに表示' })).toBeInTheDocument()
  })
})
