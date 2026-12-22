// 필름함: 다른 앱의 '공유'로 받은 zip을 처리하고, 앱 화면을 이 기기에 저장해 둔다.
// 저장해 둔 화면으로 바로 열고, 새 버전은 뒤에서 받아 둔다 (인터넷이 약하거나 끊겨도, 서버가 멈춰도 바로 열린다).
// 인터넷이 빠르면 잠깐(0.6초까지) 새 버전을 확인하고 열어서 업데이트도 바로 보인다.
const APP = 'filmchest-app'
const SHELL = ['./', './app.js', './style.css']
const DEV = location.port === '5199'
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(APP)
  await refresh().catch(() => {})
  await cache.addAll(['./manifest.webmanifest', './icon-192.png?v=2', './fonts/Archivo.woff2', './fonts/Archivo-Italic.woff2']).catch(() => {})
  await self.skipWaiting()
})()))

/** 앱 화면 세 파일을 함께 새로 받는다. 하나라도 못 받으면 지금 것을 그대로 쓴다 (서로 다른 버전이 섞이지 않게) */
let refreshing
function refresh() {
  refreshing ??= (async () => {
    try {
      const list = await Promise.all(SHELL.map(async (u) => {
        const res = await fetch(u, { cache: 'no-cache' })
        if (!res.ok || res.redirected) throw new Error(String(res.status))
        return [u, new Response(await res.blob(), { headers: res.headers })]
      }))
      const cache = await caches.open(APP)
      await Promise.all(list.map(([u, res]) => cache.put(u, res)))
    } finally { refreshing = undefined }
  })()
  return refreshing
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function keep(key, res) { await (await caches.open(APP)).put(key, res).catch(() => {}) }

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/apk') || url.pathname.startsWith('/bg-model/') || url.pathname.endsWith('.apk')) return
  const page = e.request.mode === 'navigate' && (url.pathname === '/' || url.pathname.endsWith('/index.html'))
  const shell = !DEV && (page || url.pathname === '/app.js' || url.pathname === '/style.css')
  if (shell) {
    const key = page ? './' : `.${url.pathname}`
    const news = page ? refresh().catch(() => {}) : undefined
    if (news) e.waitUntil(news)
    e.respondWith((async () => {
      const has = await caches.match(key)
      if (has && !news) return has
      if (has) {
        if (navigator.onLine) await Promise.race([news, wait(600)])
        return (await caches.match(key)) ?? has
      }
      return fetch(e.request)
    })())
    return
  }
  // 이름이 바뀌지 않는 글꼴·카메라 모형 그림: 있으면 저장본
  const fixed = !DEV && (url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/models/'))
  e.respondWith((async () => {
    if (fixed) { const hit = await caches.match(e.request); if (hit) return hit }
    try {
      const res = await fetch(e.request)
      // 402·5xx: 서버가 멈춘 것 → 저장본으로
      if (res.status === 402 || res.status >= 500) throw new Error(String(res.status))
      if (res.ok && res.status === 200) e.waitUntil(keep(e.request, res.clone()))
      return res
    } catch (err) {
      const hit = await caches.match(e.request.mode === 'navigate' && url.pathname === '/' ? './' : e.request, { ignoreSearch: true })
      if (hit) return hit
      throw err
    }
  })())
})
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return
  e.respondWith((async () => {
    const form = await e.request.formData()
    const files = form.getAll('files').filter((f) => f && typeof f !== 'string')
    const cache = await caches.open('filmchest-share')
    for (const k of await cache.keys()) await cache.delete(k)
    let i = 0
    for (const f of files) {
      await cache.put(`./shared/${i++}`, new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'scan.zip'), 'content-type': f.type || 'application/octet-stream' } }))
    }
    return Response.redirect('./?shared=1', 303)
  })())
})
