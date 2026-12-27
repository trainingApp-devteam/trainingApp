import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Calendar from '../Calendar'
import { listRecordPage, RecordFilter, RecordItem } from '../../api/records'
import '@testing-library/jest-dom/vitest'

vi.mock('../../api/records', () => ({ listRecordPage: vi.fn() }))

const record = (id: string, date: string): RecordItem => ({
  id, date, exerciseId: '1', sets: [{ exerciseId: '1', exerciseGroup: '胸', type: 'reps', reps: 10 }],
})
const all = [record('4', '2026-12-23'), record('3', '2026-12-22'), record('2', '2026-12-22'), record('1', '2026-11-30')]

describe('Calendar page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 23, 8, 0))
    vi.mocked(listRecordPage).mockReset().mockImplementation(async (filter: RecordFilter = {}) => {
      const items = all.filter((item) => (!filter.from || item.date >= filter.from) && (!filter.to || item.date <= filter.to))
      return { items, page: 0, totalPages: 1, totalElements: items.length }
    })
  })
  afterEach(() => vi.useRealTimers())

  const renderCalendar = () => render(<MemoryRouter><Calendar /></MemoryRouter>)

  test('marks the trained days, counting a day with two records once', async () => {
    renderCalendar()
    expect(await screen.findByRole('link', { name: '12/23(水) 今日 の記録を見る' })).toHaveAttribute('href', '/history/4')
    expect(screen.getByTestId('calendar-month-days')).toHaveTextContent('2日')
    expect(screen.getByTestId('calendar-week-days')).toHaveTextContent('2日')
    expect(screen.getByTestId('calendar-streak')).toHaveTextContent('2日')
  })

  test('lists the records of a day that has more than one', async () => {
    renderCalendar()
    await userEvent.click(await screen.findByRole('button', { name: '12/22(火) の記録2件を表示' }))
    const links = screen.getAllByRole('link', { name: /1種目・1セット/ })
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/history/3', '/history/2'])
  })

  test('shows one week and moves between weeks', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: '週' }))
    expect(screen.getByRole('heading', { name: '2026年12/21〜12/27' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: '12/23(水) 今日 の記録を見る' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '12/22(火) の記録2件を表示' })).toBeInTheDocument()
    expect(screen.getByTestId('calendar-month-days')).toHaveTextContent('2日')
    expect(screen.getByText('この週')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '前の週' }))
    expect(screen.getByRole('heading', { name: '2026年12/14〜12/20' })).toBeInTheDocument()
    expect(vi.mocked(listRecordPage)).toHaveBeenLastCalledWith({ from: '2026-12-14', to: '2026-12-20' }, 0, 100)
    expect(screen.queryByRole('link', { name: '12/23(水) 今日 の記録を見る' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '月' }))
    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument()
  })

  test('switches to the previous month', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: '前の月' }))
    expect(await screen.findByRole('link', { name: '11/30(月) の記録を見る' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2026年11月' })).toBeInTheDocument()
    expect(screen.getByTestId('calendar-month-days')).toHaveTextContent('1日')
  })
})
