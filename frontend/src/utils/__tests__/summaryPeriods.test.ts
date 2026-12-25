import { summaryRanges, weightChangeInRange } from '../summaryPeriods'

// 2026-12-23 は水曜日
const today = new Date(2026, 11, 23, 12, 0)

describe('summaryRanges', () => {
  test('this week is Monday to Sunday and is compared with the whole previous week', () => {
    const { current, previous } = summaryRanges('thisWeek', today)
    expect(current).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(previous).toEqual({ from: '2026-12-14', to: '2026-12-20' })
  })

  test('last week is compared with the week before it', () => {
    const { current, previous } = summaryRanges('lastWeek', today)
    expect(current).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(previous).toEqual({ from: '2026-12-07', to: '2026-12-13' })
  })

  test('on a Sunday the week still starts on the Monday before', () => {
    expect(summaryRanges('thisWeek', new Date(2026, 11, 27)).current).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(summaryRanges('thisWeek', new Date(2026, 11, 21)).current).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  })

  test('this month is the calendar month and is compared with the previous calendar month', () => {
    const { current, previous } = summaryRanges('thisMonth', today)
    expect(current).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(previous).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })

  test('last month crosses the year boundary and handles a short February', () => {
    expect(summaryRanges('lastMonth', new Date(2027, 0, 15)).current).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(summaryRanges('lastMonth', new Date(2027, 0, 15)).previous).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(summaryRanges('thisMonth', new Date(2027, 2, 10)).previous).toEqual({ from: '2027-02-01', to: '2027-02-28' })
  })

  test('a week can cross the month and the year', () => {
    // 2027-01-01 は金曜日。その週は 2026-12-28 〜 2027-01-03
    expect(summaryRanges('thisWeek', new Date(2027, 0, 1)).current).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })
})

describe('weightChangeInRange', () => {
  const range = { from: '2026-12-21', to: '2026-12-27' }
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString()

  test('is the difference between the first and the last measurement in the period', () => {
    const change = weightChangeInRange([
      { x: at(20, 23), y: 80 },
      { x: at(22, 7), y: 70.4 },
      { x: at(25, 7), y: 70.0 },
      { x: at(27, 22), y: 69.5 },
      { x: at(28, 0), y: 65 },
    ], range)
    expect(change).toEqual({ startKg: 70.4, endKg: 69.5, changeKg: -0.9 })
  })

  test('uses the local date of the period boundaries, including the first and the last day', () => {
    const change = weightChangeInRange([{ x: at(21, 0), y: 70 }, { x: at(27, 23), y: 71 }], range)
    expect(change?.changeKg).toBe(1)
  })

  test('is null with fewer than two measurements in the period', () => {
    expect(weightChangeInRange([], range)).toBeNull()
    expect(weightChangeInRange([{ x: at(22, 7), y: 70 }, { x: at(30, 7), y: 71 }], range)).toBeNull()
  })

  test('does not depend on the order of the points', () => {
    const change = weightChangeInRange([{ x: at(25, 7), y: 69 }, { x: at(22, 7), y: 70 }], range)
    expect(change).toEqual({ startKg: 70, endKg: 69, changeKg: -1 })
  })
})
