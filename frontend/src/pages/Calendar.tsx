import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listRecordPage, RecordItem } from '../api/records'
import { coversStreakAndWeek, monthWeeks, streakDays, weekDays } from '../utils/calendar'
import { localDateString } from '../utils/date'
import { summarizeRecord } from '../utils/recordSummary'
import { formatShortDate } from '../utils/weeklySummary'
import { ui } from '../styles/ui'

const pageSize = 100
const weekdayLabels = ['月', '火', '水', '木', '金', '土', '日']

async function loadMonth(year: number, month: number): Promise<RecordItem[]> {
  const filter = { from: localDateString(new Date(year, month, 1)), to: localDateString(new Date(year, month + 1, 0)) }
  const items: RecordItem[] = []
  for (let page = 0; ; page++) {
    const result = await listRecordPage(filter, page, pageSize)
    items.push(...result.items)
    if (page + 1 >= result.totalPages) return items
  }
}

// 今週の日数と連続日数が確定するところまで、新しい順に読む
async function loadRecentDates(today: Date): Promise<Set<string>> {
  const dates = new Set<string>()
  for (let page = 0; ; page++) {
    const result = await listRecordPage({}, page, pageSize)
    result.items.forEach((item) => dates.add(item.date))
    const oldest = result.items[result.items.length - 1]?.date
    if (!oldest || page + 1 >= result.totalPages || coversStreakAndWeek(dates, oldest, today)) return dates
  }
}

function Stat({ label, value, testId }: { label: string; value: number | null; testId: string }): JSX.Element {
  return (
    <div className="rounded-2xl bg-white/5 px-2 py-3 ring-1 ring-white/10 sm:p-4" data-testid={testId}>
      <div className="text-xs font-medium text-gray-300 sm:text-sm">{label}</div>
      <div className="mt-1 text-2xl font-bold text-white sm:text-4xl">
        {value ?? '-'}<span className="ml-1 text-sm font-medium text-gray-300">日</span>
      </div>
    </div>
  )
}

export default function Calendar(): JSX.Element {
  const [today] = useState(() => new Date())
  const [shown, setShown] = useState(() => ({ year: today.getFullYear(), month: today.getMonth() }))
  const [records, setRecords] = useState<RecordItem[] | null>(null)
  const [recent, setRecent] = useState<Set<string> | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadRecentDates(today).then(setRecent).catch((err) => setError(err.message || '失敗'))
  }, [today])

  useEffect(() => {
    // 月を続けて切り替えたときに、前の月の応答を表示しない
    let active = true
    setRecords(null)
    setSelected(null)
    loadMonth(shown.year, shown.month)
      .then((items) => { if (active) setRecords(items) })
      .catch((err) => { if (active) setError(err.message || '失敗') })
    return () => { active = false }
  }, [shown])

  const move = (step: number) => {
    const next = new Date(shown.year, shown.month + step, 1)
    setError(null)
    setShown({ year: next.getFullYear(), month: next.getMonth() })
  }

  const byDate = new Map<string, RecordItem[]>()
  records?.forEach((record) => byDate.set(record.date, [...(byDate.get(record.date) || []), record]))
  const todayString = localDateString(today)
  const selectedRecords = selected ? byDate.get(selected) || [] : []
  const cell = 'flex h-11 w-full flex-col items-center justify-center rounded-lg text-sm sm:h-14'
  const trained = 'bg-indigo-600 font-bold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-300'

  return (
    <div className="container mx-auto max-w-2xl px-4 py-6">
      <h2 className="mb-4 text-2xl font-semibold">カレンダー</h2>
      <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-4">
        <Stat label={`${shown.month + 1}月`} value={records ? byDate.size : null} testId="calendar-month-days" />
        <Stat label="今週" value={recent ? weekDays(recent, today) : null} testId="calendar-week-days" />
        <Stat label="連続" value={recent ? streakDays(recent, todayString) : null} testId="calendar-streak" />
      </div>

      <div className="rounded-2xl bg-white/5 p-3 ring-1 ring-white/10 sm:p-6">
        <div className="mb-3 flex items-center justify-between">
          <button type="button" onClick={() => move(-1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>前の月</button>
          <h3 className="text-lg font-semibold text-gray-100" aria-live="polite">{shown.year}年{shown.month + 1}月</h3>
          <button type="button" onClick={() => move(1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>次の月</button>
        </div>
        {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
        {!records && !error && <div role="status" className="mb-2 text-sm text-gray-300">読み込み中...</div>}
        <table className="w-full table-fixed border-separate border-spacing-1" aria-label={`${shown.year}年${shown.month + 1}月のカレンダー`}>
          <thead>
            <tr>{weekdayLabels.map((label) => <th key={label} scope="col" className="text-xs font-medium text-gray-300">{label}</th>)}</tr>
          </thead>
          <tbody>
            {monthWeeks(shown.year, shown.month).map((week, index) => (
              <tr key={index}>
                {week.map((date, column) => {
                  if (!date) return <td key={column} />
                  const day = Number(date.slice(8))
                  const items = byDate.get(date)
                  const current = date === todayString
                  const ring = current ? ' ring-2 ring-amber-300' : ''
                  const label = `${formatShortDate(date)}${current ? ' 今日' : ''}`
                  return (
                    <td key={column} className="p-0">
                      {!items ? (
                        <div className={`${cell} text-gray-300${ring}`}>{day}</div>
                      ) : items.length === 1 ? (
                        <Link to={`/history/${items[0].id}`} aria-label={`${label} の記録を見る`} className={`${cell} ${trained}${ring}`}>{day}</Link>
                      ) : (
                        <button type="button" onClick={() => setSelected(date)} aria-expanded={selected === date} aria-label={`${label} の記録${items.length}件を表示`} className={`${cell} ${trained}${ring}`}>
                          {day}<span className="text-[0.65rem] leading-none">{items.length}件</span>
                        </button>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {selected && selectedRecords.length > 0 && (
          <section className="mt-4" aria-label={`${formatShortDate(selected)}の記録`}>
            <h4 className="mb-2 font-semibold text-gray-100">{formatShortDate(selected)}の記録</h4>
            <ul className="space-y-2">
              {selectedRecords.map((record) => {
                const summary = summarizeRecord(record)
                return (
                  <li key={record.id}>
                    <Link to={`/history/${record.id}`} className="block rounded-lg bg-black/20 p-3 text-gray-100 hover:bg-white/10">
                      {summary.groups.join('・')}　{summary.exerciseCount}種目・{summary.setCount}セット
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
