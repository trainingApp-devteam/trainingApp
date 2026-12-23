import { RecordItem } from '../api/records'
import { localDateString } from './date'

export type WeeklySummary = {
  // 今週の月曜日と日曜日（'YYYY-MM-DD'、端末のローカル日付）
  from: string
  to: string
  // 今週の記録（セッション）の数。同じ日に2回記録した場合は2回と数える
  sessionCount: number
  // 推定済みセットの消費カロリーの合計（kcal、整数に丸める）。推定済みのセットが1つもなければnull
  estimatedCaloriesKcal: number | null
  // 推定できていないセット（体重未登録・推定対象外など）を含むか
  hasUnestimatedSets: boolean
}

// 週は月曜日始まり。日付はUTCではなく端末のローカル日付で扱う
export function currentWeekRange(today: Date = new Date()): { from: string; to: string } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const daysSinceMonday = (start.getDay() + 6) % 7
  start.setDate(start.getDate() - daysSinceMonday)
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
  return { from: localDateString(start), to: localDateString(end) }
}

export function summarizeWeek(records: RecordItem[], today: Date = new Date()): WeeklySummary {
  const { from, to } = currentWeekRange(today)
  const thisWeek = records.filter((record) => record.date >= from && record.date <= to)
  const sets = thisWeek.flatMap((record) => record.sets)
  const estimated = sets.filter((set) => typeof set.estimatedCaloriesKcal === 'number' && Number.isFinite(set.estimatedCaloriesKcal))
  const total = estimated.reduce((sum, set) => sum + (set.estimatedCaloriesKcal as number), 0)
  return {
    from,
    to,
    sessionCount: thisWeek.length,
    estimatedCaloriesKcal: estimated.length === 0 ? null : Math.round(total),
    hasUnestimatedSets: estimated.length < sets.length,
  }
}

const weekdays = ['日', '月', '火', '水', '木', '金', '土']

// 'YYYY-MM-DD' を「12/21（月）」の形にする
export function formatMonthDayWithWeekday(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const local = new Date(year, month - 1, day)
  return `${month}/${day}（${weekdays[local.getDay()]}）`
}

// 'YYYY-MM-DD' を「12/21(月)」の形にする（一覧用の短い表記）
export function formatShortDate(date: string): string {
  return formatMonthDayWithWeekday(date).replace('（', '(').replace('）', ')')
}
