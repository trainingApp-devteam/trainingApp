import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import BottomTabBar from '../BottomTabBar'
import Header from '../Header'
import { AuthProvider } from '../../auth/AuthContext'
import { getCurrentAccount } from '../../api/auth'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'

vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn(), logout: vi.fn() }))

const member = { id: 2, username: 'taro', displayName: '太郎', role: 'USER' as const }

function renderBar(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Header />
        <BottomTabBar />
      </AuthProvider>
    </MemoryRouter>,
  )
}

describe('BottomTabBar', () => {
  beforeEach(() => {
    vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(member)
  })

  test('has the main pages for the smartphone width only', async () => {
    renderBar()
    const nav = await screen.findByRole('navigation', { name: 'タブメニュー' })
    expect(nav).toHaveClass('sm:hidden')
    expect(within(nav).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['ホーム', '/'], ['記録', '/record'], ['履歴', '/history'], ['推移', '/progress'],
    ])
  })

  test('marks the current page, and the record flow counts as the record tab', async () => {
    renderBar('/record/select')
    const nav = await screen.findByRole('navigation', { name: 'タブメニュー' })
    expect(within(nav).getByRole('link', { name: '記録' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'ホーム' })).not.toHaveAttribute('aria-current')
  })

  test('is not shown to a user who is not logged in', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new Error('unauthenticated'))
    renderBar()
    await screen.findByRole('link', { name: 'ログイン' })
    expect(screen.queryByRole('navigation', { name: 'タブメニュー' })).not.toBeInTheDocument()
  })

  test('leaves the pages that are not tabs to the hamburger menu on the smartphone width', async () => {
    renderBar()
    await screen.findByRole('navigation', { name: 'タブメニュー' })
    await userEvent.click(screen.getByRole('button', { name: 'メニュー' }))
    const menu = screen.getByRole('navigation', { name: 'メインメニュー' })
    const hiddenOnPhone = within(menu).getAllByRole('link').filter((link) => link.closest('li')?.classList.contains('hidden'))
    expect(hiddenOnPhone.map((link) => link.textContent)).toEqual(['記録', '履歴', '推移'])
  })
})
