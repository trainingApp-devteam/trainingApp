import React, { useRef, useState } from 'react'
import { ui } from '../styles/ui'
import Modal from './Modal'

type ConfirmOptions = {
  message: string
  // 実行するボタンの文言（「削除する」など）
  actionLabel: string
  // 元に戻せない操作は赤、それ以外は藍色のボタンにする
  danger?: boolean
}

// ブラウザー標準の confirm の代わりに、画面の見た目にそろえた確認の小窓を出す。
// confirm() は「実行」で true、「キャンセル」やEscで false を返す。dialog は画面のどこかに置く
export function useConfirm(): { confirm: (options: ConfirmOptions) => Promise<boolean>; dialog: JSX.Element } {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((result: boolean) => void) | null>(null)

  function confirm(next: ConfirmOptions): Promise<boolean> {
    resolver.current?.(false)
    setOptions(next)
    return new Promise((resolve) => { resolver.current = resolve })
  }

  function close(result: boolean) {
    resolver.current?.(result)
    resolver.current = null
    setOptions(null)
  }

  const dialog = (
    <Modal open={options !== null} title="確認" onClose={() => close(false)} className="max-w-sm">
      <p className="mb-4 break-words text-gray-100">{options?.message}</p>
      <div className="grid grid-cols-2 gap-3 p-1">
        <button type="button" autoFocus onClick={() => close(false)} className={ui.btnSecondary}>キャンセル</button>
        <button type="button" onClick={() => close(true)} className={options?.danger === false ? ui.btnPrimary : ui.btnDanger}>{options?.actionLabel}</button>
      </div>
    </Modal>
  )

  return { confirm, dialog }
}
