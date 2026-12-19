// Service worker: WebTorrent streaming (requests under ./webtorrent/) plus an
// offline cache for the app shell so the installed PWA opens instantly.
importScripts('./vendor/wt-sw.min.js')

const CACHE = 'swarm-shell-v2'
const SHELL = ['./', './index.html', './styles.css', './app.js', './vendor/webtorrent.min.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png']

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}))
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))))
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (url.href.startsWith(self.registration.scope + 'webtorrent/')) return // handled by WebTorrent
  // Network first, cache fallback: updates show up right away when online.
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)) }
      return res
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  )
})
