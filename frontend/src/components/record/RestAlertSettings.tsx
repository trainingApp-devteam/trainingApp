import React, { useState } from 'react'
import { canNotify, canVibrate, loadAlert, requestNotifyPermission, saveAlert } from './restAlert'

// 休憩終了の知らせ方。通知の許可は、ここでオンにしたときだけ求める
export default function RestAlertSettings(): JSX.Element {
  const [vibrate, setVibrate] = useState(() => loadAlert('vibrate'))
  const [notify, setNotify] = useState(() => loadAlert('notify') && canNotify() && Notification.permission === 'granted')
  const [message, setMessage] = useState<string | null>(null)

  async function changeNotify(enabled: boolean) {
    setMessage(null)
    const granted = enabled && await requestNotifyPermission()
    setNotify(granted)
    saveAlert('notify', granted)
    if (enabled && !granted) setMessage('通知が許可されていません。ブラウザーの設定で許可してください')
  }

  return (
    <div className="mt-2 text-sm text-gray-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>終了の知らせ（音に追加）</span>
        {canVibrate() && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={vibrate} onChange={(e) => { setVibrate(e.target.checked); saveAlert('vibrate', e.target.checked) }} />
            振動
          </label>
        )}
        {canNotify() && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={notify} onChange={(e) => changeNotify(e.target.checked)} />
            通知
          </label>
        )}
        {!canVibrate() && !canNotify() && <span className="text-gray-300">この端末では使えません</span>}
      </div>
      {message && <p role="alert" className="mt-1 text-amber-200">{message}</p>}
      <p className="mt-1 text-xs text-gray-300">画面ロック中やアプリを切り替えている間は、端末の制限で届かないことがあります。</p>
    </div>
  )
}
