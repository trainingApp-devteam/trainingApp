import { useCallback, useEffect, useRef, useState } from 'react'

// セット間の休憩のカウントダウン。
// 終了時刻から残りを計算するため、画面を切り替えてタイマーが間引かれても実際の経過時間どおりに減る。
// remaining: null=休憩なし、1以上=休憩中、0=休憩が終わった（次の操作まで「休憩終了」を表示する）
export function useRestTimer(onFinish: () => void) {
  const [endAt, setEndAt] = useState<number | null>(null)
  const [remaining, setRemaining] = useState<number | null>(null)
  const onFinishRef = useRef(onFinish)
  onFinishRef.current = onFinish

  useEffect(() => {
    if (endAt === null) return
    let finished = false
    const tick = () => {
      if (finished) return
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0) {
        finished = true
        setEndAt(null)
        onFinishRef.current()
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [endAt])

  // 休憩を始める。0秒以下なら休憩しない
  const start = useCallback((seconds: number) => {
    if (seconds <= 0) {
      setEndAt(null)
      setRemaining(null)
      return
    }
    setEndAt(Date.now() + seconds * 1000)
    setRemaining(seconds)
  }, [])

  // 休憩中なら延ばす
  const extend = useCallback((seconds: number) => {
    setEndAt((e) => (e === null ? e : e + seconds * 1000))
    setRemaining((r) => (r === null || r === 0 ? r : r + seconds))
  }, [])

  // 休憩を終える（スキップ・次の操作・中止）
  const clear = useCallback(() => {
    setEndAt(null)
    setRemaining(null)
  }, [])

  return { remaining, isResting: endAt !== null, start, extend, clear }
}
