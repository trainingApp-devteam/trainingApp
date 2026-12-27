import { apiRequest } from './client'
import { isAuthError } from './errors'
import { getValue, setValue } from '../offline/store'

export type CalorieBasis = 'REP' | 'MINUTE'
type BackendExercise = { id: number; name: string; category?: string | null; calorieEnabled?: boolean; calorieBases?: CalorieBasis[]; recordType?: CalorieBasis }
export type Exercise = {
  id: string
  name: string
  group?: string
  calorieEnabled?: boolean
  // 推定できる記録形式。有酸素マシンは時間(MINUTE)のみ
  calorieBases?: CalorieBasis[]
  // 種目ごとに決まった記録形式（回数/時間）。メニュー作成では変更できない
  recordType?: 'reps' | 'time'
}

function mapExercise(exercise: BackendExercise): Exercise {
  return {
    id: String(exercise.id),
    name: exercise.name,
    group: exercise.category || undefined,
    calorieEnabled: exercise.calorieEnabled === true,
    calorieBases: exercise.calorieBases || [],
    recordType: exercise.recordType === 'MINUTE' ? 'time' : 'reps',
  }
}

export async function searchExercises(q = '', category?: string): Promise<Exercise[]> {
  const url = new URL('/api/v1/exercises', location.origin)
  if (q) url.searchParams.set('q', q)
  if (category) url.searchParams.set('category', category)
  try {
    const data = await apiRequest<BackendExercise[]>(`${url.pathname.replace('/api/v1', '')}${url.search}`)
    if (!q && !category) await setValue('exercises', data).catch(() => {})
    return data.map(mapExercise)
  } catch (error) {
    // 通信できないときは、控えた全種目から絞り込む
    const saved = isAuthError(error) ? undefined : await getValue<BackendExercise[]>('exercises').catch(() => undefined)
    if (!saved) throw error
    return saved.filter((e) => (!category || e.category === category) && (!q || e.name.includes(q))).map(mapExercise)
  }
}

export async function listExerciseGroups(): Promise<Array<{ id: string; name: string }>> {
  const exercises = await searchExercises()
  const groups = new Set(exercises.map((exercise) => exercise.group).filter((group): group is string => Boolean(group)))
  return [...groups].sort().map((group) => ({ id: group, name: group }))
}


// 種目の記録形式。未取得の場合は、時間でしか推定できない種目（有酸素マシン）を時間、それ以外を回数とする
export function recordTypeOf(exercise: Pick<Exercise, 'recordType' | 'calorieBases'> | undefined): 'reps' | 'time' {
  if (exercise?.recordType) return exercise.recordType
  const bases = exercise?.calorieBases || []
  return bases.includes('MINUTE') && !bases.includes('REP') ? 'time' : 'reps'
}

// そのセットの記録形式（回数/時間）で消費カロリーを推定できるか
export function canEstimate(exercise: Pick<Exercise, 'calorieEnabled' | 'calorieBases'> | undefined, type: 'reps' | 'time'): boolean {
  if (!exercise || exercise.calorieEnabled !== true) return false
  return (exercise.calorieBases || []).includes(type === 'reps' ? 'REP' : 'MINUTE')
}
