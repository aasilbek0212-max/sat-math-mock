/* SAT math mock: service worker. It lets phones install the app and opens it quickly.
   Pages always come from the network first, so students see the newest version. */
const CACHE = 'satm-v6';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return; // live data, never cached
  if (req.mode === 'navigate' && url.origin === location.origin && url.pathname.startsWith('/admin')) return; // the owner's page is never saved
  if (req.mode === 'navigate') {
    // the app page: newest from the network, the saved copy when offline
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return r; }).catch(() => caches.match('/')));
    return;
  }
  if (url.hostname === 'cdn.jsdelivr.net' || (url.origin === location.origin && /\.(png|webmanifest)$/.test(url.pathname))) {
    // fonts and the math renderer: saved copy first, so they load fast
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })));
  }
});
