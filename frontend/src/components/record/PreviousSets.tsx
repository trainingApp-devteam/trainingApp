import React, { useEffect, useState } from 'react'
import { getPreviousSets } from '../../api/records'
import type { PreviousSets as PreviousSetsData, SetItem } from '../../api/records'
import { ui } from '../../styles/ui'

type Props = {
  exerciseId: string
  // 「前回の値を入れる」で、前回の1セット目の回数（または秒数）と負荷を入力欄に入れる
  onApply: (values: { reps?: number; timeSeconds?: number; weight: number | '' }) => void
}

// 「60kg×8回」「8回」「60秒」の形にする
export function formatPreviousSet(set: SetItem): string {
  const amount = set.type === 'time' ? `${set.timeSeconds ?? '-'}秒` : `${set.reps ?? '-'}回`
  return set.weight !== undefined ? `${set.weight}kg×${amount}` : amount
}

// 「2026-12-18」を「12/18」にする
function shortDate(date: string): string {
  const [, month, day] = date.split('-')
  return month && day ? `${Number(month)}/${Number(day)}` : date
}

// 記録画面のメニュー作成で、選んだ種目を前回行ったときのセットを表示する
export default function PreviousSets({ exerciseId, onApply }: Props): JSX.Element | null {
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

  const first = previous.sets[0]
  return (
    <section aria-label="前回の記録" className="flex flex-wrap items-center gap-2">
      <p className={`min-w-0 flex-1 ${ui.muted}`}>
        前回（{shortDate(previous.date)}）: {previous.sets.map(formatPreviousSet).join(' / ')}
      </p>
      <button
        type="button"
        onClick={() => onApply({
          reps: first.type === 'reps' ? first.reps : undefined,
          timeSeconds: first.type === 'time' ? first.timeSeconds : undefined,
          weight: first.weight ?? '',
        })}
        className={`${ui.btnSecondary} ${ui.btnSmall}`}
      >
        前回の値を入れる
      </button>
    </section>
  )
}
