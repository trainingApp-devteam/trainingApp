import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import RecordEntry from '../RecordEntry'

vi.mock('../Record', () => ({ default: () => <p>記録画面</p> }))

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Link to="/record">記録タブ</Link>
      <Routes><Route path="/record" element={<RecordEntry />} /></Routes>
    </MemoryRouter>,
  )
}

describe('RecordEntry', () => {
  test('shows the way-to-record choices from the 記録 tab', () => {
    renderAt('/record')

    expect(screen.getByRole('heading', { name: '記録方法を選択' })).toBeInTheDocument()
    expect(screen.queryByText('記録画面')).not.toBeInTheDocument()
  })

  test('keeps the record screen when the tab is pressed again', async () => {
    renderAt('/record?mode=create')
    expect(screen.getByText('記録画面')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('link', { name: '記録タブ' }))

    expect(screen.getByText('記録画面')).toBeInTheDocument()
  })
})
