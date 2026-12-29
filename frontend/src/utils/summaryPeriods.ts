import { localDateString } from './date'

export type SummaryPeriod = 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | '1y' | 'all'

// label は選んだ期間の名前、previousLabel は比べる直前の期間の名前（「先週比」などに使う。比べる期間がなければ null）
export const SUMMARY_PERIODS: Array<{ value: SummaryPeriod; label: string; previousLabel: string | null }> = [
  { value: 'thisWeek', label: '今週', previousLabel: '先週' },
  { value: 'lastWeek', label: '先週', previousLabel: '先々週' },
  { value: 'thisMonth', label: '今月', previousLabel: '先月' },
  { value: 'lastMonth', label: '先月', previousLabel: '先々月' },
  { value: '1y', label: '1年', previousLabel: '前の1年' },
  { value: 'all', label: '全期間', previousLabel: null },
]

// 開始日・終了日（両端を含む。'YYYY-MM-DD'、端末のローカル日付）
export type DateRange = { from: string; to: string }

// まとめる期間。全期間は開始日がない（null）
export type SummaryRange = { from: string | null; to: string }

function range(start: Date, end: Date): DateRange {
  return { from: localDateString(start), to: localDateString(end) }
}

// 選んだ期間と、その直前の同じ種類の期間（今週なら先週）を返す。週は月曜日始まり、月は暦の月。
// 直前の期間は、選んだ期間がまだ途中でも、全体（先週は月曜〜日曜）を使う。
// 1年は今日までの1年間（APIの上限の366日を超えないように、1年前の翌日から）。全期間は今日まですべてで、比べる期間はない
export function summaryRanges(period: SummaryPeriod, today: Date = new Date()): { current: SummaryRange; previous: DateRange | null } {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (period === 'all') return { current: { from: null, to: localDateString(day) }, previous: null }
  if (period === '1y') {
    const yearsBefore = (years: number, offset: number): Date => new Date(day.getFullYear() - years, day.getMonth(), day.getDate() + offset)
    return {
      current: range(yearsBefore(1, 1), day),
      previous: range(yearsBefore(2, 1), yearsBefore(1, 0)),
    }
  }
  if (period === 'thisWeek' || period === 'lastWeek') {
    const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7) - (period === 'lastWeek' ? 7 : 0))
    return {
      current: range(monday, new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)),
      previous: range(
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7),
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 1),
      ),
    }
  }
  const monthStart = new Date(day.getFullYear(), day.getMonth() - (period === 'lastMonth' ? 1 : 0), 1)
  return {
    current: range(monthStart, new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0)),
    previous: range(
      new Date(monthStart.getFullYear(), monthStart.getMonth() - 1, 1),
      new Date(monthStart.getFullYear(), monthStart.getMonth(), 0),
    ),
  }
}

export type WeightChange = { startKg: number; endKg: number; changeKg: number }

// 期間（ローカル日付の0時から、終了日の翌日の0時まで）の体重の変化。期間の最初と最後の測定の差で、測定が2回未満ならnull。
// points の x は測定日時（ISO）、y は体重。開始日がない（全期間）ときは、終了日までのすべての測定を使う
export function weightChangeInRange(points: Array<{ x: string; y: number }>, dateRange: SummaryRange): WeightChange | null {
  const [ty, tm, td] = dateRange.to.split('-').map(Number)
  const [fy, fm, fd] = (dateRange.from ?? '').split('-').map(Number)
  const start = dateRange.from === null ? -Infinity : new Date(fy, fm - 1, fd).getTime()
  const endExclusive = new Date(ty, tm - 1, td + 1).getTime()
  const inRange = points
    .filter((point) => {
      const time = Date.parse(point.x)
      return time >= start && time < endExclusive
    })
    .sort((a, b) => Date.parse(a.x) - Date.parse(b.x))
  if (inRange.length < 2) return null
  const startKg = inRange[0].y
  const endKg = inRange[inRange.length - 1].y
  return { startKg, endKg, changeKg: Math.round((endKg - startKg) * 10) / 10 }
}
