// Service Worker の登録と、新しい版の知らせ。
// 開いてから画面をまだ操作していなければ、そのまま新しい版に切り替える（古い版を使い続けないため）。
// 操作した後は入力中の内容が消えないように、利用者が「更新する」を押したときに切り替える
let waiting: ServiceWorker | null = null
let touched = false
const listeners = new Set<() => void>()

export const hasUpdate = () => waiting !== null
export function subscribeUpdate(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function applyUpdate(): void {
  if (!waiting) return
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  waiting.postMessage('SKIP_WAITING')
}

function found(worker: ServiceWorker) {
  waiting = worker
  listeners.forEach((listener) => listener())
  if (!touched) applyUpdate()
}

export async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  for (const type of ['pointerdown', 'keydown', 'input']) {
    window.addEventListener(type, () => { touched = true }, { once: true, capture: true })
  }
  try {
    const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
    if (registration.waiting && navigator.serviceWorker.controller) found(registration.waiting)
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) found(worker)
      })
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {})
    })
  } catch {
    // 登録できなくても画面は使える
  }
}
