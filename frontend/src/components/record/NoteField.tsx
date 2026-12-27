import React from 'react'
import { ui } from '../../styles/ui'

// 記録全体のメモの上限（API `SessionInput.note` の maxLength と同じ）
export const NOTE_MAX_LENGTH = 1000

type Props = {
  value: string
  onChange: (value: string) => void
}

// 記録画面のメモ欄。保存する前（実行中、または1種目ずつ実行で完了した種目があるとき）に表示する
export default function NoteField({ value, onChange }: Props): JSX.Element {
  return (
    <label className={`${ui.card} !p-4 mt-4 block`}>
      <span className={ui.label}>メモ（任意）</span>
      <textarea
        aria-label="メモ"
        rows={2}
        maxLength={NOTE_MAX_LENGTH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="調子や気づいたこと"
        className={`${ui.input} resize-y`}
      />
      <span className="mt-1 block text-right text-xs text-gray-300">{`${value.length}/${NOTE_MAX_LENGTH}`}</span>
    </label>
  )
}
