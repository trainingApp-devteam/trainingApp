import { RecordItem } from '../api/records'

export type RecordSummary = {
  // 鍛えた部位（種目の分類）。記録に出てくる順で重複なし
  groups: string[]
  exerciseCount: number
  setCount: number
  // 推定済みセットの消費カロリーの合計（kcal、整数に丸める）。推定済みのセットが1つもなければnull
  estimatedCaloriesKcal: number | null
}

export function summarizeRecord(record: RecordItem): RecordSummary {
  const unique = (values: Array<string | undefined>) => [...new Set(values.filter((value): value is string => Boolean(value)))]
  const estimated = record.sets
    .map((set) => set.estimatedCaloriesKcal)
    .filter((kcal): kcal is number => typeof kcal === 'number' && Number.isFinite(kcal))
  return {
    groups: unique(record.sets.map((set) => set.exerciseGroup)),
    exerciseCount: unique(record.sets.map((set) => set.exerciseId || set.exerciseName)).length,
    setCount: record.sets.length,
    estimatedCaloriesKcal: estimated.length === 0 ? null : Math.round(estimated.reduce((sum, kcal) => sum + kcal, 0)),
  }
}
