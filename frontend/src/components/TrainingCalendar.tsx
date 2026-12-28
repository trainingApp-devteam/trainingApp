import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listRecordPage, RecordItem } from '../api/records'
import { addDays, coversStreakAndWeek, monthWeeks, streakDays, weekDays } from '../utils/calendar'
import { localDateString } from '../utils/date'
import { currentWeekRange, formatShortDate } from '../utils/weeklySummary'
import { ui } from '../styles/ui'
import { StatTile } from './Layout'
import { RecordLinkCard } from './record/RecordSummaryView'

const pageSize = 100
const weekdayLabels = ['月', '火', '水', '木', '金', '土', '日']

type View = 'week' | 'month'

async function loadRange(from: string, to: string): Promise<RecordItem[]> {
  const items: RecordItem[] = []
  for (let page = 0; ; page++) {
    const result = await listRecordPage({ from, to }, page, pageSize)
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

function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }): JSX.Element {
  const options: Array<{ value: View; label: string }> = [{ value: 'week', label: '週' }, { value: 'month', label: '月' }]
  return (
    <div role="group" aria-label="表示期間" className="inline-flex overflow-hidden rounded-lg ring-1 ring-white/20">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={view === option.value}
          onClick={() => onChange(option.value)}
          className={`px-4 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-300 ${view === option.value ? 'bg-indigo-600 font-semibold text-white' : 'bg-white/5 text-gray-100 hover:bg-white/10'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

// 週・月のカレンダー。compact のとき（ホーム用）は日数の集計と前後の移動を出さず、マスを小さくする。
// 記録のある日は押せる（1件なら記録の詳細へ、複数件ならその日の一覧を下に出す）。/calendar へのリンクを添える
export default function TrainingCalendar({ compact = false, initialView = 'month' }: { compact?: boolean; initialView?: View }): JSX.Element {
  const [today] = useState(() => new Date())
  const todayString = localDateString(today)
  const [view, setView] = useState<View>(initialView)
  // 表示中の期間に含まれる日。月表示ではその月、週表示ではその日を含む週（月曜日始まり）を出す
  const [anchor, setAnchor] = useState(todayString)
  const [records, setRecords] = useState<RecordItem[] | null>(null)
  const [recent, setRecent] = useState<Set<string> | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const year = Number(anchor.slice(0, 4))
  const month = Number(anchor.slice(5, 7)) - 1
  const monthStart = localDateString(new Date(year, month, 1))
  const week = currentWeekRange(new Date(year, month, Number(anchor.slice(8))))
  const rows: Array<Array<string | null>> = view === 'month'
    ? monthWeeks(year, month)
    : [Array.from({ length: 7 }, (_, index) => addDays(week.from, index))]
  const from = view === 'month' ? monthStart : week.from
  const to = view === 'month' ? localDateString(new Date(year, month + 1, 0)) : week.to

  useEffect(() => {
    if (compact) return
    loadRecentDates(today).then(setRecent).catch((err) => setError(err.message || '失敗'))
  }, [today, compact])

  useEffect(() => {
    // 期間を続けて切り替えたときに、前の期間の応答を表示しない
    let active = true
    setRecords(null)
    setSelected(null)
    loadRange(from, to)
      .then((items) => { if (active) setRecords(items) })
      .catch((err) => { if (active) setError(err.message || '失敗') })
    return () => { active = false }
  }, [from, to])

  const move = (step: number) => {
    setError(null)
    setAnchor(view === 'month' ? localDateString(new Date(year, month + step, 1)) : addDays(week.from, step * 7))
  }

  const changeView = (next: View) => {
    if (next === view) return
    // 表示中の月が今月なら、週表示は今週にする
    if (next === 'week' && monthStart === localDateString(new Date(today.getFullYear(), today.getMonth(), 1))) setAnchor(todayString)
    setView(next)
  }

  const byDate = new Map<string, RecordItem[]>()
  records?.forEach((record) => byDate.set(record.date, [...(byDate.get(record.date) || []), record]))
  const selectedRecords = selected ? byDate.get(selected) || [] : []
  const periodLabel = view === 'month'
    ? `${year}年${month + 1}月`
    : `${week.from.slice(0, 4)}年${formatShortDate(week.from).replace(/\(.\)/, '')}〜${formatShortDate(week.to).replace(/\(.\)/, '')}`
  const unit = view === 'month' ? '月' : '週'
  const cellHeight = compact ? 'h-9 sm:h-10' : 'h-11 sm:h-14'
  const cell = `flex ${cellHeight} w-full flex-col items-center justify-center rounded-lg text-sm`
  const trained = 'bg-indigo-600 font-bold text-white'
  const trainedLink = `${trained} hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-300`

  const table = (
    <table className="w-full table-fixed border-separate border-spacing-1" aria-label={`${periodLabel}のカレンダー`}>
      <thead>
        <tr>{weekdayLabels.map((label) => <th key={label} scope="col" className="text-xs font-medium text-gray-300">{label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((date, column) => {
              if (!date) return <td key={column} />
              const day = Number(date.slice(8))
              const items = byDate.get(date)
              const current = date === todayString
              const ring = current ? ' ring-2 ring-amber-300' : ''
              const label = `${formatShortDate(date)}${current ? ' 今日' : ''}`
              return (
                <td key={column} className="p-0">
                  {!items ? (
                    <div data-date={date} className={`${cell} text-gray-300${ring}`}>{day}</div>
                  ) : items.length === 1 ? (
                    <Link to={`/history/${items[0].id}`} aria-label={`${label} の記録を見る`} className={`${cell} ${trainedLink}${ring}`}>{day}</Link>
                  ) : (
                    <button type="button" onClick={() => setSelected(date)} aria-expanded={selected === date} aria-label={`${label} の記録${items.length}件を表示`} className={`${cell} ${trainedLink}${ring}`}>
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
  )

  return (
    <>
      {!compact && (
        <dl className="mb-4 grid grid-cols-3 gap-2">
          {([
            [view === 'month' ? `${month + 1}月` : 'この週', records ? byDate.size : null, 'calendar-month-days'],
            ['今週', recent ? weekDays(recent, today) : null, 'calendar-week-days'],
            ['連続', recent ? streakDays(recent, todayString) : null, 'calendar-streak'],
          ] as const).map(([label, value, testId]) => (
            <StatTile key={testId} testId={testId} label={label} value={value === null ? '-' : String(value)} unit="日" />
          ))}
        </dl>
      )}

      <div className={`${ui.card} !p-3`}>
        {compact ? (
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-gray-100" aria-live="polite">{periodLabel}</h3>
            <ViewSwitch view={view} onChange={changeView} />
          </div>
        ) : (
          <>
            <div className="mb-3 flex justify-end">
              <ViewSwitch view={view} onChange={changeView} />
            </div>
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => move(-1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>前の{unit}</button>
              <h3 className="text-lg font-semibold text-gray-100" aria-live="polite">{periodLabel}</h3>
              <button type="button" onClick={() => move(1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>次の{unit}</button>
            </div>
          </>
        )}
        {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
        {!records && !error && <div role="status" className="mb-2 text-sm text-gray-300">読み込み中...</div>}
        {table}

        {compact && (
          <div className="mt-3 text-right">
            <Link to="/calendar" aria-label={`カレンダーを開く（${periodLabel}）`} className={`text-sm ${ui.link}`}>カレンダーを開く</Link>
          </div>
        )}
      </div>

      {selected && selectedRecords.length > 0 && (
        <section className="mt-4" aria-label={`${formatShortDate(selected)}の記録`}>
          <h4 className="mb-2 font-semibold text-gray-100">{formatShortDate(selected)}の記録</h4>
          <ul className="space-y-4">
            {selectedRecords.map((record) => <li key={record.id}><RecordLinkCard record={record} /></li>)}
          </ul>
        </section>
      )}
    </>
  )
}
