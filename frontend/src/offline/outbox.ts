// 送信待ちの記録。保存はいったん端末に入れてから送り、サーバーが受け付けた時点で消す。
// 二重に保存されないよう、記録ごとに端末で作った識別子（clientRequestId）を付けて送る
import { getCurrentAccount } from '../api/auth'
import { ApiError, isAuthError } from '../api/errors'
import { createRecord, withCalorieEstimates } from '../api/records'
import type { RecordItem } from '../api/records'
import { deleteValue, getValue, listKeys, setValue } from './store'

const PREFIX = 'queue:'

export type Pending = {
  id: string
  userId: number
  createdAt: string
  record: Omit<RecordItem, 'id'>
  bodyWeightKg: number | null
  // サーバーが受け付けなかった理由。利用者が破棄するまで残す
  error?: string
}

export type OutboxState = { items: Pending[]; needsLogin: boolean; sentCount: number }

let state: OutboxState = { items: [], needsLogin: false, sentCount: 0 }
const listeners = new Set<() => void>()
export const getOutboxState = () => state
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

async function readAll(): Promise<Pending[]> {
  const keys = (await listKeys()).filter((key) => key.startsWith(PREFIX))
  const items = await Promise.all(keys.map((key) => getValue<Pending>(key)))
  return items.filter((item): item is Pending => Boolean(item)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function refreshOutbox(changes: Partial<OutboxState> = {}): Promise<void> {
  state = { ...state, ...changes, items: await readAll().catch(() => []) }
  listeners.forEach((listener) => listener())
}

function newId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

export async function discard(id: string): Promise<void> {
  await deleteValue(PREFIX + id)
  await refreshOutbox()
}

// 別の利用者の送信待ちは残さない
export async function discardOtherUsers(userId: number): Promise<void> {
  for (const item of await readAll()) {
    if (item.userId !== userId) await deleteValue(PREFIX + item.id)
  }
  await refreshOutbox({ needsLogin: false })
}

async function send(): Promise<void> {
  const items = (await readAll()).filter((item) => !item.error)
  if (items.length === 0) return refreshOutbox()
  let userId: number
  try {
    // 送る前に、ログイン中の利用者を確かめる
    userId = (await getCurrentAccount()).id
  } catch (error) {
    return refreshOutbox(isAuthError(error) ? { needsLogin: true } : {})
  }
  for (const item of items.filter((i) => i.userId === userId)) {
    try {
      const sets = await withCalorieEstimates(item.record.sets, item.bodyWeightKg)
      await createRecord({ ...item.record, sets }, item.id)
      await deleteValue(PREFIX + item.id)
      await refreshOutbox({ needsLogin: false, sentCount: state.sentCount + 1 })
    } catch (error) {
      if (isAuthError(error)) return refreshOutbox({ needsLogin: true })
      // 内容が原因で受け付けられないものは理由を残し、次の記録へ進む。それ以外は後で送り直す
      if (error instanceof ApiError && (error.status === 400 || error.status === 404)) {
        await setValue(PREFIX + item.id, { ...item, error: error.message })
        continue
      }
      break
    }
  }
  await refreshOutbox()
}

let running: Promise<void> = Promise.resolve()

// 同時に呼ばれても1件ずつ順に送る
export function flushOutbox(): Promise<void> {
  running = running.then(send).catch(() => {})
  return running
}

export const SAVE_WAIT_MS = 5000

// 端末に入れてから送る。待ち時間内に送れなければ 'queued'。内容が受け付けられなければ例外にする
export async function saveThroughOutbox(userId: number, record: Omit<RecordItem, 'id'>, bodyWeightKg: number | null): Promise<'sent' | 'queued'> {
  const item: Pending = { id: newId(), userId, createdAt: new Date().toISOString(), record, bodyWeightKg }
  await setValue(PREFIX + item.id, item)
  await refreshOutbox()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([flushOutbox(), new Promise<void>((resolve) => { timer = setTimeout(resolve, SAVE_WAIT_MS) })])
  clearTimeout(timer)
  const left = await getValue<Pending>(PREFIX + item.id)
  if (!left) return 'sent'
  if (left.error) {
    await discard(item.id)
    throw new Error(left.error)
  }
  return 'queued'
}
