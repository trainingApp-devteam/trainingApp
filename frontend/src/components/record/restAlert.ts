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

// 利用者の操作の中で呼ぶ。許可されたら true
export async function requestNotifyPermission(): Promise<boolean> {
  if (!canNotify()) return false
  try {
    if (Notification.permission === 'granted') return true
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

const title = '休憩終了'
const options = { body: '次のセットを始めましょう', tag: 'rest-end' }

export async function alertRestEnd() {
  if (loadAlert('vibrate') && canVibrate()) {
    try { navigator.vibrate([300, 150, 300]) } catch { /* 振動できない */ }
  }
  if (!loadAlert('notify') || !canNotify() || Notification.permission !== 'granted') return
  try {
    // Android の Chrome は Service Worker 経由でしか通知を出せない
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) await registration.showNotification(title, options)
    else new Notification(title, options)
  } catch {
    // 通知できない環境では音と振動だけ
  }
}
