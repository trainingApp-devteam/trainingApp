import { useEffect, useState } from 'react'

const SYNCED = 'trainingapp:health-synced'

// 自動の取り込みが済んだことを、開いている画面に知らせる
export function notifyHealthSynced(): void {
  window.dispatchEvent(new Event(SYNCED))
}

// 取り込みが済むたびに増える数。取り込んだ値を表示する画面は、これが変わったら読み直す
export function useHealthSyncCount(): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const handler = () => setCount((current) => current + 1)
    window.addEventListener(SYNCED, handler)
    return () => window.removeEventListener(SYNCED, handler)
  }, [])
  return count
}
