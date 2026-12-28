import React from 'react'
import type { Exercise } from '../../api/exercises'
import type { SetItem } from '../../api/records'
import { ui } from '../../styles/ui'
import Modal from '../Modal'
import { RowButtons } from '../Layout'
import SetKindSelect from './SetKindSelect'
import { setAmount, setKcalText, setName } from './recordUtils'

type Props = {
  open: boolean
  onClose: () => void
  sets: SetItem[]
  exercises: Exercise[]
  // 保存済みメニューを1種目ずつ実行するときの、まだ設定に出していない種目名
  upcoming: string[]
  onMove: (index: number, dir: -1 | 1) => void
  onRemove: (index: number) => void
  onKindChange: (index: number, kind: SetItem['kind']) => void
  onClear: () => void
}

// 作成中のセットの一覧（並べ替え・削除）
export default function PlanSetsModal({ open, onClose, sets, exercises, upcoming, onMove, onRemove, onKindChange, onClear }: Props): JSX.Element {
  return (
    <Modal open={open} title="作成中のセット" onClose={onClose}>
      {sets.length === 0 && <div className="text-sm text-gray-300">まだセットがありません</div>}
      {sets.length > 0 && (
        <ol className="space-y-2">
          {sets.map((s, i) => (
            <li key={i} className={`${ui.panel} !p-2`}>
              <div className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center text-sm text-gray-300">{i + 1}</span>
                <div className="min-w-0 flex-1 truncate font-medium text-gray-100">{setName(s, exercises)}</div>
                <RowButtons label={`セット${i + 1}`} onUp={() => onMove(i, -1)} onDown={() => onMove(i, 1)} onRemove={() => onRemove(i)} />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm tabular-nums text-gray-200">
                  {[
                    setAmount(s),
                    s.weight !== undefined ? `${s.weight} kg` : null,
                    `予定RPE ${s.rpe ?? '-'}`,
                    setKcalText(s),
                  ].filter(Boolean).join(' · ')}
                </div>
                <SetKindSelect label={`セット${i + 1}の種別`} value={s.kind} onChange={(kind) => onKindChange(i, kind)} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {upcoming.length > 0 && (
        <p className={`mt-2 ${ui.muted}`}>このあとの種目: {upcoming.join(' → ')}</p>
      )}
      {sets.length > 0 && (
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={onClear} className={`${ui.btnDanger} ${ui.btnSmall}`}>すべて削除</button>
        </div>
      )}
    </Modal>
  )
}
