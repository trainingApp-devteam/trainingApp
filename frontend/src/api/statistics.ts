import { apiRequest } from './client'

export type RecordedExercise = { exerciseId: number; exerciseName: string; category?: string | null; sessionCount: number; lastTrainingDate: string }

export type ProgressPoint = {
  sessionId: number
  trainingDate: string
  maxWeightKg: number | null
  volumeKg: number | null
  // 版の古いAPIは返さない
  estimatedOneRmKg?: number | null
  totalReps: number
  totalDurationSeconds: number
  setCount: number
  estimatedCaloriesKcal: number | null
}

export type ExerciseProgress = {
  exerciseId: number
  exerciseName: string
  category?: string | null
  points: ProgressPoint[]
}

export type CategoryStat = {
  category: string
  sessionCount: number
  setCount: number
  totalReps: number
  totalDurationSeconds: number
  volumeKg: number
}

// 期間のまとめ。体重の変化は含めない（端末のタイムゾーンで期間を決めるため、画面が身体測定から求める）
export type PeriodSummary = {
  // 全期間は、記録か歩数のある最初の日（どちらもなければ null）
  from: string | null
  to: string
  // 記録（セッション）の数。同じ日に2回記録した場合は2回と数える
  sessionCount: number
  trainingDays: number
  // ウォームアップを除くセット数・トレーニング量
  setCount: number
  volumeKg: number
  // 推定済みのセットの合計。推定済みのセットが1つもなければnull
  estimatedCaloriesKcal: number | null
  hasUnestimatedSets: boolean
  // 取り込んだ歩数（Google Health）。版の古いAPIは返さない
  stepCount?: number
  stepDays?: number
  // 歩数の消費カロリーの目安。歩数がない、または体重の測定がなくて計算できないときはnull。トレーニングの推定とは別に数える
  stepCaloriesKcal?: number | null
}

export type StepDay = { date: string; steps: number; estimatedCaloriesKcal: number | null }

export type StepStatistics = {
  from: string
  to: string
  // 歩数のある日だけ、古い順
  days: StepDay[]
  totalSteps: number
  totalCaloriesKcal: number | null
  // 計算に使った係数（歩行のMETと1分あたりの歩数）
  rate: { metValue: number; stepsPerMinute: number }
}

// 取り込んだ歩数と、消費カロリーの目安。from / to は 'YYYY-MM-DD'（ローカル日付、両端を含む。最大366日）
export function getStepStatistics(from: string, to: string): Promise<StepStatistics> {
  const params = new URLSearchParams({ from, to })
  return apiRequest<StepStatistics>(`/statistics/steps?${params.toString()}`)
}

// from / to は 'YYYY-MM-DD'（ローカル日付、両端を含む）。from が null なら全期間
export function getPeriodSummary(from: string | null, to: string): Promise<PeriodSummary> {
  const params = new URLSearchParams(from ? { from, to } : { to })
  return apiRequest<PeriodSummary>(`/statistics/summary?${params.toString()}`)
}

export function listRecordedExercises(): Promise<RecordedExercise[]> {
  return apiRequest<RecordedExercise[]>('/statistics/exercises')
}

// 部位別の集計。from / to は 'YYYY-MM-DD'（ローカル日付）。省略時はその側を制限しない
export function getCategoryStats(from?: string | null, to?: string | null): Promise<CategoryStat[]> {
  const params = new URLSearchParams()
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  const query = params.toString() ? `?${params.toString()}` : ''
  return apiRequest<CategoryStat[]>(`/statistics/categories${query}`)
}

// from は 'YYYY-MM-DD'（ローカル日付）。省略時は全期間
export function getExerciseProgress(exerciseId: number, from?: string | null): Promise<ExerciseProgress> {
  const query = from ? `?from=${encodeURIComponent(from)}` : ''
  return apiRequest<ExerciseProgress>(`/statistics/exercises/${encodeURIComponent(String(exerciseId))}${query}`)
}
