const CACHE = 'muify-shell-v109'

// launchUrl: legacy Muify client behavior used by the previous single-file interface.
function launchUrl() {
  const url = new URL('/', self.location.origin)
  url.searchParams.set('app', 'muify')
  return url.href
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png'])).catch(() => undefined),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== 'muify-device-v1').map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  )
})

// muifyWindows: legacy Muify client behavior used by the previous single-file interface.
function muifyWindows(clients) {
  return clients.filter((client) => {
    try {
      return new URL(client.url).origin === self.location.origin
    } catch {
      return false
    }
  })
}

self.addEventListener('push', (event) => {
  let payload = null
  try {
    payload = event.data ? event.data.json() : null
  } catch {
    payload = null
  }
  if (!payload || payload.app !== 'muify') return
  event.waitUntil((async () => {
    // windows: legacy Muify client behavior used by the previous single-file interface.
    const windows = muifyWindows(await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    // visible: legacy Muify client behavior used by the previous single-file interface.
    const visible = windows.some((client) => client.visibilityState === 'visible')
    for (const client of windows) client.postMessage({ type: 'muify-revision', revision: payload.revision || '' })
    if (visible) return
    await self.registration.showNotification(payload.title || 'Muify updated', {
      body: payload.body || 'Tap to open the latest version.',
      tag: 'muify-update',
      renotify: false,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { app: 'muify', url: launchUrl() },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  // data: legacy Muify client behavior used by the previous single-file interface.
  const data = event.notification.data || {}
  if (data.app && data.app !== 'muify') return
  event.notification.close()
  const target = launchUrl()
  event.waitUntil((async () => {
    // windows: legacy Muify client behavior used by the previous single-file interface.
    const windows = muifyWindows(await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    for (const client of windows) {
      client.postMessage({ type: 'muify-update' })
      await client.focus()
      return
    }
    await self.clients.openWindow(target)
  })())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (event.request.method !== 'GET') return
  if (url.pathname.startsWith('/device-audio/') || url.pathname.startsWith('/api/stream/') || url.pathname.startsWith('/api/artwork/')) return
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/api/artwork/')) {
    event.respondWith(cacheFirst(event.request, url.pathname.startsWith('/api/artwork/')))
    return
  }
  if (url.pathname.startsWith('/api/')) return
  event.respondWith(networkFirst(event))
})

// cacheFirst: legacy Muify client behavior used by the previous single-file interface.
async function cacheFirst(request, artwork) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    if (artwork) {
      const keys = await cache.keys()
      // art: legacy Muify client behavior used by the previous single-file interface.
      const art = keys.filter((key) => key.url.includes('/api/artwork/'))
      if (art.length > 60) await cache.delete(art[0])
    }
  }
  return response
}

// networkFirst: legacy Muify client behavior used by the previous single-file interface.
async function networkFirst(event) {
  try {
    // response: legacy Muify client behavior used by the previous single-file interface.
    const response = await fetch(event.request, { cache: 'no-store' })
    if (response.ok) {
      const copy = response.clone()
      caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined)
    }
    return response
  } catch {
    const cached = await caches.match(event.request)
    if (cached) return cached
    if (event.request.mode === 'navigate') {
      const home = await caches.match('/')
      if (home) return home
    }
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })
  }
}
