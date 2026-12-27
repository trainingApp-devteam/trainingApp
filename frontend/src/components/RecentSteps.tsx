import React, { useEffect, useState } from 'react'
import { getStepStatistics, StepDay } from '../api/statistics'
import { localDateString } from '../utils/date'
import { useHealthSyncCount } from '../utils/healthSync'
import { formatMonthDayWithWeekday } from '../utils/weeklySummary'

// 取り込んだ歩数のうち、直近7日で最新の1日分と消費カロリーの目安（ホーム用）。歩数がない・取得できないときは何も出さない
export default function RecentSteps(): JSX.Element | null {
  const [day, setDay] = useState<StepDay | null>(null)
  const synced = useHealthSyncCount()

  useEffect(() => {
    let cancelled = false
    const now = new Date()
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
    getStepStatistics(localDateString(from), localDateString(now))
      .then((result) => { if (!cancelled) setDay(result.days.length > 0 ? result.days[result.days.length - 1] : null) })
      .catch(() => { if (!cancelled) setDay(null) })
    return () => { cancelled = true }
  }, [synced])

  if (day === null) return null

  return (
    <section aria-labelledby="recent-steps-heading" className="mb-4">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h2 id="recent-steps-heading" className="text-base font-semibold text-gray-100">歩数</h2>
        <span className="text-sm text-gray-300" data-testid="recent-steps-date">{formatMonthDayWithWeekday(day.date)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        <div className="rounded-2xl bg-white/5 px-3 py-2 shadow-lg ring-1 ring-white/10 sm:px-4 sm:py-3" data-testid="recent-steps">
          <div className="text-sm font-medium text-gray-300">歩数</div>
          <div className="mt-0.5 text-2xl font-bold text-white sm:text-3xl">
            {day.steps.toLocaleString('ja-JP')}<span className="ml-1 text-sm font-medium text-gray-300">歩</span>
          </div>
        </div>
        <div className="rounded-2xl bg-white/5 px-3 py-2 shadow-lg ring-1 ring-white/10 sm:px-4 sm:py-3" data-testid="recent-steps-kcal">
          <div className="text-sm font-medium text-gray-300">歩数の消費カロリー（目安）</div>
          {day.estimatedCaloriesKcal === null ? (
            <div className="mt-0.5 text-xl font-semibold text-gray-200">未計算</div>
          ) : (
            <div className="mt-0.5 text-2xl font-bold text-white sm:text-3xl">
              {Math.round(day.estimatedCaloriesKcal).toLocaleString('ja-JP')}<span className="ml-1 text-sm font-medium text-gray-300">kcal</span>
            </div>
          )}
          {day.estimatedCaloriesKcal === null && <div className="mt-1 text-xs text-gray-300 sm:text-sm">体重を身体測定で登録すると計算できます</div>}
        </div>
      </div>
    </section>
  )
}
