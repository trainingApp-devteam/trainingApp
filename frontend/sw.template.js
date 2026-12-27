// 画面のファイルを端末にキャッシュする。APIの応答はキャッシュしない。
// ビルド時に版とファイル一覧を埋め込む（vite.config.js）
const VERSION = __VERSION__
const FILES = __FILES__
const CACHE = `trainingapp-${VERSION}`

const url = (file) => new URL(file, self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(url(file), { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('trainingapp-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()))
})

// 利用者が「更新する」を押したときだけ、新しい版に切り替える
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const target = new URL(request.url)
  if (request.method !== 'GET' || target.origin !== self.location.origin || target.pathname.includes('/api/')) return
  // プライバシーポリシーは、アプリではない静的なページ。ページ移動でも、アプリ本体（index.html）を返さず、そのまま配信させる
  if (target.pathname.endsWith('/privacy.html')) return
  const key = request.mode === 'navigate' ? url('index.html') : request
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(key, { ignoreVary: true })) || fetch(request)))
})
