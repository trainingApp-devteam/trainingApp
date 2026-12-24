import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import RestAlertSettings from '../RestAlertSettings'
import { alertRestEnd, loadAlert } from '../restAlert'

const shown = vi.fn()
const vibrate = vi.fn()
function stubNotification(permission: string, answer = permission) {
  const Fake = Object.assign(vi.fn(function (title: string) { shown(title) }), { permission, requestPermission: vi.fn(async () => { Fake.permission = answer; return answer }) })
  vi.stubGlobal('Notification', Fake)
  return Fake
}

describe('rest end alerts', () => {
  beforeEach(() => {
    localStorage.clear()
    shown.mockClear()
    vibrate.mockClear()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (navigator as { vibrate?: unknown }).vibrate
  })

  test('vibrates by default and asks for permission only when notification is turned on', async () => {
    const Fake = stubNotification('default', 'granted')
    render(<RestAlertSettings />)
    await alertRestEnd()
    expect(vibrate).toHaveBeenCalled()
    expect(shown).not.toHaveBeenCalled()
    expect(Fake.requestPermission).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('checkbox', { name: '通知' }))
    expect(Fake.requestPermission).toHaveBeenCalledTimes(1)
    await alertRestEnd()
    expect(shown).toHaveBeenCalledWith('休憩終了')
  })

  test('can be turned off, and stays off when the permission is refused', async () => {
    stubNotification('default', 'denied')
    render(<RestAlertSettings />)
    await userEvent.click(screen.getByRole('checkbox', { name: '振動' }))
    await userEvent.click(screen.getByRole('checkbox', { name: '通知' }))
    expect(screen.getByRole('checkbox', { name: '通知' })).not.toBeChecked()
    expect(screen.getByRole('alert')).toHaveTextContent('許可されていません')
    expect(loadAlert('notify')).toBe(false)
    await alertRestEnd()
    expect(vibrate).not.toHaveBeenCalled()
    expect(shown).not.toHaveBeenCalled()
  })

  test('registers its own service worker and shows the notification through it', async () => {
    const Fake = stubNotification('granted')
    localStorage.setItem('trainingApp.restNotify', '1')
    const showNotification = vi.fn(async () => {})
    const register = vi.fn(async () => ({ active: {}, showNotification }))
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true })
    try {
      await alertRestEnd()
      expect(register).toHaveBeenCalledWith('/notify-sw.js', { scope: '/notify/' })
      expect(showNotification).toHaveBeenCalledWith('休憩終了', expect.objectContaining({ tag: 'rest-end', renotify: true }))
      // Android版Chromeで使えない new Notification() は呼ばない
      expect(Fake).not.toHaveBeenCalled()
    } finally {
      delete (navigator as { serviceWorker?: unknown }).serviceWorker
    }
  })

  test('does nothing on an unsupported browser', async () => {
    delete (navigator as { vibrate?: unknown }).vibrate
    render(<RestAlertSettings />)
    expect(screen.getByText('この端末では使えません')).toBeInTheDocument()
    await expect(alertRestEnd()).resolves.toBeUndefined()
  })
})
