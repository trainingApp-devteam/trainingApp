import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listRecords, RecordItem } from '../api/records'
import { BodyMeasurement, latestMeasurements, listBodyMeasurements, MeasurementType } from '../api/bodyMeasurements'
import { useAuth } from '../auth/AuthContext'
import ConnectingNotice from '../components/ConnectingNotice'
import RecentSteps from '../components/RecentSteps'
import { formatDateTime } from '../utils/date'
import { formatMonthDayWithWeekday, formatShortDate, summarizeWeek } from '../utils/weeklySummary'
import { summarizeRecord } from '../utils/recordSummary'
import { ui } from '../styles/ui'

const bodyItems: Array<{ type: MeasurementType; label: string; unit: string }> = [
  { type: 'height_cm', label: '身長', unit: 'cm' },
  { type: 'weight_kg', label: '体重', unit: 'kg' },
  { type: 'body_fat_pct', label: '体脂肪率', unit: '%' },
]

// 身長はアカウントに一度だけ登録した値、体重・体脂肪率は最新の測定値を表示する
function BodyStats({ measurements, heightCm }: { measurements: BodyMeasurement[]; heightCm: number | null }): JSX.Element {
  const latest = latestMeasurements(measurements)
  const noneRegistered = heightCm === null && bodyItems.every((item) => !latest[item.type])

  return (
    <section aria-labelledby="body-stats-heading" className="mb-6">
      <h2 id="body-stats-heading" className="mb-3 text-lg font-semibold text-gray-100">現在の身体データ</h2>
      {noneRegistered && (
        <div role="status" className="mb-3 flex flex-col gap-3 rounded-2xl bg-indigo-500/15 p-4 ring-1 ring-indigo-300/40 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-gray-100">身長・体重・体脂肪率がまだ登録されていません。身体測定で登録しましょう（体重はカロリー推定にも使います）。</p>
          <Link to="/body" className={`${ui.btnPrimary} shrink-0 text-center`}>身体測定を登録する</Link>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {bodyItems.map((item) => {
          const value = item.type === 'height_cm' ? null : latest[item.type]
          const amount = item.type === 'height_cm' ? heightCm : value?.value
          return (
            <div key={item.type} className="min-w-0 rounded-2xl bg-white/5 px-2 py-3 shadow-lg ring-1 ring-white/10 sm:p-6" data-testid={`body-${item.type}`}>
              <div className="text-sm font-medium text-gray-300">{item.label}</div>
              {amount !== null && amount !== undefined ? (
                <>
                  <div className="mt-1 text-2xl font-bold text-white sm:text-5xl">
                    {amount}<span className="ml-0.5 text-sm font-medium sm:ml-1 sm:text-xl text-gray-300">{item.unit}</span>
                  </div>
                  {value && <div className="mt-1 text-xs text-gray-300 sm:mt-2 sm:text-sm"><span className="sr-only sm:not-sr-only">測定日時: </span><time dateTime={value.measuredAt}>{formatDateTime(value.measuredAt)}</time></div>}
                </>
              ) : (
                <>
                  <div className="mt-1 text-lg font-semibold text-gray-200 sm:text-2xl">未登録</div>
                  <Link to="/body" className={`mt-1 inline-block text-xs sm:mt-2 sm:text-sm ${ui.link}`}>身体測定で登録する</Link>
                </>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// 今週（月曜日〜日曜日、端末のローカル日付）のトレーニング回数と推定消費カロリーの合計
function WeeklySummaryCard({ records }: { records: RecordItem[] }): JSX.Element {
  const summary = summarizeWeek(records)
  return (
    <section aria-labelledby="weekly-summary-heading" className="mb-6">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 id="weekly-summary-heading" className="text-lg font-semibold text-gray-100">今週のトレーニング</h2>
        <span className="text-sm text-gray-300" data-testid="weekly-range">{formatMonthDayWithWeekday(summary.from)}〜{formatMonthDayWithWeekday(summary.to)}</span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white/5 p-4 shadow-lg ring-1 ring-white/10 sm:p-6" data-testid="weekly-sessions">
          <div className="text-sm font-medium text-gray-300">回数</div>
          <div className="mt-1 text-4xl font-bold text-white sm:text-5xl">
            {summary.sessionCount}<span className="ml-1 text-xl font-medium text-gray-300">回</span>
          </div>
        </div>
        <div className="rounded-2xl bg-white/5 p-4 shadow-lg ring-1 ring-white/10 sm:p-6" data-testid="weekly-kcal">
          <div className="text-sm font-medium text-gray-300">推定消費カロリー</div>
          {summary.sessionCount > 0 && summary.estimatedCaloriesKcal === null ? (
            <div className="mt-1 text-2xl font-semibold text-gray-200">推定なし</div>
          ) : (
            <div className="mt-1 text-4xl font-bold text-white sm:text-5xl">
              {(summary.estimatedCaloriesKcal ?? 0).toLocaleString('ja-JP')}<span className="ml-1 text-xl font-medium text-gray-300">kcal</span>
            </div>
          )}
          {summary.sessionCount > 0 && summary.hasUnestimatedSets && (
            <div className="mt-2 text-sm text-gray-300">推定できないセットは含みません</div>
          )}
        </div>
      </div>
    </section>
  )
}

// 直近の記録の1件分。種目名は並べず、部位・量・消費カロリーにまとめる（内訳は記録の詳細で見る）
function RecentRecordItem({ record }: { record: RecordItem }): JSX.Element {
  const summary = summarizeRecord(record)
  return (
    <li>
      <Link to={`/history/${record.id}`} className="block rounded-lg bg-black/20 p-3 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-300">
        <div className="flex items-baseline justify-between gap-3">
          <time dateTime={record.date} className="font-semibold text-gray-100">{formatShortDate(record.date)}</time>
          {summary.estimatedCaloriesKcal !== null && (
            <span className="font-semibold text-gray-100">{summary.estimatedCaloriesKcal.toLocaleString('ja-JP')} kcal</span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          {summary.groups.map((group) => <span key={group} className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-indigo-100">{group}</span>)}
          <span className="ml-auto text-gray-300">{summary.exerciseCount}種目・{summary.setCount}セット</span>
        </div>
      </Link>
    </li>
  )
}

export default function Home(): JSX.Element {
  const { status, account } = useAuth()
  const [records, setRecords] = useState<RecordItem[]>([])
  const [recordsLoaded, setRecordsLoaded] = useState(false)
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([])
  const [measurementsLoaded, setMeasurementsLoaded] = useState(false)

  useEffect(() => {
    if (status !== 'authenticated') {
      setRecords([])
      setRecordsLoaded(false)
      setMeasurements([])
      setMeasurementsLoaded(false)
      return
    }
    // 記録を取得できなかったときに「0回」と誤って見せないよう、今週の集計は取得できたときだけ表示する
    listRecords()
      .then((items) => {
        setRecords(items)
        setRecordsLoaded(true)
      })
      .catch(() => setRecords([]))
    listBodyMeasurements()
      .then(setMeasurements)
      .catch(() => setMeasurements([]))
      .finally(() => setMeasurementsLoaded(true))
  }, [status])

  if (status === 'loading') return <div className="container mx-auto px-4 py-10 text-gray-300">読み込み中...</div>

  if (status === 'unreachable') return <div className="container mx-auto px-4 py-10"><ConnectingNotice /></div>

  if (status === 'anonymous') {
    return (
      <div className="container mx-auto px-4 py-8">
        <section className={`mx-auto max-w-xl p-8 text-center ${ui.card}`}>
          <h2 className="mb-3 text-xl font-semibold text-gray-100">ログインしてください</h2>
          <p className="mb-6 text-gray-300">トレーニングの記録やメニューの作成には、ログインが必要です。</p>
          <Link to="/account" className={`inline-block px-8 py-3 ${ui.btnPrimary}`}>
            ログイン画面へ
          </Link>
        </section>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {measurementsLoaded && <BodyStats measurements={measurements} heightCm={account?.heightCm ?? null} />}
      {recordsLoaded && <WeeklySummaryCard records={records} />}
      <RecentSteps />

      <main>
        <section className="rounded-2xl bg-white/5 p-4 shadow-lg ring-1 ring-white/10 sm:p-6">
          <h2 className="mb-4 text-xl font-semibold text-gray-100">トレーニングを記録</h2>
          <div className="flex gap-3 sm:gap-4">
            <Link
              to="/record/select"
              className="flex-1 rounded-lg bg-gradient-to-r from-purple-700 to-indigo-700 py-3 text-center font-medium text-white hover:from-purple-600 hover:to-indigo-600"
            >
              今すぐ記録
            </Link>
            <Link
              to="/menu"
              className="flex-1 rounded-lg border border-white/30 py-3 text-center text-gray-100 hover:bg-white/10"
            >
              メニューを作成
            </Link>
          </div>

          <div className="mt-6 text-gray-300">
            <h3 className="mb-2 font-semibold text-gray-100">直近の記録</h3>
            {records.length === 0 ? <div className="rounded-lg bg-black/20 p-4">まだ記録がありません。最初の記録を追加しましょう。</div> : (
              <ul className="space-y-2">
                {records.slice(0, 3).map((record) => <RecentRecordItem key={record.id} record={record} />)}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}