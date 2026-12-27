import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { getRecord, updateRecord, withCalorieEstimates, RecordItem, SetItem } from '../api/records'
import { canEstimate, searchExercises } from '../api/exercises'
import { getLatestBodyWeight } from '../api/bodyMeasurements'
import { SET_KIND_LABELS } from '../components/record/recordUtils'
import SetKindSelect from '../components/record/SetKindSelect'
import { ui } from '../styles/ui'

// 項目名の列（固定幅）と値の列。閲覧・編集のどちらも文字の開始位置をそろえる
const fieldGrid = 'grid grid-cols-[6.5rem_1fr] items-center gap-x-4 gap-y-3'
const fieldLabel = 'text-sm font-medium text-gray-300'

type Draft = { date: string; note: string; sets: SetItem[] }

function setValue(set: SetItem): number | undefined {
  return set.type === 'reps' ? set.reps : set.timeSeconds
}

export default function HistoryDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const [item, setItem] = useState<RecordItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    getRecord(id).then(r => setItem(r)).catch(e => setError('取得失敗')).finally(() => setLoading(false))
  }, [id])

  function renderSet(s: SetItem) {
    if (s.type === 'reps') return `${s.reps}回${s.weight ? ` × ${s.weight}kg` : ''}`
    return `${s.timeSeconds}秒${s.weight ? ` × ${s.weight}kg` : ''}`
  }

  function startEdit() {
    if (!item) return
    setDraft({ date: item.date, note: item.note || '', sets: item.sets.map((set) => ({ ...set })) })
    setFormError(null)
  }

  function changeSet(index: number, patch: Partial<SetItem>) {
    setDraft((current) => current && ({ ...current, sets: current.sets.map((set, i) => i === index ? { ...set, ...patch } : set) }))
  }

  function changeAmount(index: number, raw: string) {
    const value = raw === '' ? undefined : Number(raw)
    setDraft((current) => current && ({
      ...current,
      sets: current.sets.map((set, i) => {
        if (i !== index) return set
        const changed = value !== setValue(set)
        const next = set.type === 'reps' ? { ...set, reps: value } : { ...set, timeSeconds: value }
        return changed ? { ...next, calorieEstimateId: undefined, estimatedCaloriesKcal: undefined } : next
      }),
    }))
  }

  function changeWeight(index: number, raw: string) {
    changeSet(index, { weight: raw === '' ? undefined : Number(raw) })
  }

  function removeSet(index: number) {
    setDraft((current) => current && ({ ...current, sets: current.sets.filter((_, i) => i !== index) }))
  }

  function copySet(index: number) {
    setDraft((current) => {
      if (!current) return current
      const sets = [...current.sets]
      sets.splice(index + 1, 0, { ...current.sets[index], calorieEstimateId: undefined, estimatedCaloriesKcal: undefined })
      return { ...current, sets }
    })
  }

  function validate(value: Draft): string | null {
    if (!value.date) return '日付を入力してください'
    if (value.sets.length === 0) return 'セットが1件以上必要です。すべて削除する場合は記録ごと削除してください'
    for (const set of value.sets) {
      const amount = setValue(set)
      if (amount === undefined || !Number.isInteger(amount) || amount < 1) return `${set.type === 'reps' ? '回数' : '時間(秒)'}は1以上の整数で入力してください`
      if (set.weight !== undefined && (!Number.isFinite(set.weight) || set.weight < 0)) return '重量は0以上で入力してください'
    }
    return null
  }

  async function save() {
    if (!draft || !item || !id) return
    const message = validate(draft)
    if (message) { setFormError(message); return }
    setSaving(true); setFormError(null)
    try {
      // 回数・時間を変えたセット（推定が外れたセット）は、元のRPE（不明なら6）と最新の体重で推定し直す
      const [catalog, bodyWeightKg] = await Promise.all([
        searchExercises().catch(() => []),
        getLatestBodyWeight().catch(() => null),
      ])
      const prepared = draft.sets.map((set) => set.calorieEstimateId !== undefined ? set : {
        ...set,
        calorieEnabled: canEstimate(catalog.find((exercise) => exercise.id === set.exerciseId), set.type),
      })
      const sets = await withCalorieEstimates(prepared, bodyWeightKg)
      const updated = await updateRecord(id, { date: draft.date, note: draft.note || undefined, exerciseId: item.exerciseId, sets })
      setItem(updated)
      setDraft(null)
    } catch (e) {
      setFormError(e instanceof Error ? e.message : '保存に失敗しました')
    } finally { setSaving(false) }
  }

  const totalKcal = item?.sets.reduce((sum, set) => sum + (set.estimatedCaloriesKcal ?? 0), 0) ?? 0
  const hasKcal = item?.sets.some((set) => set.estimatedCaloriesKcal !== undefined) ?? false

  if (loading) return <div className="container mx-auto px-4 py-10">読み込み中...</div>
  if (error) return <div className="container mx-auto px-4 py-10 text-red-400">{error}</div>
  if (!item) return <div className="container mx-auto px-4 py-10">データが見つかりません。</div>

  const exerciseNames = [...new Set(item.sets.map((set) => set.exerciseName).filter(Boolean))].join('、') || item.exerciseId

  return (
    <div className="container mx-auto max-w-2xl px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-semibold">記録詳細</h2>
        <div className="flex gap-2">
          {!draft && <button onClick={startEdit} className={`${ui.btnPrimary} ${ui.btnSmall}`}>編集</button>}
          <button onClick={() => nav(-1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>戻る</button>
        </div>
      </div>

      {draft ? (
        <div className={ui.card}>
          {formError && <div role="alert" className={`mb-3 ${ui.error}`}>{formError}</div>}
          {/* 項目名の列と入力欄の列をそろえる（閲覧表示と同じ並び） */}
          <div className={`mb-5 ${fieldGrid}`}>
            <label htmlFor="record-date" className={fieldLabel}>日付</label>
            <input id="record-date" type="date" aria-label="日付" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className={`${ui.field} w-fit`} />
            <label htmlFor="record-note" className={fieldLabel}>メモ</label>
            <input id="record-note" aria-label="メモ" maxLength={1000} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={ui.input} />
          </div>
          <h3 className={ui.cardTitle}>セット</h3>
          <ul className="space-y-2">
            {draft.sets.map((s, i) => (
              <li key={i} className="rounded-lg bg-black/20 p-3">
                <div className="mb-2 font-medium text-gray-100">{i + 1}. {s.exerciseName || '種目'}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="number" min={1} step={1} aria-label={`セット${i + 1}の${s.type === 'reps' ? '回数' : '時間(秒)'}`} value={setValue(s) ?? ''} onChange={(e) => changeAmount(i, e.target.value)} className={`${ui.field} w-24 py-1`} />
                  <span>{s.type === 'reps' ? '回' : '秒'}</span>
                  <input type="number" min={0} step={0.5} aria-label={`セット${i + 1}の重量(kg)`} value={s.weight ?? ''} onChange={(e) => changeWeight(i, e.target.value)} className={`${ui.field} w-24 py-1`} />
                  <span>kg</span>
                  <SetKindSelect label={`セット${i + 1}の種別`} value={s.kind} onChange={(kind) => changeSet(i, { kind })} />
                  <button type="button" onClick={() => copySet(i)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>コピー</button>
                  <button type="button" onClick={() => removeSet(i)} className={`${ui.btnDanger} ${ui.btnSmall}`}>削除</button>
                </div>
              </li>
            ))}
          </ul>
          <p className={`mt-3 ${ui.muted}`}>回数・時間を変更したセットの消費カロリーは、保存時に元のRPE（不明な場合は6）と最新の体重で再計算します。</p>
          <div className="mt-4 flex gap-2">
            <button disabled={saving} onClick={save} className={ui.btnSuccess}>{saving ? '保存中...' : '保存'}</button>
            <button disabled={saving} onClick={() => setDraft(null)} className={ui.btnSecondary}>キャンセル</button>
          </div>
        </div>
      ) : (
        <div className={ui.card}>
          {/* 項目名は左の列、値は右の列にそろえる */}
          <dl className={`mb-5 ${fieldGrid}`}>
            <dt className={fieldLabel}>日付</dt>
            <dd className="font-medium">{item.date}</dd>
            {item.note && <><dt className={fieldLabel}>メモ</dt><dd className="whitespace-pre-wrap break-words font-medium">{item.note}</dd></>}
            <dt className={fieldLabel}>種目</dt>
            <dd className="font-medium">{exerciseNames}</dd>
            {hasKcal && <><dt className={fieldLabel}>消費カロリー</dt><dd><span className="font-medium">{Math.round(totalKcal * 100) / 100} kcal</span>（推定値）</dd></>}
          </dl>
          <h3 className={ui.cardTitle}>セット</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base">
              <thead className="text-gray-300">
                <tr className="border-b border-white/10">
                  <th scope="col" className="py-2 pr-3 font-medium">#</th>
                  <th scope="col" className="py-2 pr-3 font-medium">種目</th>
                  <th scope="col" className="py-2 pr-3 font-medium">内容</th>
                  <th scope="col" className="py-2 pr-3 font-medium">RPE</th>
                  <th scope="col" className="py-2 font-medium">推定kcal</th>
                </tr>
              </thead>
              <tbody>
                {item.sets.map((s, i) => (
                  <tr key={i} className="border-b border-white/5 last:border-0">
                    <td className="py-2 pr-3 text-gray-300">{i + 1}</td>
                    <td className="py-2 pr-3">
                      {s.exerciseName ?? '-'}
                      {s.kind && <span className="ml-2 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs text-amber-200">{SET_KIND_LABELS[s.kind]}</span>}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{renderSet(s)}</td>
                    <td className="py-2 pr-3 tabular-nums">{s.rpe ?? '-'}</td>
                    <td className="py-2 tabular-nums">{s.estimatedCaloriesKcal ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
