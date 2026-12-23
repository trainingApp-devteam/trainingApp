import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PreviousSets, { formatPreviousSet, previousDraftSets } from '../record/PreviousSets'
import { getPreviousSets } from '../../api/records'

vi.mock('../../api/records', () => ({ getPreviousSets: vi.fn() }))

describe('PreviousSets', () => {
  beforeEach(() => { vi.mocked(getPreviousSets).mockReset() })

  test('formats sets with and without a load, and time sets', () => {
    expect(formatPreviousSet({ type: 'reps', reps: 8, weight: 60 })).toBe('60kg×8回')
    expect(formatPreviousSet({ type: 'reps', reps: 12 })).toBe('12回')
    expect(formatPreviousSet({ type: 'time', timeSeconds: 600 })).toBe('600秒')
    expect(formatPreviousSet({ type: 'reps', reps: 10, weight: 0 })).toBe('0kg×10回')
  })

  test('fills the seconds of a time set and clears the load when the previous set had none', async () => {
    vi.mocked(getPreviousSets).mockResolvedValue({ date: '2026-12-01', sets: [{ exerciseId: '1', type: 'time', timeSeconds: 900 }] })
    const onApply = vi.fn()
    render(<PreviousSets exerciseId="1" setType="time" onApply={onApply} />)

    expect(await screen.findByText('前回（12/1）: 900秒')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '前回と同じ内容を入れる' }))
    expect(onApply).toHaveBeenCalledWith([{ amount: 900, weight: '' }])
  })

  test('fills every previous set, with its count, when the button is pressed', async () => {
    vi.mocked(getPreviousSets).mockResolvedValue({
      date: '2026-12-18',
      sets: [
        { exerciseId: '1', type: 'reps', reps: 8, weight: 60 },
        { exerciseId: '1', type: 'reps', reps: 10, weight: 55 },
        { exerciseId: '1', type: 'reps', reps: 12 },
      ],
    })
    const onApply = vi.fn()
    render(<PreviousSets exerciseId="1" setType="reps" onApply={onApply} />)

    expect(await screen.findByText('前回（12/18）: 60kg×8回 / 55kg×10回 / 12回')).toBeInTheDocument()
    // 自動では入れない
    expect(onApply).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: '前回と同じ内容を入れる' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith([
      { amount: 8, weight: 60 },
      { amount: 10, weight: 55 },
      { amount: 12, weight: '' },
    ])
  })

  test('shows no button when the previous record has no set of the exercise record type', async () => {
    vi.mocked(getPreviousSets).mockResolvedValue({ date: '2026-12-01', sets: [{ exerciseId: '1', type: 'time', timeSeconds: 900 }] })
    render(<PreviousSets exerciseId="1" setType="reps" onApply={vi.fn()} />)

    expect(await screen.findByText('前回（12/1）: 900秒')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '前回と同じ内容を入れる' })).not.toBeInTheDocument()
  })

  test('shows no button when there is no previous record', async () => {
    vi.mocked(getPreviousSets).mockResolvedValue(null)
    render(<PreviousSets exerciseId="1" setType="reps" onApply={vi.fn()} />)

    expect(await screen.findByText('この種目の前回の記録はありません')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '前回と同じ内容を入れる' })).not.toBeInTheDocument()
  })

  test('takes only the sets of the exercise record type, and at most 50 of them', () => {
    const many = Array.from({ length: 60 }, () => ({ exerciseId: '1', type: 'reps' as const, reps: 5 }))
    expect(previousDraftSets(many, 'reps')).toHaveLength(50)
    expect(previousDraftSets([{ exerciseId: '1', type: 'time', timeSeconds: 30 }, { exerciseId: '1', type: 'reps', reps: 3 }], 'reps')).toEqual([{ amount: 3, weight: '' }])
    expect(previousDraftSets([{ exerciseId: '1', type: 'time', timeSeconds: 30 }], 'reps')).toEqual([])
  })

  test('shows the newly selected exercise and drops a late answer for the old one', async () => {
    let resolveOld: (value: Awaited<ReturnType<typeof getPreviousSets>>) => void = () => {}
    vi.mocked(getPreviousSets)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ date: '2026-12-20', sets: [{ exerciseId: '2', type: 'reps', reps: 5, weight: 100 }] })
    const { rerender } = render(<PreviousSets exerciseId="1" setType="reps" onApply={vi.fn()} />)
    rerender(<PreviousSets exerciseId="2" setType="reps" onApply={vi.fn()} />)

    expect(await screen.findByText('前回（12/20）: 100kg×5回')).toBeInTheDocument()
    resolveOld({ date: '2026-11-01', sets: [{ exerciseId: '1', type: 'reps', reps: 20 }] })
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText(/20回/)).not.toBeInTheDocument()
    expect(screen.getByText('前回（12/20）: 100kg×5回')).toBeInTheDocument()
  })
})
