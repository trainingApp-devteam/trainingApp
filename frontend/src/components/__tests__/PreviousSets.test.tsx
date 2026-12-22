import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PreviousSets, { formatPreviousSet } from '../record/PreviousSets'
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
    render(<PreviousSets exerciseId="1" onApply={onApply} />)

    expect(await screen.findByText('前回（12/1）: 900秒')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '前回の値を入れる' }))
    expect(onApply).toHaveBeenCalledWith({ reps: undefined, timeSeconds: 900, weight: '' })
  })

  test('shows the newly selected exercise and drops a late answer for the old one', async () => {
    let resolveOld: (value: Awaited<ReturnType<typeof getPreviousSets>>) => void = () => {}
    vi.mocked(getPreviousSets)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ date: '2026-12-20', sets: [{ exerciseId: '2', type: 'reps', reps: 5, weight: 100 }] })
    const { rerender } = render(<PreviousSets exerciseId="1" onApply={vi.fn()} />)
    rerender(<PreviousSets exerciseId="2" onApply={vi.fn()} />)

    expect(await screen.findByText('前回（12/20）: 100kg×5回')).toBeInTheDocument()
    resolveOld({ date: '2026-11-01', sets: [{ exerciseId: '1', type: 'reps', reps: 20 }] })
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText(/20回/)).not.toBeInTheDocument()
    expect(screen.getByText('前回（12/20）: 100kg×5回')).toBeInTheDocument()
  })
})
