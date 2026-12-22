import { DEFAULT_REST_SECONDS, formatRestTime, loadRestSeconds, restOptionLabel, saveRestSeconds } from '../recordUtils'

describe('rest timer helpers', () => {
  beforeEach(() => { localStorage.clear() })

  test('formats the remaining rest as minutes and seconds', () => {
    expect(formatRestTime(60)).toBe('1:00')
    expect(formatRestTime(65)).toBe('1:05')
    expect(formatRestTime(9)).toBe('0:09')
    expect(formatRestTime(-3)).toBe('0:00')
  })

  test('labels the rest options in Japanese', () => {
    expect(restOptionLabel(0)).toBe('なし')
    expect(restOptionLabel(45)).toBe('45秒')
    expect(restOptionLabel(60)).toBe('1分')
    expect(restOptionLabel(90)).toBe('1分30秒')
  })

  test('remembers the chosen rest, and falls back to 60 seconds for missing or unknown values', () => {
    expect(loadRestSeconds()).toBe(DEFAULT_REST_SECONDS)
    expect(DEFAULT_REST_SECONDS).toBe(60)
    saveRestSeconds(90)
    expect(loadRestSeconds()).toBe(90)
    saveRestSeconds(0)
    expect(loadRestSeconds()).toBe(0)
    localStorage.setItem('trainingApp.restSeconds', '77')
    expect(loadRestSeconds()).toBe(DEFAULT_REST_SECONDS)
    localStorage.setItem('trainingApp.restSeconds', '')
    expect(loadRestSeconds()).toBe(DEFAULT_REST_SECONDS)
  })
})
