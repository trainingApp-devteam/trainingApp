import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExerciseProgress, getExerciseProgress, listRecordedExercises, RecordedExercise } from '../api/statistics'
import CategoryStats from '../components/CategoryStats'
import ChartTabs from '../components/ChartTabs'
import PeriodSummary from '../components/PeriodSummary'
import StepsTrend from '../components/StepsTrend'
import LineChart, { ChartPoint } from '../components/LineChart'
import PeriodSelect, { Period, periodStart } from '../components/PeriodSelect'
import { localDateString } from '../utils/date'
import { ui } from '../styles/ui'
import { PageContainer, PageHeader } from '../components/Layout'
import { TabItem, TabPanel, Tabs } from '../components/Tabs'

type Tab = 'summary' | 'steps' | 'exercise' | 'category'

const TABS: Array<TabItem<Tab>> = [
  { value: 'summary', label: 'まとめ' },
  { value: 'steps', label: '歩数' },
  { value: 'exercise', label: '種目別' },
  { value: 'category', label: '部位別' },
]

// 種目別の推移。記録（セッション）ごとに1点。指標ごとに単位が違うため、1指標1グラフにする
export default function Progress(): JSX.Element {
  const [tab, setTab] = useState<Tab>('summary')
  // 歩数を取り込んでいない人には、歩数のタブを出さない
  const [hasSteps, setHasSteps] = useState(false)
  const [exercises, setExercises] = useState<RecordedExercise[] | null>(null)
  const [exerciseId, setExerciseId] = useState<number | null>(null)
  const [period, setPeriod] = useState<Period>('3m')
  const [progress, setProgress] = useState<ExerciseProgress | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listRecordedExercises()
      .then((list) => {
        setExercises(list)
        if (list.length) setExerciseId(list[0].exerciseId)
      })
      .catch((e) => { setExercises([]); setError(e instanceof Error ? e.message : '種目を取得できませんでした') })
  }, [])

  useEffect(() => {
    if (exerciseId === null) return
    let cancelled = false
    const start = periodStart(period)
    setLoading(true)
    getExerciseProgress(exerciseId, start ? localDateString(start) : null)
      .then((result) => { if (!cancelled) { setProgress(result); setError(null) } })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : '推移を取得できませんでした') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [exerciseId, period])

  const points = progress?.points || []
  const series = (pick: (p: (typeof points)[number]) => number | null): ChartPoint[] =>
    points.flatMap((p) => { const y = pick(p); return y === null ? [] : [{ x: p.trainingDate, y }] })
  const maxWeight = series((p) => p.maxWeightKg)
  const oneRm = series((p) => p.estimatedOneRmKg ?? null)
  const volume = series((p) => p.volumeKg)
  const reps = series((p) => (p.totalReps > 0 ? p.totalReps : null))
  const minutes = series((p) => (p.totalDurationSeconds > 0 ? p.totalDurationSeconds / 60 : null))
  const kcal = series((p) => p.estimatedCaloriesKcal)
  const hasWeight = maxWeight.length > 0

  return (
    <PageContainer>
      <PageHeader title="推移" />
      <div className="space-y-4">
        <Tabs idPrefix="progress" label="表示する内容" items={TABS.filter((item) => item.value !== 'steps' || hasSteps)} value={tab} onChange={setTab} />

        <TabPanel idPrefix="progress" value="summary" active={tab === 'summary'}>
          <PeriodSummary />
        </TabPanel>

        <TabPanel idPrefix="progress" value="steps" active={tab === 'steps'}>
          <StepsTrend onAvailableChange={setHasSteps} />
        </TabPanel>

        <TabPanel idPrefix="progress" value="exercise" active={tab === 'exercise'}>
          {exercises === null && <div className="text-gray-300">読み込み中...</div>}
          {exercises !== null && exercises.length === 0 && !error && (
            <div className={`${ui.card} !p-4`}>
              <p className="text-gray-200">まだ記録がありません。トレーニングを記録すると、種目ごとの推移を確認できます。</p>
              <Link to="/record/select" className={`mt-4 inline-block ${ui.btnPrimary}`}>トレーニングを記録</Link>
            </div>
          )}
          {error && <div role="alert" className={ui.error}>{error}</div>}

          {exercises !== null && exercises.length > 0 && (
            <>
              <section className={`${ui.card} !p-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between`} aria-label="表示条件">
                <div className="flex-1">
                  <label htmlFor="progress-exercise" className={ui.label}>種目</label>
                  <select
                    id="progress-exercise"
                    value={exerciseId ?? ''}
                    onChange={(e) => setExerciseId(Number(e.target.value))}
                    className={ui.input}
                  >
                    {exercises.map((exercise) => (
                      <option key={exercise.exerciseId} value={exercise.exerciseId}>
                        {exercise.exerciseName}（{exercise.sessionCount}回）
                      </option>
                    ))}
                  </select>
                </div>
                <PeriodSelect value={period} onChange={setPeriod} label="推移の期間" />
              </section>

              <section className={`${ui.card} !p-4`} aria-label={`${progress?.exerciseName ?? ''}の推移`}>
                {loading && <div className="text-gray-300">読み込み中...</div>}
                {!loading && progress && points.length === 0 && (
                  <div className={`${ui.panel} text-sm text-gray-300`}>この期間に「{progress.exerciseName}」の記録はありません。期間を広げてください。</div>
                )}
                {!loading && progress && points.length > 0 && (
                  <ChartTabs
                    idPrefix="progress-chart"
                    label="グラフの項目"
                    items={[
                      ...(hasWeight ? [{ value: 'weight', label: '重量', chart: <LineChart title="最大重量" unit="kg" points={maxWeight} seriesLabel="最大重量" secondary={oneRm.length > 0 ? { label: '推定1RM', points: oneRm } : undefined} /> }] : []),
                      ...(volume.length > 0 ? [{ value: 'volume', label: '量', chart: <LineChart title="トレーニング量" unit="kg" digits={0} points={volume} /> }] : []),
                      ...(reps.length > 0 && !hasWeight ? [{ value: 'reps', label: '回数', chart: <LineChart title="合計回数" unit="回" digits={0} points={reps} /> }] : []),
                      ...(minutes.length > 0 ? [{ value: 'minutes', label: '時間', chart: <LineChart title="合計時間" unit="分" points={minutes} /> }] : []),
                      ...(kcal.length > 0 ? [{ value: 'kcal', label: 'kcal', chart: <LineChart title="推定消費カロリー" unit="kcal" points={kcal} /> }] : []),
                    ]}
                  />
                )}
              </section>
            </>
          )}
        </TabPanel>

        <TabPanel idPrefix="progress" value="category" active={tab === 'category'}>
          <CategoryStats />
        </TabPanel>
      </div>
    </PageContainer>
  )
}
