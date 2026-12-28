import React from 'react'
import { SetItem } from '../../api/records'
import { StatTile } from '../Layout'
import { SET_KIND_LABELS } from './recordUtils'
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

// 「セット数」「総重量（対象がなければ種目数）」「消費（推定）」の3つのまとめ
export function SummaryTiles({ summary, volumeKg, className = '' }: { summary: RecordSummary; volumeKg: number | null; className?: string }): JSX.Element {
  const kcal = summary.estimatedCaloriesKcal
  return (
    <dl className={`grid grid-cols-3 gap-2 ${className}`} aria-label="この記録のまとめ">
      <StatTile label="セット数" value={String(summary.setCount)} />
      {volumeKg !== null
        ? <StatTile label="総重量" value={volumeKg.toLocaleString('ja-JP')} unit="kg" />
        : <StatTile label="種目数" value={String(summary.exerciseCount)} />}
      <StatTile label="消費（推定）" value={kcal === null ? '—' : kcal.toLocaleString('ja-JP')} unit={kcal === null ? undefined : 'kcal'} />
    </dl>
  )
}

function setValue(set: SetItem): number | undefined {
  return set.type === 'reps' ? set.reps : set.timeSeconds
}

// セットの種別（ウォームアップ・ドロップ）の印
export function KindBadge({ kind, className = '' }: { kind: SetItem['kind']; className?: string }): JSX.Element | null {
  if (!kind) return null
  return <span className={`whitespace-nowrap rounded-full bg-amber-400/20 px-2 py-0.5 text-xs text-amber-200 ${className}`}>{SET_KIND_LABELS[kind]}</span>
}

// 1種目分のセットの表。値がどのセットにもない列は出さない
export function ExerciseTable({ block, currentIndex, currentRowRef, kcalText }: {
  block: ExerciseBlock
  // 実行中のセット（記録全体の中の位置）。その行を目立たせる
  currentIndex?: number
  currentRowRef?: React.Ref<HTMLTableRowElement>
  // kcal列の中身を差し替える（実行中は予定の値を出す）。省略時は保存済みの推定値
  kcalText?: (set: SetItem) => string
}): JSX.Element {
  const sets = block.sets.map(({ set }) => set)
  const hasWeight = sets.some((set) => set.weight)
  const hasRpe = sets.some((set) => set.rpe !== undefined)
  const hasKcal = Boolean(kcalText) || sets.some((set) => set.estimatedCaloriesKcal !== undefined)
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
        {block.sets.map(({ set, index }, i) => {
          const current = index === currentIndex
          return (
            <tr key={index} ref={current ? currentRowRef : undefined} aria-current={current ? 'step' : undefined} className={current ? 'bg-indigo-500/25' : ''}>
              <th scope="row" className="px-1 py-2 text-left font-normal text-gray-300">
                <span className="tabular-nums">{i + 1}</span>
                <KindBadge kind={set.kind} className="ml-2" />
              </th>
              {hasWeight && <td className={`${cell} text-lg font-semibold text-gray-100`}>{set.weight ? <>{set.weight}<span className="ml-0.5 text-xs font-normal text-gray-300">kg</span></> : '—'}</td>}
              <td className={`${cell} text-lg font-semibold text-gray-100`}>{setValue(set)}<span className="ml-0.5 text-xs font-normal text-gray-300">{set.type === 'reps' ? '回' : '秒'}</span></td>
              {hasRpe && <td className={`${cell} text-gray-200`}>{set.rpe ?? '—'}</td>}
              {hasKcal && <td className={`${cell} text-gray-300`}>{kcalText ? kcalText(set) : set.estimatedCaloriesKcal ?? '—'}</td>}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
