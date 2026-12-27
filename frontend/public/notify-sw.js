// 休憩終了の通知を出すためだけのService Worker。
// Android版Chromeなどは new Notification() が使えず、Service Worker経由でしか通知を出せない。
// ファイルのキャッシュや通信の書き換えはしない。
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // スコープは <base>notify/ なので、1つ上がアプリのトップ
  const appUrl = new URL('../', self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const app = windows.find((w) => w.url.startsWith(appUrl))
      return app ? app.focus() : self.clients.openWindow(appUrl)
    }),
  )
})
