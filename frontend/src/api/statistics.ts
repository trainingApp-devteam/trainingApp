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
