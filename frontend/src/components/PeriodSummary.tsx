import React, { useEffect, useState } from 'react'
import { getPeriodSummary, PeriodSummary as Summary } from '../api/statistics'
import { listMeasurementHistory } from '../api/bodyMeasurements'
import { SUMMARY_PERIODS, SummaryPeriod, summaryRanges, weightChangeInRange, WeightChange } from '../utils/summaryPeriods'
import { ui } from '../styles/ui'
import { StatTile } from './Layout'
import { useHealthSyncCount } from '../utils/healthSync'

type Loaded = { current: Summary; previous: Summary | null; weight: WeightChange | null }

// 直前の期間との差。符号と矢印で示し、色だけに頼らない。比べられないときは何も出さない
function difference(current: number | null, previous: number | null | undefined, unit: string, digits = 0): string | undefined {
  if (current === null || previous === null || previous === undefined) return undefined
  const diff = Math.round((current - previous) * 10 ** digits) / 10 ** digits
  if (diff === 0) return '±0'
  const text = Math.abs(diff).toLocaleString('ja-JP', { maximumFractionDigits: digits })
  return `${diff > 0 ? '▲ +' : '▼ -'}${text}${unit}`
}

// 総重量は、1万kg以上なら小数を省き、カードに収まる桁数にする
function volumeText(volumeKg: number): string {
  return volumeKg.toLocaleString('ja-JP', { maximumFractionDigits: volumeKg >= 10000 ? 0 : 1 })
}

// 「2026-12-28」を「12/28」にする
function monthDay(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(month)}/${Number(day)}`
}

// 「2026-12-28」を「2026/12/28」にする
function fullDate(date: string): string {
  const [year] = date.split('-')
  return `${year}/${monthDay(date)}`
}

// 週次・月次・年次・全期間のまとめ。回数・セット数・総ボリューム・推定消費kcal・体重の変化を、直前の同じ種類の期間と並べて見る
export default function PeriodSummary(): JSX.Element {
  const [period, setPeriod] = useState<SummaryPeriod>('thisWeek')
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const synced = useHealthSyncCount()

  useEffect(() => {
    let cancelled = false
    const { current, previous } = summaryRanges(period)
    // 体重の変化は、端末のタイムゾーンで期間を決めるため、画面で身体測定から求める（直前の期間の最初から取得する。全期間はすべて）
    const oldest = previous?.from ?? current.from
    const [y, m, d] = (oldest ?? '').split('-').map(Number)
    setLoading(true)
    Promise.all([
      getPeriodSummary(current.from, current.to),
      previous ? getPeriodSummary(previous.from, previous.to) : null,
      listMeasurementHistory('weight_kg', oldest === null ? null : new Date(y, m - 1, d)),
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
  const hasSteps = data !== null && ((data.current.stepDays ?? 0) > 0 || (data.previous?.stepDays ?? 0) > 0)
  // 年をまたぐ1年・全期間は、日付に年を付ける
  const formatDate = period === '1y' || period === 'all' ? fullDate : monthDay

  return (
    <section className={`${ui.card} !p-4`} aria-label="週次・月次のまとめ">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-gray-100">まとめ</h3>
        <select aria-label="まとめる期間" value={period} onChange={(e) => setPeriod(e.target.value as SummaryPeriod)} className={ui.field}>
          {SUMMARY_PERIODS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </div>
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {loading && <div className="text-gray-300">読み込み中...</div>}
      {!loading && data && (
        <>
          <p className={`mb-3 ${ui.muted}`}>
            {data.current.from ? formatDate(data.current.from) : ''}〜{formatDate(data.current.to)}{previousLabel && `（▲▼は${previousLabel}比）`}
          </p>
          {empty && <p className="mb-3 text-gray-300">この期間の記録はありません。</p>}
          <dl className="grid grid-cols-2 gap-2">
            <StatTile label="回数" value={data.current.sessionCount.toLocaleString('ja-JP')} unit="回"
              note={difference(data.current.sessionCount, data.previous?.sessionCount, '回')} />
            <StatTile label="日数" value={data.current.trainingDays.toLocaleString('ja-JP')} unit="日"
              note={difference(data.current.trainingDays, data.previous?.trainingDays, '日')} />
            <StatTile label="セット数" value={data.current.setCount.toLocaleString('ja-JP')} unit="セット"
              note={difference(data.current.setCount, data.previous?.setCount, 'セット')} />
            <StatTile label="総重量" value={volumeText(data.current.volumeKg)} unit="kg"
              note={difference(data.current.volumeKg, data.previous?.volumeKg, ' kg', 1)} />
            <StatTile label="消費（推定）"
              value={data.current.estimatedCaloriesKcal === null ? '未計算' : Math.round(data.current.estimatedCaloriesKcal).toLocaleString('ja-JP')}
              unit={data.current.estimatedCaloriesKcal === null ? undefined : 'kcal'}
              note={difference(
                data.current.estimatedCaloriesKcal === null ? null : Math.round(data.current.estimatedCaloriesKcal),
                data.previous?.estimatedCaloriesKcal == null ? null : Math.round(data.previous?.estimatedCaloriesKcal),
                ' kcal')} />
            {hasSteps && (
              <>
                <StatTile label="歩数" value={(data.current.stepCount ?? 0).toLocaleString('ja-JP')} unit="歩"
                  note={difference(data.current.stepCount ?? 0, data.previous ? data.previous.stepCount ?? 0 : null, '歩')} />
                <StatTile label="歩数の消費"
                  value={data.current.stepCaloriesKcal == null ? '未計算' : Math.round(data.current.stepCaloriesKcal).toLocaleString('ja-JP')}
                  unit={data.current.stepCaloriesKcal == null ? undefined : 'kcal'}
                  note={difference(
                    data.current.stepCaloriesKcal == null ? null : Math.round(data.current.stepCaloriesKcal),
                    data.previous?.stepCaloriesKcal == null ? null : Math.round(data.previous?.stepCaloriesKcal),
                    ' kcal')} />
              </>
            )}
            <StatTile label="体重の変化"
              value={data.weight === null ? '-' : `${data.weight.changeKg > 0 ? '+' : ''}${data.weight.changeKg}`}
              unit={data.weight === null ? undefined : 'kg'}
              note={data.weight === null ? '2回測ると表示' : `${data.weight.startKg} kg → ${data.weight.endKg} kg`} />
          </dl>
          {data.current.hasUnestimatedSets && <p className={`mt-3 ${ui.muted}`}>消費は推定できたセットの合計です。</p>}
        </>
      )}
    </section>
  )
}
