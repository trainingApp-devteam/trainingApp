import { coversStreakAndWeek, monthWeeks, streakDays, weekDays } from '../calendar'

describe('calendar utilities', () => {
  test('lays out a month in weeks starting on Monday', () => {
    const weeks = monthWeeks(2026, 11)
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weeks[weeks.length - 1]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null])
  })

  test('counts the streak up to today, or up to yesterday when today has no record', () => {
    const dates = new Set(['2026-12-31', '2027-01-01', '2027-01-02'])
    expect(streakDays(dates, '2027-01-02')).toBe(3)
    expect(streakDays(dates, '2027-01-03')).toBe(3)
    expect(streakDays(dates, '2027-01-04')).toBe(0)
  })

  test('counts the training days of this week only', () => {
    expect(weekDays(new Set(['2026-12-20', '2026-12-21', '2026-12-23']), new Date(2026, 11, 23))).toBe(2)
  })

  test('knows whether older pages are still needed', () => {
    const today = new Date(2026, 11, 23)
    // 読み込んだ中で最も古い日まで連続している間は、さらに読む
    expect(coversStreakAndWeek(new Set(['2026-12-21', '2026-12-22', '2026-12-23']), '2026-12-21', today)).toBe(false)
    expect(coversStreakAndWeek(new Set(['2026-12-23', '2026-12-10']), '2026-12-10', today)).toBe(true)
  })
})
