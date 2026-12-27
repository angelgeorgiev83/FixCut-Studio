/**
 * FixCut Studio v4.0 — Offline-First Service Worker (GitHub Pages съвместим)
 * Всички модули, стилове и локалният Three.js се кешират при инсталация.
 */

const CACHE_NAME = 'fixcut-studio-v4.43.1-cache';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/theme.css',
  './css/layout.css',
  './vendor/three.module.min.js',
  './js/main.js',
  './js/core/materials.js',
  './js/core/templates.js',
  './js/core/store.js',
  './js/core/geometry.js',
  './js/core/validator.js',
  './js/core/drilling.js',
  './js/core/designStudio.js',
  './js/ai/kitchenAi.js',
  './js/nesting/guillotine.js',
  './js/pricing/pricing.js',
  './js/legal/legal.js',
  './js/export/exporters.js',
  './js/cad2d/cad2d.js',
  './js/cad3d/cad3d.js',
  './js/ui/ui.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map((url) =>
          fetch(new Request(url, { cache: 'no-store' }))
            .then((res) => (res && res.ok ? cache.put(url, res) : null))
            .catch(() => null)
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Навигация: Stale-While-Revalidate / Cache fallback за мигновено зареждане офлайн
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // JS и CSS модули: Network-first с мигновен Cache fallback офлайн (гарантира винаги актуална версия)
  if (url.pathname.endsWith('.js') && !url.pathname.includes('/vendor/') || url.pathname.endsWith('.css')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // Тежки статични ресурси (Three.js, икони, манифест): Cache-first с { ignoreSearch: true }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
