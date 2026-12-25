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
  from: string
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
}

// from / to は 'YYYY-MM-DD'（ローカル日付、両端を含む）
export function getPeriodSummary(from: string, to: string): Promise<PeriodSummary> {
  const params = new URLSearchParams({ from, to })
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
