import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listRecords, RecordItem } from '../api/records'
import { BodyMeasurement, latestMeasurements, listBodyMeasurements, MeasurementType } from '../api/bodyMeasurements'
import { useAuth } from '../auth/AuthContext'
import ConnectingNotice from '../components/ConnectingNotice'
import RecentSteps from '../components/RecentSteps'
import TrainingCalendar from '../components/TrainingCalendar'
import { formatDateTime } from '../utils/date'
import { ui } from '../styles/ui'
import { EmptyNote, PageContainer } from '../components/Layout'
import { RecordLinkCard } from '../components/record/RecordSummaryView'
import { useHealthSyncCount } from '../utils/healthSync'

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
    <section aria-labelledby="body-stats-heading">
      <h2 id="body-stats-heading" className="mb-2 text-lg font-semibold text-gray-100">現在の身体データ</h2>
      {noneRegistered && (
        <div role="status" className="mb-3 flex flex-col gap-3 rounded-2xl bg-indigo-500/15 p-4 ring-1 ring-indigo-300/40 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-gray-100">身長・体重・体脂肪率がまだ登録されていません。身体測定で登録しましょう（体重はカロリー推定にも使います）。</p>
          <Link to="/body" className={`${ui.btnPrimary} shrink-0 text-center`}>身体測定を登録する</Link>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        {bodyItems.map((item) => {
          const value = item.type === 'height_cm' ? null : latest[item.type]
          const amount = item.type === 'height_cm' ? heightCm : value?.value
          return (
            <div key={item.type} className="min-w-0 rounded-2xl bg-white/5 px-2 py-2 ring-1 ring-white/10 sm:px-3" data-testid={`body-${item.type}`}>
              <div className="text-xs font-medium text-gray-300 sm:text-sm">{item.label}</div>
              {amount !== null && amount !== undefined ? (
                <>
                  <div className="mt-0.5 text-2xl font-bold text-white sm:text-3xl">
                    {amount}<span className="ml-0.5 text-sm font-medium text-gray-300">{item.unit}</span>
                  </div>
                  {value && <div className="mt-0.5 text-xs text-gray-300"><span className="sr-only sm:not-sr-only">測定日時: </span><time dateTime={value.measuredAt}>{formatDateTime(value.measuredAt)}</time></div>}
                </>
              ) : (
                <>
                  <div className="mt-0.5 text-lg font-semibold text-gray-200 sm:text-xl">未登録</div>
                  <Link to="/body" className={`mt-0.5 inline-block text-xs sm:text-sm ${ui.link}`}>身体測定で登録する</Link>
                </>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default function Home(): JSX.Element {
  const { status, account } = useAuth()
  const [records, setRecords] = useState<RecordItem[]>([])
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([])
  const [measurementsLoaded, setMeasurementsLoaded] = useState(false)
  const synced = useHealthSyncCount()

  useEffect(() => {
    if (status !== 'authenticated') {
      setRecords([])
      setMeasurements([])
      setMeasurementsLoaded(false)
      return
    }
    listRecords()
      .then(setRecords)
      .catch(() => setRecords([]))
    listBodyMeasurements()
      .then(setMeasurements)
      .catch(() => setMeasurements([]))
      .finally(() => setMeasurementsLoaded(true))
  }, [status, synced])

  if (status === 'loading') return <PageContainer><p className="text-gray-300">読み込み中...</p></PageContainer>

  if (status === 'unreachable') return <PageContainer><ConnectingNotice /></PageContainer>

  if (status === 'anonymous') {
    return (
      <PageContainer>
        <section className={`${ui.card} !p-6 text-center`}>
          <h2 className="mb-3 text-2xl font-semibold text-gray-100">ログインしてください</h2>
          <p className="mb-6 text-gray-300">トレーニングの記録やメニューの作成には、ログインが必要です。</p>
          <Link to="/account" className={`inline-block px-8 py-3 ${ui.btnPrimary}`}>
            ログイン画面へ
          </Link>
        </section>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <div className="space-y-4">
        {measurementsLoaded && <BodyStats measurements={measurements} heightCm={account?.heightCm ?? null} />}
        <RecentSteps />

        <section aria-labelledby="record-heading">
          <h2 id="record-heading" className="mb-2 text-lg font-semibold text-gray-100">トレーニングを記録</h2>
          <div className="flex gap-3">
            <Link to="/record/select" className={`flex-1 py-3 text-center ${ui.btnPrimary}`}>今すぐ記録</Link>
            <Link to="/menu" className={`flex-1 py-3 text-center ${ui.btnSecondary}`}>メニューを作成</Link>
          </div>
        </section>

        <section aria-labelledby="calendar-heading">
          <h2 id="calendar-heading" className="mb-2 text-lg font-semibold text-gray-100">カレンダー</h2>
          <TrainingCalendar compact initialView="week" />
        </section>

        <section aria-labelledby="recent-heading">
          <h2 id="recent-heading" className="mb-2 text-lg font-semibold text-gray-100">直近の記録</h2>
          {records.length === 0 ? <EmptyNote>まだ記録がありません。最初の記録を追加しましょう。</EmptyNote> : (
            <ul className="space-y-4">
              {records.slice(0, 3).map((record) => <li key={record.id}><RecordLinkCard record={record} /></li>)}
            </ul>
          )}
        </section>
      </div>
    </PageContainer>
  );
}
