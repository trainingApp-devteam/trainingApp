import { apiRequest } from './client'

export type SetItem = {
  exerciseId?: string
  exerciseName?: string
  exerciseGroup?: string
  calorieEnabled?: boolean
  type: 'reps' | 'time'
  reps?: number
  timeSeconds?: number
  weight?: number
  // セットの種別。通常は持たない
  kind?: 'WARMUP' | 'DROP'
  // セットごとに利用者が入力したきつさ（任意）。保存・取得の対象
  rpe?: number
  // 推定に使ったRPE（記録詳細で回数・時間を変えたときの再推定に使う）
  estimateRpe?: number
  bodyWeightKg?: number
  estimatedCaloriesKcal?: number
  // メニュー作成時に予定のRPEで見積もった値（保存時は実行後のRPEで計算し直す）。nullは推定できない
  plannedCaloriesKcal?: number | null
  calorieEstimateId?: number
  calorieNote?: string
}

export type RecordItem = {
  id: string
  date: string
  exerciseId: string
  note?: string
  sets: SetItem[]
}

type BackendSession = {
  id: number
  trainingDate: string
  note?: string | null
  exercises: Array<{
    exerciseId: number
    exerciseName: string
    category?: string
    sets: Array<{ reps: number | null; durationSeconds: number | null; weightKg: number | null; setType?: 'NORMAL' | 'WARMUP' | 'DROP'; rpe?: number | null; calorieEstimateId?: number | null; estimatedCaloriesKcal?: number | null; estimateRpe?: number | null }>
  }>
}

type SessionPage = { content: BackendSession[]; page?: number; totalPages?: number; totalElements?: number }

function mapSession(session: BackendSession): RecordItem {
  const sets = session.exercises.flatMap((exercise) => exercise.sets.map((set) => ({
    exerciseId: String(exercise.exerciseId),
    exerciseName: exercise.exerciseName,
    exerciseGroup: exercise.category,
    type: set.reps === null ? 'time' as const : 'reps' as const,
    reps: set.reps ?? undefined,
    timeSeconds: set.durationSeconds ?? undefined,
    weight: set.weightKg ?? undefined,
    ...(set.setType && set.setType !== 'NORMAL' ? { kind: set.setType } : {}),
    calorieEstimateId: set.calorieEstimateId ?? undefined,
    estimatedCaloriesKcal: set.estimatedCaloriesKcal ?? undefined,
    rpe: set.rpe ?? undefined,
    estimateRpe: set.estimateRpe ?? undefined,
  })))
  return {
    id: String(session.id),
    date: session.trainingDate,
    exerciseId: sets[0]?.exerciseId || '',
    note: session.note ?? undefined,
    sets,
  }
}

export type CalorieEstimateRequest = {
  exerciseId: number
  basis: 'REP' | 'MINUTE'
  rpe: number
  bodyWeightKg: number
  externalLoadKg?: number
  reps?: number
  durationSeconds?: number
}

export type CalorieEstimate = {
  estimateId: number
  exerciseId: number
  exerciseCode: string
  basis: 'REP' | 'MINUTE'
  rpe: number
  bodyWeightKg: number
  activeSeconds: number
  metValue: number
  estimatedCaloriesKcal: number
  note: string
}

export async function createCalorieEstimate(body: CalorieEstimateRequest): Promise<CalorieEstimate> {
  return apiRequest<CalorieEstimate>('/calorie-estimates', { method: 'POST', body: JSON.stringify(body) })
}

// メニュー作成時の見積もり（保存時と同じ式。サーバーには保存されない）。推定できないセットはnull
export async function previewCalories(set: SetItem, bodyWeightKg: number | null): Promise<number | null> {
  const weight = set.bodyWeightKg ?? bodyWeightKg
  if (!set.calorieEnabled || !set.exerciseId || !weight) return null
  try {
    const estimate = await apiRequest<CalorieEstimate>('/calorie-estimates/preview', {
      method: 'POST',
      body: JSON.stringify({
        exerciseId: Number(set.exerciseId),
        basis: set.type === 'reps' ? 'REP' : 'MINUTE',
        rpe: set.rpe || 6,
        bodyWeightKg: weight,
        externalLoadKg: set.weight,
        reps: set.type === 'reps' ? set.reps : undefined,
        durationSeconds: set.type === 'time' ? set.timeSeconds : undefined,
      }),
    })
    return Number(estimate.estimatedCaloriesKcal)
  } catch {
    return null
  }
}

export async function listRecords(): Promise<RecordItem[]> {
  const page = await apiRequest<SessionPage>('/training-sessions?page=0&size=100')
  return page.content.map(mapSession)
}

export type RecordFilter = { from?: string; to?: string; exerciseId?: string }
export type RecordPage = { items: RecordItem[]; page: number; totalPages: number; totalElements: number }

// 期間（YYYY-MM-DD）と種目で絞り込んだ記録の1ページ（実施日の新しい順）。空の条件は送らない
export async function listRecordPage(filter: RecordFilter = {}, page = 0, size = 20): Promise<RecordPage> {
  const params = new URLSearchParams()
  if (filter.from) params.set('from', filter.from)
  if (filter.to) params.set('to', filter.to)
  if (filter.exerciseId) params.set('exerciseId', filter.exerciseId)
  params.set('page', String(page))
  params.set('size', String(size))
  const result = await apiRequest<SessionPage>(`/training-sessions?${params}`)
  return {
    items: result.content.map(mapSession),
    page: result.page ?? page,
    totalPages: result.totalPages ?? 0,
    totalElements: result.totalElements ?? 0,
  }
}

export type PreviousSets = {
  date: string
  sets: SetItem[]
}

// 指定した種目を最後に行った記録（実施日の新しい順の先頭）から、その種目のセットだけを返す。記録がなければnull
export async function getPreviousSets(exerciseId: string): Promise<PreviousSets | null> {
  const page = await apiRequest<SessionPage>(`/training-sessions?exerciseId=${encodeURIComponent(exerciseId)}&page=0&size=1`)
  const session = page.content[0]
  if (!session) return null
  const record = mapSession(session)
  const sets = record.sets.filter((set) => set.exerciseId === exerciseId)
  return sets.length ? { date: record.date, sets } : null
}

export async function getRecord(id: string): Promise<RecordItem> {
  return mapSession(await apiRequest<BackendSession>(`/training-sessions/${encodeURIComponent(id)}`))
}

function buildSessionBody(body: Omit<RecordItem, 'id'>, clientRequestId?: string) {
  const grouped = new Map<string, SetItem[]>()
  body.sets.forEach((set) => {
    const exerciseId = set.exerciseId || body.exerciseId
    if (!exerciseId) throw new Error('種目を選択してください')
    grouped.set(exerciseId, [...(grouped.get(exerciseId) || []), set])
  })
  return JSON.stringify({
    clientRequestId,
    trainingDate: body.date,
    note: body.note,
    exercises: [...grouped.entries()].map(([exerciseId, sets], index) => ({
      exerciseId: Number(exerciseId),
      displayOrder: index + 1,
      sets: sets.map((set) => ({
        reps: set.type === 'reps' ? set.reps : undefined,
        durationSeconds: set.type === 'time' ? set.timeSeconds : undefined,
        weightKg: set.weight,
        rpe: set.rpe,
        setType: set.kind,
        calorieEstimateId: set.calorieEstimateId,
      })),
    })),
  })
}

// clientRequestId を付けると、同じ値で送り直しても二重に保存されない
export async function createRecord(body: Omit<RecordItem, 'id'>, clientRequestId?: string): Promise<RecordItem> {
  return mapSession(await apiRequest<BackendSession>('/training-sessions', { method: 'POST', body: buildSessionBody(body, clientRequestId) }))
}

export async function updateRecord(id: string, body: Omit<RecordItem, 'id'>): Promise<RecordItem> {
  return mapSession(await apiRequest<BackendSession>(`/training-sessions/${encodeURIComponent(id)}`, { method: 'PUT', body: buildSessionBody(body) }))
}

export async function deleteRecord(id: string): Promise<void> {
  await apiRequest<void>(`/training-sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// 推定対象のセットだけ消費カロリーを推定する。推定済みのセットはそのまま。
// 推定に失敗したセットは未計算のまま返し、記録の保存自体は止めない
export async function withCalorieEstimates(sets: SetItem[], bodyWeightKg: number | null): Promise<SetItem[]> {
  return Promise.all(sets.map(async (set) => {
    const weight = set.bodyWeightKg ?? bodyWeightKg
    if (set.calorieEstimateId !== undefined || !set.calorieEnabled || !set.exerciseId || !weight) return set
    try {
      const estimate = await createCalorieEstimate({
        exerciseId: Number(set.exerciseId),
        basis: set.type === 'reps' ? 'REP' : 'MINUTE',
        // 記録詳細の再推定では元の推定のRPE、それ以外は入力したRPE（不明なら6）
        rpe: set.estimateRpe ?? (set.rpe || 6),
        bodyWeightKg: weight,
        externalLoadKg: set.weight,
        reps: set.type === 'reps' ? set.reps : undefined,
        durationSeconds: set.type === 'time' ? set.timeSeconds : undefined,
      })
      return {
        ...set,
        estimatedCaloriesKcal: estimate.estimatedCaloriesKcal,
        calorieEstimateId: estimate.estimateId,
        calorieNote: estimate.note,
      }
    } catch {
      return set
    }
  }))
}
