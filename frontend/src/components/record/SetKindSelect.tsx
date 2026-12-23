import React from 'react'
import type { SetItem } from '../../api/records'
import { ui } from '../../styles/ui'
import { SET_KIND_LABELS } from './recordUtils'

type Props = { label: string; value: SetItem['kind']; onChange: (kind: SetItem['kind']) => void }

// セットの種別の選択（通常・ウォームアップ・ドロップ）
export default function SetKindSelect({ label, value, onChange }: Props): JSX.Element {
  return (
    <select aria-label={label} value={value || ''} onChange={(e) => onChange((e.target.value || undefined) as SetItem['kind'])} className={`${ui.field} py-1 text-sm`}>
      <option value="">通常</option>
      {Object.entries(SET_KIND_LABELS).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
    </select>
  )
}
