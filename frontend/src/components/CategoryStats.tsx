import React, { useEffect, useState } from 'react'
import { CategoryStat, getCategoryStats } from '../api/statistics'
import { localDateString } from '../utils/date'
import { ui } from '../styles/ui'
import { periodStart } from './PeriodSelect'

export type CategoryPeriod = 'thisMonth' | 'lastMonth' | 'threeMonths'

const PERIODS: Array<{ value: CategoryPeriod; label: string }> = [
  { value: 'thisMonth', label: '今月' },
  { value: 'lastMonth', label: '先月' },
  { value: 'threeMonths', label: '3か月' },
]

// 期間の開始日・終了日（ローカル日付）。今月・先月は暦の月の初日と末日、3か月は開始日だけを指定する
export function categoryPeriodRange(period: CategoryPeriod, now: Date = new Date()): { from: string | null; to: string | null } {
  const year = now.getFullYear()
  const month = now.getMonth()
  if (period === 'thisMonth') {
    return { from: localDateString(new Date(year, month, 1)), to: localDateString(new Date(year, month + 1, 0)) }
  }
  if (period === 'lastMonth') {
    return { from: localDateString(new Date(year, month - 1, 1)), to: localDateString(new Date(year, month, 0)) }
  }
  const start = periodStart('3m', now)
  return { from: start ? localDateString(start) : null, to: null }
}

// 部位（種目のカテゴリー）ごとのセット数とトレーニング量。バーの長さはセット数の比
export default function CategoryStats(): JSX.Element {
  const [period, setPeriod] = useState<CategoryPeriod>('thisMonth')
  const [stats, setStats] = useState<CategoryStat[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const { from, to } = categoryPeriodRange(period)
    setLoading(true)
    getCategoryStats(from, to)
      .then((result) => { if (!cancelled) { setStats(result); setError(null) } })
      .catch((e) => { if (!cancelled) { setStats(null); setError(e instanceof Error ? e.message : '部位別の集計を取得できませんでした') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [period])

  const maxSets = Math.max(1, ...(stats ?? []).map((stat) => stat.setCount))

  return (
    <section className={`${ui.card} !p-4`} aria-label="部位別">
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h3 className="text-lg font-semibold text-gray-100">部位別</h3>
        <div>
          <label htmlFor="category-period" className={ui.label}>集計期間</label>
          <select
            id="category-period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as CategoryPeriod)}
            className={ui.field}
          >
            {PERIODS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
      </div>
      <p className={`mb-4 ${ui.muted}`}>セット数の多い順。トレーニング量は重量と回数の両方を入力したセットの合計です。有酸素は時間（分）を表示します。</p>

      {error && <div role="alert" className={ui.error}>{error}</div>}
      {loading && <div className="text-gray-300">読み込み中...</div>}
      {!loading && !error && stats && stats.length === 0 && (
        <div className="rounded-lg bg-black/20 p-4 text-sm text-gray-300">この期間に部位別の記録はありません。期間を変えてください。</div>
      )}
      {!loading && stats && stats.length > 0 && (
        <ul className="space-y-2">
          {stats.map((stat) => <CategoryRow key={stat.category} stat={stat} maxSets={maxSets} />)}
        </ul>
      )}
    </section>
  )
}

function CategoryRow({ stat, maxSets }: { stat: CategoryStat; maxSets: number }): JSX.Element {
  // 時間で記録する部位（有酸素マシン・ストレッチ）は時間を出す
  const aerobic = stat.category === '有酸素' || stat.category === 'ストレッチ'
  const cells: Array<[string, string]> = aerobic
    ? [['セット数', formatNumber(stat.setCount)], ['時間(分)', formatNumber(stat.totalDurationSeconds / 60, 1)]]
    : [['セット数', formatNumber(stat.setCount)], ['トレーニング量(kg)', formatNumber(stat.volumeKg)], ['回数', formatNumber(stat.totalReps)]]

  return (
    <li className={`${ui.panel} !p-3`}>
      <div className="mb-1 font-semibold text-gray-100">{stat.category}</div>
      <div className="h-3 w-full rounded-full bg-black/30" aria-hidden="true">
        <div className="h-3 rounded-full bg-indigo-400" style={{ width: `${(stat.setCount / maxSets) * 100}%` }} />
      </div>
      <dl className={`mt-2 grid gap-2 text-sm ${aerobic ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {cells.map(([label, value]) => (
          <div key={label}>
            <dt className="text-gray-300">{label}</dt>
            <dd className="font-semibold text-gray-100">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

function formatNumber(value: number, maximumFractionDigits = 2): string {
  return value.toLocaleString('ja-JP', { maximumFractionDigits })
}
