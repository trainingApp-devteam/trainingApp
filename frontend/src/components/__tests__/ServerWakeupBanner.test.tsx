import React from 'react'
import { act, render, screen } from '@testing-library/react'
import ServerWakeupBanner from '../ServerWakeupBanner'
import { apiRequest, WAKEUP_DELAY_MS } from '../../api/client'

const MESSAGE = 'サーバーを起動しています。最大1分ほどかかります。'

// 返事を後から渡せる fetch の応答（サーバーが起動中のあいだ返らない状態を作る）
function pendingResponse() {
  let respond!: (response: Response) => void
  const promise = new Promise<Response>((resolve) => { respond = resolve })
  return {
    promise,
    reply: () => respond(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })),
  }
}

describe('ServerWakeupBanner', () => {
  beforeEach(() => {
    // 応答の読み取りは本物のタイマーのまま、待ち時間だけ進める
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('shows the notice after 3 seconds without a reply, and hides it when the reply arrives', async () => {
    const response = pendingResponse()
    vi.stubGlobal('fetch', vi.fn(() => response.promise))
    render(<ServerWakeupBanner />)

    const request = apiRequest('/exercises')
    act(() => { vi.advanceTimersByTime(WAKEUP_DELAY_MS - 1) })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getByRole('status')).toHaveTextContent(MESSAGE)

    await act(async () => {
      response.reply()
      await request
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('does not show the notice when the reply comes back quickly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })))
    render(<ServerWakeupBanner />)

    await apiRequest('/exercises')
    act(() => { vi.advanceTimersByTime(10000) })

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('keeps the notice until every concurrent request has finished', async () => {
    const first = pendingResponse()
    const second = pendingResponse()
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise))
    render(<ServerWakeupBanner />)

    const firstRequest = apiRequest('/exercises')
    const secondRequest = apiRequest('/menu')
    act(() => { vi.advanceTimersByTime(WAKEUP_DELAY_MS) })
    expect(screen.getByRole('status')).toHaveTextContent(MESSAGE)

    await act(async () => {
      first.reply()
      await firstRequest
    })
    expect(screen.getByRole('status')).toHaveTextContent(MESSAGE)

    await act(async () => {
      second.reply()
      await secondRequest
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
