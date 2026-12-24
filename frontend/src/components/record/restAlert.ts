// 休憩の終わりを、音に加えて端末の振動とブラウザー通知で知らせる。
// どの端末でも使えるとは限らないため、非対応・失敗のときは何もしない（音だけになる）

export type AlertKind = 'vibrate' | 'notify'

const keys: Record<AlertKind, string> = { vibrate: 'trainingApp.restVibrate', notify: 'trainingApp.restNotify' }
// 振動は許可が要らないので初期値オン。通知は利用者がオンにしたときに許可を求めるので初期値オフ
const defaults: Record<AlertKind, boolean> = { vibrate: true, notify: false }

export function loadAlert(kind: AlertKind): boolean {
  try {
    const saved = localStorage.getItem(keys[kind])
    return saved === null ? defaults[kind] : saved === '1'
  } catch {
    return defaults[kind]
  }
}

export function saveAlert(kind: AlertKind, enabled: boolean) {
  try { localStorage.setItem(keys[kind], enabled ? '1' : '0') } catch { /* 保存できなくても実行は続ける */ }
}

export const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
export const canNotify = () => typeof window !== 'undefined' && 'Notification' in window

// 通知用のService Worker（public/notify-sw.js）を登録して、使える状態になるまで待つ。使えなければ null。
// Android版Chromeなどは new Notification() が使えず、Service Worker経由でしか通知を出せない。
// 開発用モックや将来のオフライン対応のService Workerと重ならないよう、専用のスコープにする
export async function prepareNotification(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  try {
    const base = import.meta.env.BASE_URL
    const registration = await navigator.serviceWorker.register(`${base}notify-sw.js`, { scope: `${base}notify/` })
    const worker = registration.active ? null : registration.installing || registration.waiting
    if (!worker) return registration
    return await new Promise((resolve) => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated') resolve(registration)
        else if (worker.state === 'redundant') resolve(null)
      })
    })
  } catch {
    return null
  }
}

// 利用者の操作の中で呼ぶ。許可されたら true
export async function requestNotifyPermission(): Promise<boolean> {
  if (!canNotify()) return false
  try {
    const granted = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'
    // 休憩が終わる前に用意しておく（待たない）
    if (granted) void prepareNotification()
    return granted
  } catch {
    return false
  }
}

const title = '休憩終了'
// 同じtagで前の通知を置き換える。renotifyがないと2回目以降は音も振動もなく置き換わる（型定義に無いのでキャストする）
const options = { body: '次のセットを始めましょう', tag: 'rest-end', renotify: true } as NotificationOptions

export async function alertRestEnd() {
  if (loadAlert('vibrate') && canVibrate()) {
    try { navigator.vibrate([300, 150, 300]) } catch { /* 振動できない */ }
  }
  if (!loadAlert('notify') || !canNotify() || Notification.permission !== 'granted') return
  try {
    const registration = await prepareNotification()
    if (registration) await registration.showNotification(title, options)
    else new Notification(title, options)
  } catch {
    // 通知できない環境では音と振動だけ
  }
}
