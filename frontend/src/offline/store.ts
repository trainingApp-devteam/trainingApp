// オフライン用に端末へ置くデータの保存先（IndexedDB）。使えない環境（テスト・一部のプライベートモード）はメモリに置く。
// パスワード・セッション・CSRFトークンは置かない

const DB_NAME = 'trainingapp'
const STORE = 'kv'
const memory = new Map<string, unknown>()

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    try {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => { request.result.createObjectStore(STORE) }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): (db: IDBDatabase) => Promise<T> {
  return (db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function getValue<T>(key: string): Promise<T | undefined> {
  const db = await open()
  if (!db) return memory.get(key) as T | undefined
  return run<T>('readonly', (store) => store.get(key))(db)
}

export async function setValue(key: string, value: unknown): Promise<void> {
  const db = await open()
  if (!db) { memory.set(key, value); return }
  await run('readwrite', (store) => store.put(value, key))(db)
}

export async function deleteValue(key: string): Promise<void> {
  const db = await open()
  if (!db) { memory.delete(key); return }
  await run('readwrite', (store) => store.delete(key))(db)
}

export async function listKeys(): Promise<string[]> {
  const db = await open()
  if (!db) return [...memory.keys()]
  return (await run('readonly', (store) => store.getAllKeys())(db)).map(String)
}

export async function clearAll(): Promise<void> {
  const db = await open()
  if (!db) { memory.clear(); return }
  await run('readwrite', (store) => store.clear())(db)
}
