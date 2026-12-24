// ログイン状態の控え。通信できないときやサーバーの起動待ちでも、記録画面を開けるようにする
import type { Account } from '../api/auth'
import { clearAll, deleteValue, getValue, listKeys, setValue } from './store'
import { discardOtherUsers, flushOutbox, refreshOutbox } from './outbox'

const ACCOUNT = 'account'

export const loadAccount = () => getValue<Account>(ACCOUNT).catch(() => undefined)

async function dropCaches() {
  for (const key of await listKeys()) {
    if (!key.startsWith('queue:')) await deleteValue(key)
  }
}

export async function rememberAccount(account: Account): Promise<void> {
  const before = await loadAccount()
  if (before && before.id !== account.id) await dropCaches()
  await setValue(ACCOUNT, account)
  await discardOtherUsers(account.id)
  void flushOutbox()
}

// 認証が切れた: 送信待ちだけを残す
export async function forgetAccount(): Promise<void> {
  await dropCaches()
  await refreshOutbox()
}

// ログアウト・利用者の削除: すべて消す
export async function wipeDevice(): Promise<void> {
  await clearAll()
  await refreshOutbox({ needsLogin: false, sentCount: 0 })
}
