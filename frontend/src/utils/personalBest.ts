import { getExerciseProgress, ProgressPoint } from '../api/statistics'
import type { SetItem } from '../api/records'

export type Bests = { maxWeightKg: number | null; estimatedOneRmKg: number | null; volumeKg: number | null }

export type PersonalBest = { exerciseName: string; label: string; value: number }

const metrics: Array<{ key: keyof Bests; label: string }> = [
  { key: 'maxWeightKg', label: '最大重量' },
  { key: 'estimatedOneRmKg', label: '推定1RM' },
  { key: 'volumeKg', label: 'トレーニング量' },
]

const round = (value: number) => Math.round(value * 100) / 100

// Epleyの式。1回のときは重量そのまま
export function estimatedOneRm(weight: number, reps: number): number {
  return reps === 1 ? weight : weight * (1 + reps / 30)
}

// 1回の記録の、1種目分の値。ウォームアップは除き、回数と重量が両方あるセットだけを対象にする（時間で記録する種目は対象外）
export function bestsOfSets(sets: SetItem[]): Bests {
  const weighted = sets.filter((set) => set.type === 'reps' && set.kind !== 'WARMUP' && set.reps && set.weight)
  if (weighted.length === 0) return { maxWeightKg: null, estimatedOneRmKg: null, volumeKg: null }
  return {
    maxWeightKg: Math.max(...weighted.map((set) => set.weight as number)),
    estimatedOneRmKg: round(Math.max(...weighted.map((set) => estimatedOneRm(set.weight as number, set.reps as number)))),
    volumeKg: round(weighted.reduce((sum, set) => sum + (set.weight as number) * (set.reps as number), 0)),
  }
}

export function previousBests(points: ProgressPoint[]): Bests {
  const best = (key: keyof Bests) => {
    const values = points.map((point) => point[key]).filter((value): value is number => typeof value === 'number')
    return values.length ? Math.max(...values) : null
  }
  return { maxWeightKg: best('maxWeightKg'), estimatedOneRmKg: best('estimatedOneRmKg'), volumeKg: best('volumeKg') }
}

// これから保存するセットが、これまでの記録を上回る項目。比べる記録が無い項目は出さない。
// 保存の前に呼ぶ。取得に失敗した種目は飛ばし、記録の保存は止めない
export async function findPersonalBests(sets: SetItem[]): Promise<PersonalBest[]> {
  const exerciseIds = [...new Set(sets.map((set) => set.exerciseId).filter((id): id is string => Boolean(id)))]
  const found = await Promise.all(exerciseIds.map(async (exerciseId) => {
    const own = sets.filter((set) => set.exerciseId === exerciseId)
    const current = bestsOfSets(own)
    if (current.maxWeightKg === null) return []
    try {
      const progress = await getExerciseProgress(Number(exerciseId))
      const before = previousBests(progress.points)
      return metrics.flatMap(({ key, label }) => {
        const value = current[key]
        const previous = before[key]
        return value !== null && previous !== null && value > round(previous)
          ? [{ exerciseName: own[0].exerciseName || progress.exerciseName, label, value }]
          : []
      })
    } catch {
      return []
    }
  }))
  return found.flat()
}
