import { RecordItem } from '../../api/records'
import { currentWeekRange, formatMonthDayWithWeekday, summarizeWeek } from '../weeklySummary'

const record = (id: string, date: string, kcal: Array<number | undefined>): RecordItem => ({
  id,
  date,
  exerciseId: '1',
  sets: kcal.map((value) => ({ exerciseId: '1', type: 'reps' as const, reps: 10, estimatedCaloriesKcal: value })),
})

describe('currentWeekRange', () => {
  test('starts the week on Monday and ends on Sunday', () => {
    // 2026-12-22 is a Tuesday
    expect(currentWeekRange(new Date(2026, 11, 22, 12))).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  })

  test('treats Sunday as the last day of the week, not the first', () => {
    expect(currentWeekRange(new Date(2026, 11, 27, 23, 59))).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  })

  test('starts a new week on Monday just after midnight local time', () => {
    // 00:30 on Monday in UTC+9 is still Sunday in UTC; the local date must win
    expect(currentWeekRange(new Date(2026, 11, 28, 0, 30))).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })

  test('crosses month and year boundaries', () => {
    expect(currentWeekRange(new Date(2027, 0, 1, 9))).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })
})

describe('summarizeWeek', () => {
  const today = new Date(2026, 11, 23, 8)

  test('counts sessions and adds up the estimated calories of this week only', () => {
    const summary = summarizeWeek([
      record('1', '2026-12-27', [30.4]),
      record('2', '2026-12-23', [12.25, 20]),
      record('3', '2026-12-21', [10]),
      record('4', '2026-12-20', [500]),
      record('5', '2026-12-28', [500]),
    ], today)

    expect(summary.sessionCount).toBe(3)
    expect(summary.estimatedCaloriesKcal).toBe(73)
    expect(summary.hasUnestimatedSets).toBe(false)
  })

  test('counts two records on the same day as two sessions', () => {
    expect(summarizeWeek([record('1', '2026-12-22', [5]), record('2', '2026-12-22', [5])], today).sessionCount).toBe(2)
  })

  test('leaves out sets without an estimate and says so', () => {
    const summary = summarizeWeek([record('1', '2026-12-22', [40, undefined])], today)
    expect(summary.estimatedCaloriesKcal).toBe(40)
    expect(summary.hasUnestimatedSets).toBe(true)
  })

  test('has no calorie total when no set of this week has an estimate', () => {
    const summary = summarizeWeek([record('1', '2026-12-22', [undefined])], today)
    expect(summary.sessionCount).toBe(1)
    expect(summary.estimatedCaloriesKcal).toBeNull()
  })

  test('is zero sessions with no calorie total when nothing was recorded this week', () => {
    expect(summarizeWeek([], today)).toEqual({
      from: '2026-12-21', to: '2026-12-27', sessionCount: 0, estimatedCaloriesKcal: null, hasUnestimatedSets: false,
    })
  })
})

describe('formatMonthDayWithWeekday', () => {
  test('shows month, day and the Japanese weekday', () => {
    expect(formatMonthDayWithWeekday('2026-12-21')).toBe('12/21（月）')
    expect(formatMonthDayWithWeekday('2027-01-03')).toBe('1/3（日）')
  })
})
