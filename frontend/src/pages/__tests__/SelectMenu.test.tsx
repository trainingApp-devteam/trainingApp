import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import SelectMenu from '../SelectMenu'

vi.mock('../../api/routines', () => ({
  listRoutines: vi.fn(async () => [
    { id: 'm1', name: '胸の日', exercises: [{ exerciseId: 'e1', exerciseName: 'ベンチプレス', type: 'reps', reps: 8 }] },
  ]),
}))

function RecordProbe() {
  const location = useLocation()
  return <div>moved to {location.pathname}{location.search}</div>
}

describe('SelectMenu page', () => {
  test('starts recording with the chosen flow and has no ID copy button', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/record/select-menu?flow=step']}>
        <Routes>
          <Route path="/record/select-menu" element={<SelectMenu />} />
          <Route path="/record" element={<RecordProbe />} />
        </Routes>
      </MemoryRouter>,
    )

    const start = await screen.findByRole('button', { name: '記録開始' })
    expect(screen.queryByRole('button', { name: 'IDコピー' })).not.toBeInTheDocument()
    await user.click(start)

    expect(screen.getByText('moved to /record?menuId=m1&autoStart=1&flow=step')).toBeInTheDocument()
  })
})
