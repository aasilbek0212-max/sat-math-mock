/* SAT math mock: service worker. It lets phones install the app and opens it quickly.
   Pages always come from the network first, so students see the newest version. */
const CACHE = 'satm-v17';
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

// reminders: a notification when a mock was left unfinished, plus a badge on the app icon where the phone supports it
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (err) { m = {}; }
  const title = m.title || 'Your SAT mock is waiting';
  const opts = { body: m.body || 'Pick up right where you left off.', icon: '/icon-192.png', badge: '/icon-192.png', tag: m.tag || 'satm', renotify: true, data: { url: m.url || '/' } };
  const badge = self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge(m.badge || 1).catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([self.registration.showNotification(title, opts), badge]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (new URL(c.url).origin === self.location.origin && 'focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
