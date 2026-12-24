import { isAuthError } from '../api/errors'
import { getValue, setValue } from './store'

// 取得できたら端末に控え、通信できないときは控えを返す
export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const value = await load()
    await setValue(key, value).catch(() => {})
    return value
  } catch (error) {
    if (isAuthError(error)) throw error
    const saved = await getValue<T>(key).catch(() => undefined)
    if (saved !== undefined) return saved
    throw error
  }
}
