import React, { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { getRecord, updateRecord, withCalorieEstimates, RecordItem, SetItem } from '../api/records'
import { canEstimate, searchExercises } from '../api/exercises'
import { getLatestBodyWeight } from '../api/bodyMeasurements'
import { SET_KIND_LABELS } from '../components/record/recordUtils'
import SetKindSelect from '../components/record/SetKindSelect'
import { bestsOfSets } from '../utils/personalBest'
import { summarizeRecord } from '../utils/recordSummary'
import { formatMonthDayWithWeekday } from '../utils/weeklySummary'
import { ui } from '../styles/ui'

type Draft = { date: string; note: string; sets: SetItem[] }

function setValue(set: SetItem): number | undefined {
  return set.type === 'reps' ? set.reps : set.timeSeconds
}

type ExerciseBlock = { key: string; name: string; sets: Array<{ set: SetItem; index: number }> }

// 連続する同じ種目のセットをまとめる。index は記録全体の中の位置（編集で使う）
function groupByExercise(sets: SetItem[]): ExerciseBlock[] {
  const blocks: ExerciseBlock[] = []
  sets.forEach((set, index) => {
    const key = set.exerciseId || set.exerciseName || ''
    const last = blocks[blocks.length - 1]
    if (last && last.key === key) last.sets.push({ set, index })
    else blocks.push({ key, name: set.exerciseName || '種目', sets: [{ set, index }] })
  })
  return blocks
}

// 'YYYY-MM-DD' を「2026年10月13日（火）」の形にする
function formatRecordDate(date: string): string {
  const [year, month, day] = date.split('-')
  if (!day) return date
  return `${year}年${Number(month)}月${Number(day)}日${formatMonthDayWithWeekday(date).replace(/^[^（]*/, '')}`
}

function SummaryTile({ label, value, unit }: { label: string; value: string; unit?: string }): JSX.Element {
  return (
    <div className="min-w-0 rounded-2xl bg-white/5 px-3 py-2 ring-1 ring-white/10">
      <dt className="text-xs font-medium text-gray-300">{label}</dt>
      <dd className="mt-0.5 text-2xl font-bold text-white">{value}{unit && <span className="ml-0.5 text-sm font-medium text-gray-300">{unit}</span>}</dd>
    </div>
  )
}

// 1種目分のセットの表。値がどのセットにもない列は出さない
function ExerciseTable({ block }: { block: ExerciseBlock }): JSX.Element {
  const sets = block.sets.map(({ set }) => set)
  const hasWeight = sets.some((set) => set.weight)
  const hasRpe = sets.some((set) => set.rpe !== undefined)
  const hasKcal = sets.some((set) => set.estimatedCaloriesKcal !== undefined)
  const amountHeading = sets.every((set) => set.type === 'reps') ? '回数' : sets.every((set) => set.type === 'time') ? '時間' : '回数・時間'
  const cell = 'px-1 py-2 text-right tabular-nums'
  const head = 'px-1 pb-1 text-right text-xs font-medium text-gray-300'

  return (
    <table className="w-full" aria-label={`${block.name}のセット`}>
      <thead>
        <tr>
          <th scope="col" className={`${head} !text-left`}>セット</th>
          {hasWeight && <th scope="col" className={head}>重量</th>}
          <th scope="col" className={head}>{amountHeading}</th>
          {hasRpe && <th scope="col" className={head}>RPE</th>}
          {hasKcal && <th scope="col" className={head}>kcal</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-white/10 border-t border-white/10">
        {sets.map((set, i) => (
          <tr key={i}>
            <th scope="row" className="px-1 py-2 text-left font-normal text-gray-300">
              <span className="tabular-nums">{i + 1}</span>
              {set.kind && <span className="ml-2 whitespace-nowrap rounded-full bg-amber-400/20 px-2 py-0.5 text-xs text-amber-200">{SET_KIND_LABELS[set.kind]}</span>}
            </th>
            {hasWeight && <td className={`${cell} text-lg font-semibold text-gray-100`}>{set.weight ? <>{set.weight}<span className="ml-0.5 text-xs font-normal text-gray-300">kg</span></> : '—'}</td>}
            <td className={`${cell} text-lg font-semibold text-gray-100`}>{setValue(set)}<span className="ml-0.5 text-xs font-normal text-gray-300">{set.type === 'reps' ? '回' : '秒'}</span></td>
            {hasRpe && <td className={`${cell} text-gray-200`}>{set.rpe ?? '—'}</td>}
            {hasKcal && <td className={`${cell} text-gray-300`}>{set.estimatedCaloriesKcal ?? '—'}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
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
    <div className="container mx-auto max-w-2xl px-4 pb-6">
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

          {/* スマホは下部タブの上、PCは画面の下端に固定し、長い記録でもスクロールせずに保存できるようにする */}
          <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 rounded-2xl bg-gray-800 p-3 shadow-lg ring-1 ring-white/10 sm:bottom-3">
            {formError && <div role="alert" className={`mb-2 ${ui.error}`}>{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" disabled={saving} onClick={() => setDraft(null)} className={ui.btnSecondary}>キャンセル</button>
              <button type="button" disabled={saving} onClick={save} className={ui.btnSuccess}>{saving ? '保存中...' : '保存'}</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-4">
          {summary.groups.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 text-sm" aria-label="鍛えた部位">
              {summary.groups.map((group) => <li key={group} className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-indigo-100">{group}</li>)}
            </ul>
          )}
          <dl className="grid grid-cols-3 gap-2" aria-label="この記録のまとめ">
            <SummaryTile label="セット数" value={String(summary.setCount)} />
            {volumeKg !== null
              ? <SummaryTile label="総重量" value={volumeKg.toLocaleString('ja-JP')} unit="kg" />
              : <SummaryTile label="種目数" value={String(summary.exerciseCount)} />}
            <SummaryTile label="消費（推定）" value={summary.estimatedCaloriesKcal === null ? '—' : summary.estimatedCaloriesKcal.toLocaleString('ja-JP')} unit={summary.estimatedCaloriesKcal === null ? undefined : 'kcal'} />
          </dl>
          {item.note && (
            <div className={`${ui.panel} !p-3`}>
              <div className="text-xs font-medium text-gray-300">メモ</div>
              <p className="whitespace-pre-wrap break-words text-gray-100">{item.note}</p>
            </div>
          )}
          {groupByExercise(item.sets).map((block) => (
            <section key={`${block.key}-${block.sets[0].index}`} className={`${ui.card} !p-4`}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="text-lg font-semibold text-gray-100">{block.name}</h3>
                <span className="shrink-0 text-sm text-gray-300">{block.sets.length}セット</span>
              </div>
              <ExerciseTable block={block} />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
