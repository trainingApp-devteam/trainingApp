import React, { useEffect, useState } from 'react'
import { getPeriodSummary, PeriodSummary as Summary } from '../api/statistics'
import { listMeasurementHistory } from '../api/bodyMeasurements'
import { SUMMARY_PERIODS, SummaryPeriod, summaryRanges, weightChangeInRange, WeightChange } from '../utils/summaryPeriods'
import { ui } from '../styles/ui'
import { useHealthSyncCount } from '../utils/healthSync'

type Loaded = { current: Summary; previous: Summary; weight: WeightChange | null }

// 直前の期間との差。増減がなければ「同じ」。符号と矢印で示し、色だけに頼らない
function difference(current: number | null, previous: number | null, previousLabel: string, unit: string, digits = 0): string {
  if (current === null || previous === null) return `${previousLabel}との比較はありません`
  const diff = Math.round((current - previous) * 10 ** digits) / 10 ** digits
  if (diff === 0) return `${previousLabel}と同じ`
  const text = Math.abs(diff).toLocaleString('ja-JP', { maximumFractionDigits: digits })
  return `${previousLabel}比 ${diff > 0 ? '▲ +' : '▼ -'}${text}${unit}`
}

function Metric({ label, value, comparison }: { label: string; value: string; comparison: string }): JSX.Element {
  return (
    <div className="rounded-md bg-black/20 p-3 ring-1 ring-white/10">
      <dt className="text-sm text-gray-300">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-gray-100">{value}</dd>
      <dd className={`mt-1 ${ui.muted}`}>{comparison}</dd>
    </div>
  )
}

// 週次・月次のまとめ。回数・セット数・総ボリューム・推定消費kcal・体重の変化を、直前の同じ種類の期間と並べて見る
export default function PeriodSummary(): JSX.Element {
  const [period, setPeriod] = useState<SummaryPeriod>('thisWeek')
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const synced = useHealthSyncCount()

  useEffect(() => {
    let cancelled = false
    const { current, previous } = summaryRanges(period)
    // 体重の変化は、端末のタイムゾーンで期間を決めるため、画面で身体測定から求める（直前の期間の最初から取得する）
    const [py, pm, pd] = previous.from.split('-').map(Number)
    setLoading(true)
    Promise.all([
      getPeriodSummary(current.from, current.to),
      getPeriodSummary(previous.from, previous.to),
      listMeasurementHistory('weight_kg', new Date(py, pm - 1, pd)),
    ])
      .then(([currentSummary, previousSummary, weights]) => {
        if (cancelled) return
        const points = weights.map((item) => ({ x: item.measuredAt, y: Number(item.value) }))
        setData({ current: currentSummary, previous: previousSummary, weight: weightChangeInRange(points, current) })
        setError(null)
      })
      .catch((e) => { if (!cancelled) { setData(null); setError(e instanceof Error ? e.message : 'まとめを取得できませんでした') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [period, synced])

  const selected = SUMMARY_PERIODS.find((item) => item.value === period)!
  const previousLabel = selected.previousLabel
  const empty = data !== null && data.current.sessionCount === 0
  // 歩数を取り込んでいない人には、歩数の項目を出さない
  const hasSteps = data !== null && ((data.current.stepDays ?? 0) > 0 || (data.previous.stepDays ?? 0) > 0)

  return (
    <section className={ui.card} aria-label="週次・月次のまとめ">
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h3 className="text-lg font-semibold text-gray-100">週次・月次のまとめ</h3>
        <div>
          <label htmlFor="summary-period" className={ui.label}>まとめる期間</label>
          <select id="summary-period" value={period} onChange={(e) => setPeriod(e.target.value as SummaryPeriod)} className={ui.field}>
            {SUMMARY_PERIODS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>
      </div>
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {loading && <div className="text-gray-300">読み込み中...</div>}
      {!loading && data && (
        <>
          <p className={`mb-3 ${ui.muted}`}>{data.current.from} 〜 {data.current.to}（週は月曜日始まり。{previousLabel}は{data.previous.from} 〜 {data.previous.to}）</p>
          {empty && <p className="mb-3 text-gray-300">この期間の記録はありません。</p>}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Metric label="トレーニング回数" value={`${data.current.sessionCount}回`}
              comparison={difference(data.current.sessionCount, data.previous.sessionCount, previousLabel, '回')} />
            <Metric label="トレーニング日数" value={`${data.current.trainingDays}日`}
              comparison={difference(data.current.trainingDays, data.previous.trainingDays, previousLabel, '日')} />
            <Metric label="セット数（ウォームアップを除く）" value={`${data.current.setCount}セット`}
              comparison={difference(data.current.setCount, data.previous.setCount, previousLabel, 'セット')} />
            <Metric label="総ボリューム（ウォームアップを除く）" value={`${data.current.volumeKg.toLocaleString('ja-JP', { maximumFractionDigits: 1 })} kg`}
              comparison={difference(data.current.volumeKg, data.previous.volumeKg, previousLabel, ' kg', 1)} />
            <Metric label="推定消費カロリー"
              value={data.current.estimatedCaloriesKcal === null ? '未計算' : `${Math.round(data.current.estimatedCaloriesKcal).toLocaleString('ja-JP')} kcal`}
              comparison={difference(
                data.current.estimatedCaloriesKcal === null ? null : Math.round(data.current.estimatedCaloriesKcal),
                data.previous.estimatedCaloriesKcal === null ? null : Math.round(data.previous.estimatedCaloriesKcal),
                previousLabel, ' kcal')} />
            {hasSteps && (
              <>
                <Metric label="歩数（Google Health）" value={`${(data.current.stepCount ?? 0).toLocaleString('ja-JP')}歩`}
                  comparison={difference(data.current.stepCount ?? 0, data.previous.stepCount ?? 0, previousLabel, '歩')} />
                <Metric label="歩数の消費カロリー（目安）"
                  value={data.current.stepCaloriesKcal == null ? '未計算' : `${Math.round(data.current.stepCaloriesKcal).toLocaleString('ja-JP')} kcal`}
                  comparison={difference(
                    data.current.stepCaloriesKcal == null ? null : Math.round(data.current.stepCaloriesKcal),
                    data.previous.stepCaloriesKcal == null ? null : Math.round(data.previous.stepCaloriesKcal),
                    previousLabel, ' kcal')} />
              </>
            )}
            <Metric label="体重の変化"
              value={data.weight === null ? '-' : `${data.weight.changeKg > 0 ? '+' : ''}${data.weight.changeKg} kg`}
              comparison={data.weight === null ? '期間内に体重を2回以上測ると表示します' : `${data.weight.startKg} kg → ${data.weight.endKg} kg`} />
          </dl>
          {data.current.hasUnestimatedSets && <p className={`mt-3 ${ui.muted}`}>消費カロリーは、推定できたセットだけの合計です。</p>}
          {hasSteps && <p className={`mt-3 ${ui.muted}`}>歩数の消費カロリーは、体重と歩数から求めた目安です（安静時のエネルギーを含みます）。トレーニングの推定とは別に数えるため、重なる場合があります。</p>}
        </>
      )}
    </section>
  )
}
