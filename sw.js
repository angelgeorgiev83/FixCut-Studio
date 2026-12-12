const CACHE_NAME = 'fixcut-studio-v3.0-cache';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_NAME).then(c => Promise.all(ASSETS.map(u => fetch(new Request(u, {cache:'no-store'})).then(r => r && r.ok ? c.put(u, r) : null).catch(() => null)))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    e.respondWith(fetch(req.url, {cache:'no-store'}).then(r => { if (r && r.ok) { const cl = r.clone(); caches.open(CACHE_NAME).then(c => c.put('./index.html', cl)); } return r; }).catch(() => caches.match('./index.html').then(r => r || caches.match(req))));
    return;
  }
  e.respondWith(caches.match(req).then(c => c || fetch(req)));
});
