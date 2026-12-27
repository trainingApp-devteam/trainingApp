// ログイン状態の確認。サーバーが答えられないあいだは、間隔を空けて確かめ直す
import { Account, getCurrentAccount } from '../api/auth'
import { isServerUnavailable } from '../api/errors'

// 再起動や起動待ちは1分ほどで終わるため、はじめは短い間隔にする
const RETRY_DELAYS_MS = [3000, 5000, 10000, 30000]

type Handlers = {
  onAccount: (account: Account) => void
  // サーバーは答えたが、本人の情報を返さなかった（ログインしていないなど）
  onRejected: (error: unknown) => void
  // サーバーが答えられない。true を返すと、時間をおいて確かめ直す。isStale は、待つあいだに結果が不要になったかを返す
  onUnavailable: (isStale: () => boolean) => boolean | Promise<boolean>
}

export function createSessionCheck({ onAccount, onRejected, onUnavailable }: Handlers) {
  // 古い問い合わせの結果で、新しい状態を上書きしないための番号
  let generation = 0
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    generation++
    clearTimeout(timer)
    timer = undefined
  }

  function run() {
    cancel()
    const mine = generation
    const isStale = () => mine !== generation
    getCurrentAccount().then((account) => {
      if (isStale()) return
      attempts = 0
      onAccount(account)
    }).catch(async (error) => {
      if (isStale()) return
      if (!isServerUnavailable(error)) return onRejected(error)
      if (!(await onUnavailable(isStale)) || isStale()) return
      timer = setTimeout(run, RETRY_DELAYS_MS[Math.min(attempts++, RETRY_DELAYS_MS.length - 1)])
    })
  }

  // 確かめ直しを待っているときだけ、すぐに問い合わせる（通信が戻ったとき）
  function retryNow() {
    if (timer !== undefined) run()
  }

  return { run, retryNow, cancel }
}
