import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { AuthProvider, useAuth } from '../AuthContext'
import { getCurrentAccount } from '../../api/auth'
import { notifyAuthChanged } from '../../api/authEvents'
import { ApiError } from '../../api/errors'

vi.mock('../../api/auth', () => ({ getCurrentAccount: vi.fn() }))

const member = { id: 1, username: 'taro', displayName: '太郎', role: 'USER' as const }

function Probe() {
  const { status, account } = useAuth()
  return <div>{status}:{account?.username ?? '-'}</div>
}

function renderProbe() {
  return render(<AuthProvider><Probe /></AuthProvider>)
}

describe('AuthProvider', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(getCurrentAccount).mockReset()
  })

  test('starts as loading, then reflects the server session', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(member)
    renderProbe()

    expect(screen.getByText('loading:-')).toBeInTheDocument()
    expect(await screen.findByText('authenticated:taro')).toBeInTheDocument()
  })

  test('becomes anonymous when there is no session', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new Error('unauthenticated'))
    renderProbe()

    expect(await screen.findByText('anonymous:-')).toBeInTheDocument()
  })

  test('applies a login immediately, without waiting for another server round trip', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new Error('unauthenticated'))
    renderProbe()
    await screen.findByText('anonymous:-')
    vi.mocked(getCurrentAccount).mockClear()

    act(() => { notifyAuthChanged(member) })

    expect(screen.getByText('authenticated:taro')).toBeInTheDocument()
    expect(getCurrentAccount).not.toHaveBeenCalled()
  })

  test('applies a logout immediately', async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(member)
    renderProbe()
    await screen.findByText('authenticated:taro')

    act(() => { notifyAuthChanged(null) })

    expect(screen.getByText('anonymous:-')).toBeInTheDocument()
  })

  test('re-checks the server when notified without an account', async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(new Error('unauthenticated'))
    renderProbe()
    await screen.findByText('anonymous:-')

    vi.mocked(getCurrentAccount).mockResolvedValue(member)
    await act(async () => { notifyAuthChanged() })

    expect(await screen.findByText('authenticated:taro')).toBeInTheDocument()
  })

  describe('when the server cannot answer (restarting after an update)', () => {
    afterEach(() => { vi.useRealTimers() })

    test.each([
      ['a network error', new TypeError('通信できません')],
      ['a 503 response', new ApiError('APIエラー (503)', 503)],
    ])('does not treat %s as logged out, and checks again', async (_, error) => {
      vi.useFakeTimers()
      vi.mocked(getCurrentAccount).mockRejectedValueOnce(error).mockResolvedValue(member)
      renderProbe()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(screen.getByText('unreachable:-')).toBeInTheDocument()

      await act(() => vi.advanceTimersByTimeAsync(3000))

      expect(screen.getByText('authenticated:taro')).toBeInTheDocument()
    })

    test('becomes anonymous once the server answers 401', async () => {
      vi.useFakeTimers()
      vi.mocked(getCurrentAccount)
        .mockRejectedValueOnce(new TypeError('通信できません'))
        .mockRejectedValue(new ApiError('ログインしてください。', 401))
      renderProbe()
      await act(() => vi.advanceTimersByTimeAsync(3000))

      expect(screen.getByText('anonymous:-')).toBeInTheDocument()
    })
  })
})
