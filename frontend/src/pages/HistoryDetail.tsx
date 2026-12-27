import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { getRecord, updateRecord, withCalorieEstimates, RecordItem, SetItem } from '../api/records'
import { canEstimate, searchExercises } from '../api/exercises'
import { getLatestBodyWeight } from '../api/bodyMeasurements'
import SetKindSelect from '../components/record/SetKindSelect'
import { ExerciseTable, formatRecordDate, groupByExercise, GroupTags, SummaryTiles } from '../components/record/RecordSummaryView'
import { ActionBar, PageContainer, SectionCard } from '../components/Layout'
import { bestsOfSets } from '../utils/personalBest'
import { summarizeRecord } from '../utils/recordSummary'
import { ui } from '../styles/ui'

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

  if (loading) return <div className="container mx-auto px-4 py-10">読み込み中...</div>
  if (error) return <div className="container mx-auto px-4 py-10 text-red-400">{error}</div>
  if (!item) return <div className="container mx-auto px-4 py-10">データが見つかりません。</div>

  const summary = summarizeRecord(item)
  const volumeKg = bestsOfSets(item.sets).volumeKg

  return (
    <PageContainer>
      <div className="mb-3 flex items-center justify-between gap-3">
        <button type="button" onClick={() => nav(-1)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>← 戻る</button>
        {!draft && <button type="button" onClick={startEdit} className={`${ui.btnPrimary} ${ui.btnSmall}`}>編集</button>}
      </div>

      <p className="text-sm text-gray-300">{draft ? '記録を編集' : '記録詳細'}</p>
      <h2 className="text-2xl font-semibold"><time dateTime={item.date}>{formatRecordDate(item.date)}</time></h2>

      {draft ? (
        <div className="mt-4 space-y-4">
          <div className={`${ui.card} !p-4 space-y-3`}>
            <label className="block">
              <span className={ui.label}>日付</span>
              <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className={ui.input} />
            </label>
            <label className="block">
              <span className={ui.label}>メモ</span>
              <textarea rows={2} maxLength={1000} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={ui.input} />
            </label>
          </div>

          {groupByExercise(draft.sets).map((block) => (
            <section key={`${block.key}-${block.sets[0].index}`} className={`${ui.card} !p-3`} aria-label={block.name}>
              <h3 className="mb-2 text-lg font-semibold text-gray-100">{block.name}</h3>
              <ul className="space-y-2">
                {block.sets.map(({ set, index }) => (
                  <li key={index} className={`${ui.panel} !p-2`}>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="min-w-[1.5rem] text-center font-medium text-gray-200"><span className="sr-only">セット</span>{index + 1}</span>
                      <SetKindSelect label={`セット${index + 1}の種別`} value={set.kind} onChange={(kind) => changeSet(index, { kind })} />
                      <span className="ml-auto flex gap-1.5">
                        <button type="button" onClick={() => copySet(index)} className={`${ui.btnSecondary} ${ui.btnSmall} !px-2`}>コピー</button>
                        <button type="button" onClick={() => removeSet(index)} className={`${ui.btnDanger} ${ui.btnSmall} !px-2`}>削除</button>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex items-center gap-2">
                        <input type="number" inputMode="decimal" min={0} step={0.5} aria-label={`セット${index + 1}の重量(kg)`} value={set.weight ?? ''} onChange={(e) => changeWeight(index, e.target.value)} className={`${ui.input} min-w-0 text-right`} />
                        <span className="text-sm text-gray-300">kg</span>
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="number" inputMode="numeric" min={1} step={1} aria-label={`セット${index + 1}の${set.type === 'reps' ? '回数' : '時間(秒)'}`} value={setValue(set) ?? ''} onChange={(e) => changeAmount(index, e.target.value)} className={`${ui.input} min-w-0 text-right`} />
                        <span className="text-sm text-gray-300">{set.type === 'reps' ? '回' : '秒'}</span>
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <p className="text-sm text-gray-300">回数・時間を変更したセットの消費カロリーは、保存時に元のRPE（不明な場合は6）と最新の体重で再計算します。</p>

          <ActionBar>
            {formError && <div role="alert" className={`mb-2 ${ui.error}`}>{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" disabled={saving} onClick={() => setDraft(null)} className={ui.btnSecondary}>キャンセル</button>
              <button type="button" disabled={saving} onClick={save} className={ui.btnSuccess}>{saving ? '保存中...' : '保存'}</button>
            </div>
          </ActionBar>
        </div>
      ) : (
        <div className="mt-2 space-y-4">
          <GroupTags groups={summary.groups} />
          <SummaryTiles summary={summary} volumeKg={volumeKg} />
          {item.note && (
            <div className={`${ui.panel} !p-3`}>
              <div className="text-xs font-medium text-gray-300">メモ</div>
              <p className="whitespace-pre-wrap break-words text-gray-100">{item.note}</p>
            </div>
          )}
          {groupByExercise(item.sets).map((block) => (
            <SectionCard key={`${block.key}-${block.sets[0].index}`} title={block.name} aside={`${block.sets.length}セット`}>
              <ExerciseTable block={block} />
            </SectionCard>
          ))}
        </div>
      )}
    </PageContainer>
  )
}
