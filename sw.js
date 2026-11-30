const SHELL = 'senak-shell-v87';
const ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/styles.css?v=87',
  '/app.js',
  '/app.js?v=87',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-192.png?v=87',
  '/icons/icon-512.png',
  '/icons/icon-512.png?v=87',
  '/icons/apple-touch-icon.png',
  '/icons/apple-touch-icon.png?v=87',
];

self.addEventListener('install', (event) => {
  // Activate quietly. The in-app Update banner is controlled by BUILD_ID, not SW waiting.
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => {
      if (key === SHELL) return false;
      if (key.startsWith('senak-session-') || key.startsWith('songkeep-session-')) return false;
      if (key.startsWith('senak-offline-') || key.startsWith('songkeep-offline-')) return false;
      if (key.startsWith('senak-audio-') || key.startsWith('songkeep-audio-')) return false;
      return true;
    }).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Never intercept song audio. Phones stream it with range requests, and a
  // service worker in the middle is what makes playback go silent.
  if (/^\/api\/songs\/[0-9a-f]{32}\/audio\/?$/.test(url.pathname)) return;
  if (url.pathname.startsWith('/api/')) return;

  // HTML navigations: network-first so Refresh / new builds land immediately.
  const isDocument = event.request.mode === 'navigate'
    || url.pathname === '/'
    || url.pathname.endsWith('.html');
  if (isDocument) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const response = await fetch(event.request);
        if (response.ok) cache.put(event.request, response.clone());
        return response;
      } catch (_) {
        return (await cache.match(event.request))
          || (await cache.match('/index.html'))
          || Response.error();
      }
    })());
    return;
  }

  // Static assets: cache-first, refresh in the background.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const cached = await cache.match(event.request) || await cache.match(url.pathname + url.search) || await cache.match(url.pathname);
    // networkPromise: legacy Muify client behavior used by the previous single-file interface.
    const networkPromise = fetch(event.request).then((response) => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    }).catch(() => null);
    if (cached) {
      networkPromise.catch(() => {});
      return cached;
    }
    const response = await networkPromise;
    if (response) return response;
    throw new Error('Offline and no cached response');
  })());
});
