import { useEffect } from 'react'
import { getCurrentAccount } from '../api/auth'
import { notifyAuthChanged } from '../api/authEvents'
import { getGoogleHealthStatus, syncGoogleHealth } from '../api/health'
import { useAuth } from '../auth/AuthContext'
import { notifyHealthSynced } from '../utils/healthSync'

// 前回の取り込みから、この時間がたっていたら取り込む
export const AUTO_SYNC_INTERVAL_MS = 3 * 60 * 60 * 1000

// アプリを開いたとき（画面に戻ったとき・通信が戻ったときを含む）に、Google Healthから自動で取り込む。
// 画面には何も出さない。失敗しても知らせず、手動の「今すぐ取り込む」でいつでもやり直せる
export default function HealthAutoSync(): null {
  const { status, account } = useAuth()
  const userId = status === 'authenticated' ? account?.id ?? null : null

  useEffect(() => {
    if (userId === null) return
    let active = true
    let running = false
    // この時刻までは、サーバーに問い合わせない
    let nextCheckAt = 0

    async function check() {
      if (running || Date.now() < nextCheckAt || document.visibilityState === 'hidden') return
      running = true
      try {
        const health = await getGoogleHealthStatus({ background: true })
        if (!active) return
        const last = health.lastSyncedAt ? Date.parse(health.lastSyncedAt) : null
        if (!health.configured || !health.connected) {
          nextCheckAt = Date.now() + AUTO_SYNC_INTERVAL_MS
          return
        }
        if (last !== null && Date.now() - last < AUTO_SYNC_INTERVAL_MS) {
          nextCheckAt = last + AUTO_SYNC_INTERVAL_MS
          return
        }
        // 取り込みに失敗しても、画面に戻るたびには繰り返さない
        nextCheckAt = Date.now() + AUTO_SYNC_INTERVAL_MS
        const result = await syncGoogleHealth({ background: true })
        if (!active) return
        notifyHealthSynced()
        if (result.heightApplied) notifyAuthChanged(await getCurrentAccount())
      } catch {
        // 自動の取り込みの失敗は、画面に出さない
      } finally {
        running = false
      }
    }

    const run = () => { void check() }
    run()
    document.addEventListener('visibilitychange', run)
    window.addEventListener('online', run)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', run)
      window.removeEventListener('online', run)
    }
  }, [userId])

  return null
}
