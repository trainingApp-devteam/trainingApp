import React, { useEffect, useState } from 'react'
import { getPreviousSets } from '../../api/records'
import type { PreviousSets as PreviousSetsData, SetItem } from '../../api/records'
import { ui } from '../../styles/ui'
import { MAX_SETS_PER_EXERCISE, SET_KIND_LABELS } from './recordUtils'
import type { DraftSet } from './recordUtils'

type Props = {
  exerciseId: string
  // 種目の記録形式。前回のセットのうち、この形式のものだけを入れる
  setType: 'reps' | 'time'
  // 「前回と同じ内容を入れる」で、前回のすべてのセット（回数または秒数と負荷）を入力欄に入れる
  onApply: (sets: DraftSet[]) => void
}

// 「60kg×8回」「8回」「60秒」の形にする
export function formatPreviousSet(set: SetItem): string {
  const amount = set.type === 'time' ? `${set.timeSeconds ?? '-'}秒` : `${set.reps ?? '-'}回`
  const text = set.weight !== undefined ? `${set.weight}kg×${amount}` : amount
  return set.kind ? `${text}（${SET_KIND_LABELS[set.kind]}）` : text
}

// 前回のセットを入力欄の行にする。記録形式が種目と違うセットは除き、上限を超える分は切る
export function previousDraftSets(sets: SetItem[], setType: 'reps' | 'time'): DraftSet[] {
  return sets.flatMap((set): DraftSet[] => {
    const amount = setType === 'reps' ? set.reps : set.timeSeconds
    return set.type === setType && amount !== undefined ? [{ amount, weight: set.weight ?? '', ...(set.kind ? { kind: set.kind } : {}) }] : []
  }).slice(0, MAX_SETS_PER_EXERCISE)
}

// 「2026-12-18」を「12/18」にする
function shortDate(date: string): string {
  const [, month, day] = date.split('-')
  return month && day ? `${Number(month)}/${Number(day)}` : date
}

// 記録画面のメニュー作成で、選んだ種目を前回行ったときのセットを表示する
export default function PreviousSets({ exerciseId, setType, onApply }: Props): JSX.Element | null {
  // 取得中・取得失敗はundefined（何も表示しない）、前回の記録がなければnull
  const [previous, setPrevious] = useState<PreviousSetsData | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    setPrevious(undefined)
    if (!exerciseId) return
    getPreviousSets(exerciseId)
      .then((result) => { if (!cancelled) setPrevious(result) })
      .catch(() => { if (!cancelled) setPrevious(undefined) })
    return () => { cancelled = true }
  }, [exerciseId])

  if (previous === undefined) return null
  if (previous === null) {
    return <p aria-label="前回の記録" className={ui.muted}>この種目の前回の記録はありません</p>
  }

  // 記録形式が合う前回のセットがなければ、入れるボタンは出さない
  const draft = previousDraftSets(previous.sets, setType)
  return (
    <section aria-label="前回の記録" className={`${ui.panel} !p-3 flex flex-wrap items-center gap-2`}>
      <p className={`min-w-0 flex-1 ${ui.muted}`}>
        前回（{shortDate(previous.date)}）: {previous.sets.map(formatPreviousSet).join(' / ')}
      </p>
      {draft.length > 0 && (
        <button type="button" onClick={() => onApply(draft)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>
          前回と同じ内容を入れる
        </button>
      )}
    </section>
  )
}
