import React, { useEffect, useState } from 'react'
import { getStepStatistics, StepStatistics } from '../api/statistics'
import ChartTabs from './ChartTabs'
import LineChart from './LineChart'
import PeriodSelect, { Period, periodStart } from './PeriodSelect'
import { localDateString } from '../utils/date'
import { useHealthSyncCount } from '../utils/healthSync'
import { ui } from '../styles/ui'

// 取り込める最大の期間（APIの上限は366日）
const MAX_DAYS = 365

function rangeFor(period: Period, now: Date = new Date()): { from: string; to: string } {
  const start = periodStart(period, now) ?? new Date(now.getFullYear(), now.getMonth(), now.getDate() - MAX_DAYS)
  return { from: localDateString(start), to: localDateString(now) }
}

// 歩数の推移（Google Healthから取り込んだ歩数と、消費カロリーの目安）。歩数を取り込んでいない人には表示しない
export default function StepsTrend({ onAvailableChange }: { onAvailableChange?: (available: boolean) => void }): JSX.Element | null {
  const [period, setPeriod] = useState<Period>('1m')
  const [data, setData] = useState<StepStatistics | null>(null)
  const [everHadSteps, setEverHadSteps] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const synced = useHealthSyncCount()

  useEffect(() => {
    let cancelled = false
    const { from, to } = rangeFor(period)
    setLoading(true)
    getStepStatistics(from, to)
      .then((result) => {
        if (cancelled) return
        setData(result)
        if (result.days.length > 0) setEverHadSteps(true)
        setError(null)
      })
      .catch((e) => { if (!cancelled) { setData(null); setError(e instanceof Error ? e.message : '歩数を取得できませんでした') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [period, synced])

  // 一度も歩数が見つからず、エラーもないときは、何も出さない（連携していない人の画面を散らかさない）
  const hidden = !everHadSteps && !error && (loading || (data !== null && data.days.length === 0))
  useEffect(() => { onAvailableChange?.(!hidden) }, [hidden, onAvailableChange])
  if (hidden) return null

  const steps = (data?.days ?? []).map((day) => ({ x: day.date, y: day.steps }))
  const kcal = (data?.days ?? []).flatMap((day) => (day.estimatedCaloriesKcal === null ? [] : [{ x: day.date, y: day.estimatedCaloriesKcal }]))

  return (
    <section className={`${ui.card} !p-4`} aria-label="歩数の推移">
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="text-lg font-semibold text-gray-100">歩数の推移</h3>
        <PeriodSelect value={period} onChange={setPeriod} label="歩数の期間" />
      </div>
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {loading && <div className="text-gray-300">読み込み中...</div>}
      {!loading && data && data.days.length === 0 && (
        <div className="rounded-lg bg-black/20 p-4 text-sm text-gray-300">この期間の歩数はありません。期間を広げてください。</div>
      )}
      {!loading && data && data.days.length > 0 && (
        <div className="space-y-3">
          <p className={ui.muted} data-testid="steps-total">
            合計 {data.totalSteps.toLocaleString('ja-JP')}歩
            {data.totalCaloriesKcal !== null && `・約 ${Math.round(data.totalCaloriesKcal).toLocaleString('ja-JP')} kcal`}
            {period === 'all' && '（最大1年分）'}
          </p>
          <ChartTabs
            idPrefix="steps-chart"
            label="歩数のグラフの項目"
            items={[
              { value: 'steps', label: '歩数', chart: <LineChart title="歩数" unit="歩" digits={0} points={steps} /> },
              ...(kcal.length > 0 ? [{ value: 'kcal', label: 'kcal', chart: <LineChart title="歩数の消費カロリー（目安）" unit="kcal" digits={0} points={kcal} /> }] : []),
            ]}
          />
          {kcal.length === 0 && (
            <p className={ui.muted}>体重の測定がないため、消費カロリーは計算できません。身体測定で体重を登録してください。</p>
          )}
        </div>
      )}
    </section>
  )
}
