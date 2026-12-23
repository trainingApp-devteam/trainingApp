import React, { useSyncExternalStore } from 'react'
import { isWakingUp, subscribeWakingUp } from '../api/client'
import { ui } from '../styles/ui'

// 応答が3秒以上返らないあいだ、画面の上部に起動待ちの帯を出す（応答が返ると消える）
export default function ServerWakeupBanner(): JSX.Element | null {
  const wakingUp = useSyncExternalStore(subscribeWakingUp, isWakingUp)
  if (!wakingUp) return null
  return (
    <div role="status" className={`sticky top-0 z-10 ${ui.notice}`}>
      サーバーを起動しています。最大1分ほどかかります。
    </div>
  )
}
