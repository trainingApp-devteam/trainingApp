import { act, renderHook } from '@testing-library/react'
import { useRestTimer } from '../useRestTimer'

describe('useRestTimer', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  test('counts down from the given seconds and calls onFinish once at zero', () => {
    const onFinish = vi.fn()
    const { result } = renderHook(() => useRestTimer(onFinish))
    expect(result.current.remaining).toBeNull()

    act(() => result.current.start(60))
    expect(result.current.remaining).toBe(60)
    expect(result.current.isResting).toBe(true)

    act(() => { vi.advanceTimersByTime(30_000) })
    expect(result.current.remaining).toBe(30)

    act(() => { vi.advanceTimersByTime(30_000) })
    expect(result.current.remaining).toBe(0)
    expect(result.current.isResting).toBe(false)
    expect(onFinish).toHaveBeenCalledTimes(1)

    act(() => { vi.advanceTimersByTime(5_000) })
    expect(onFinish).toHaveBeenCalledTimes(1)
  })

  test('follows the real elapsed time even when ticks are delayed', () => {
    const onFinish = vi.fn()
    const { result } = renderHook(() => useRestTimer(onFinish))
    act(() => result.current.start(60))
    // バックグラウンドでタイマーが間引かれた状況: 時計だけ進み、次の1回の呼び出しで追いつく
    act(() => { vi.setSystemTime(Date.now() + 45_000); vi.advanceTimersByTime(250) })
    expect(result.current.remaining).toBe(15)
  })

  test('extends a running rest, and clear stops it without calling onFinish', () => {
    const onFinish = vi.fn()
    const { result } = renderHook(() => useRestTimer(onFinish))
    act(() => result.current.start(30))
    act(() => { vi.advanceTimersByTime(10_000) })
    act(() => result.current.extend(15))
    expect(result.current.remaining).toBe(35)
    act(() => { vi.advanceTimersByTime(34_000) })
    expect(result.current.remaining).toBe(1)
    expect(onFinish).not.toHaveBeenCalled()

    act(() => result.current.clear())
    expect(result.current.remaining).toBeNull()
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(onFinish).not.toHaveBeenCalled()
  })

  test('does not rest when started with zero seconds', () => {
    const onFinish = vi.fn()
    const { result } = renderHook(() => useRestTimer(onFinish))
    act(() => result.current.start(0))
    expect(result.current.remaining).toBeNull()
    expect(result.current.isResting).toBe(false)
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(onFinish).not.toHaveBeenCalled()
  })
})
