import React from 'react'
import { SetItem } from '../../api/records'
import { formatMonthDayWithWeekday } from '../../utils/weeklySummary'
import type { RecordSummary } from '../../utils/recordSummary'

// 履歴一覧と記録詳細で共通の表示部品。見た目をそろえるため、ここだけを直せば両方に反映される

export type ExerciseBlock = { key: string; name: string; sets: Array<{ set: SetItem; index: number }> }

// 連続する同じ種目のセットをまとめる。index は記録全体の中の位置（編集で使う）
export function groupByExercise(sets: SetItem[]): ExerciseBlock[] {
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
export function formatRecordDate(date: string): string {
  const [year, month, day] = date.split('-')
  if (!day) return date
  return `${year}年${Number(month)}月${Number(day)}日${formatMonthDayWithWeekday(date).replace(/^[^（]*/, '')}`
}

// 鍛えた部位のタグ
export function GroupTags({ groups, className = '' }: { groups: string[]; className?: string }): JSX.Element | null {
  if (groups.length === 0) return null
  return (
    <ul className={`flex flex-wrap gap-1.5 text-sm ${className}`} aria-label="鍛えた部位">
      {groups.map((group) => <li key={group} className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-indigo-100">{group}</li>)}
    </ul>
  )
}

function SummaryTile({ label, value, unit }: { label: string; value: string; unit?: string }): JSX.Element {
  return (
    <div className="min-w-0 rounded-2xl bg-white/5 px-2 py-2 ring-1 ring-white/10 min-[360px]:px-3">
      <dt className="text-xs font-medium text-gray-300">{label}</dt>
      <dd className="mt-0.5 text-lg font-bold min-[360px]:text-2xl text-white">{value}{unit && <span className="ml-0.5 text-sm font-medium text-gray-300">{unit}</span>}</dd>
    </div>
  )
}

// 「セット数」「総重量（対象がなければ種目数）」「消費（推定）」の3つのまとめ
export function SummaryTiles({ summary, volumeKg, className = '' }: { summary: RecordSummary; volumeKg: number | null; className?: string }): JSX.Element {
  const kcal = summary.estimatedCaloriesKcal
  return (
    <dl className={`grid grid-cols-3 gap-2 ${className}`} aria-label="この記録のまとめ">
      <SummaryTile label="セット数" value={String(summary.setCount)} />
      {volumeKg !== null
        ? <SummaryTile label="総重量" value={volumeKg.toLocaleString('ja-JP')} unit="kg" />
        : <SummaryTile label="種目数" value={String(summary.exerciseCount)} />}
      <SummaryTile label="消費（推定）" value={kcal === null ? '—' : kcal.toLocaleString('ja-JP')} unit={kcal === null ? undefined : 'kcal'} />
    </dl>
  )
}
