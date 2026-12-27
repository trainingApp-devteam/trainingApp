import { beforeEach, describe, expect, test, vi } from 'vitest'

// 端末で新しい版が待っている状態を作る
function fakeServiceWorker() {
  const waiting = { postMessage: vi.fn() }
  const registration = Object.assign(new EventTarget(), { waiting: null as typeof waiting | null, installing: null, update: vi.fn() })
  const container = Object.assign(new EventTarget(), { controller: {}, register: vi.fn(async () => registration) })
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
  return { waiting, registration }
}

describe('registerServiceWorker', () => {
  beforeEach(() => vi.resetModules())

  test('switches to the new version when the page has not been used yet', async () => {
    const { waiting, registration } = fakeServiceWorker()
    registration.waiting = waiting
    const { registerServiceWorker } = await import('../register')
    await registerServiceWorker()
    expect(waiting.postMessage).toHaveBeenCalledWith('SKIP_WAITING')
  })

  test('only announces the new version after the user has touched the page', async () => {
    const { waiting, registration } = fakeServiceWorker()
    const { registerServiceWorker, hasUpdate } = await import('../register')
    const done = registerServiceWorker()
    window.dispatchEvent(new Event('pointerdown'))
    registration.waiting = waiting
    await done
    expect(hasUpdate()).toBe(true)
    expect(waiting.postMessage).not.toHaveBeenCalled()
  })
})
