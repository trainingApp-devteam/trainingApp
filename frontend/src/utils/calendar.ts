import { localDateString } from './date'
import { currentWeekRange } from './weeklySummary'

function toDate(date: string): Date {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function addDays(date: string, days: number): string {
  const value = toDate(date)
  value.setDate(value.getDate() + days)
  return localDateString(value)
}

// month は0始まり。月曜日始まりの週に分け、月の外のマスはnull
export function monthWeeks(year: number, month: number): Array<Array<string | null>> {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7
  const length = new Date(year, month + 1, 0).getDate()
  const cells: Array<string | null> = Array(lead).fill(null)
  for (let day = 1; day <= length; day++) cells.push(localDateString(new Date(year, month, day)))
  while (cells.length % 7 !== 0) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7))
}

// 今日まで（今日の記録がまだ無ければ昨日まで）途切れずに続いている日数
export function streakDays(dates: Set<string>, today: string): number {
  let day = dates.has(today) ? today : addDays(today, -1)
  let count = 0
  while (dates.has(day)) {
    count++
    day = addDays(day, -1)
  }
  return count
}

// 今週（月曜日〜日曜日）にトレーニングした日数
export function weekDays(dates: Set<string>, today: Date = new Date()): number {
  const { from, to } = currentWeekRange(today)
  return [...dates].filter((date) => date >= from && date <= to).length
}

// 読み込んだ記録（新しい順）で、今週の日数と連続日数が確定したか
export function coversStreakAndWeek(dates: Set<string>, oldestLoaded: string, today: Date = new Date()): boolean {
  const todayString = localDateString(today)
  if (oldestLoaded >= currentWeekRange(today).from) return false
  const streak = streakDays(dates, todayString)
  const start = dates.has(todayString) ? todayString : addDays(todayString, -1)
  // 連続の最初の日の前日より古い記録まで読めていれば、途切れた位置が分かる
  return oldestLoaded < addDays(start, -streak)
}
