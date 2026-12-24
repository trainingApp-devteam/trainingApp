import React from 'react'
import { ui } from '../../styles/ui'
import RestAlertSettings from './RestAlertSettings'
import { REST_SECONDS_OPTIONS, formatRestTime, restOptionLabel } from './recordUtils'

type Props = {
  // null=休憩なし、1以上=休憩中、0=休憩終了
  remaining: number | null
  restSeconds: number
  onRestSecondsChange: (seconds: number) => void
  onExtend: () => void
  onSkip: () => void
}

export const REST_EXTEND_SECONDS = 15

// 実行画面のセット間の休憩。カウントダウンと、休憩時間の選択
export default function RestTimer(props: Props): JSX.Element {
  const { remaining } = props
  return (
    <div className="mb-4">
      {remaining !== null && (
        <section aria-label="休憩" className={`mb-3 text-center ${ui.panel}`}>
          {remaining > 0 ? (
            <>
              <div className="text-sm text-gray-200">休憩中</div>
              <div className="my-1 font-mono text-5xl text-gray-100" role="timer" aria-label="休憩の残り時間">{formatRestTime(remaining)}</div>
              <div className="flex justify-center gap-3">
                <button type="button" onClick={props.onExtend} className={`${ui.btnSecondary} ${ui.btnSmall}`}>+{REST_EXTEND_SECONDS}秒</button>
                <button type="button" onClick={props.onSkip} className={`${ui.btnSecondary} ${ui.btnSmall}`}>休憩を終える</button>
              </div>
            </>
          ) : (
            <div role="status" className={`text-lg font-semibold ${ui.success}`}>休憩終了。次のセットを始めましょう</div>
          )}
        </section>
      )}
      <label className="flex items-center gap-2 text-sm text-gray-200">
        セット間の休憩
        <select
          aria-label="セット間の休憩"
          value={props.restSeconds}
          onChange={(e) => props.onRestSecondsChange(Number(e.target.value))}
          className={`${ui.field} py-1`}
        >
          {REST_SECONDS_OPTIONS.map((s) => <option key={s} value={s}>{restOptionLabel(s)}</option>)}
        </select>
      </label>
      {props.restSeconds > 0 && <RestAlertSettings />}
    </div>
  )
}
