import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'

const handlers = {}
const opened = []
vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
  self: {
    location: { origin: 'https://naifsiam-server.tail1a7d63.ts.net:10000' },
    registration: { scope: 'https://naifsiam-server.tail1a7d63.ts.net:10000/', showNotification: async () => undefined },
    clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async (url) => { opened.push(url) } },
    skipWaiting: () => undefined,
    addEventListener: (name, handler) => { handlers[name] = handler },
  },
  URL,
  Response,
  caches: { open: async () => ({ addAll: async () => undefined, put: async () => undefined, match: async () => undefined, keys: async () => [] }), keys: async () => [], delete: async () => undefined, match: async () => undefined },
  fetch: async () => new Response('ok'),
})

test('a notification tap opens Muify on its own port', async () => {
  let work
  handlers.notificationclick({
    notification: { data: {}, close() {} },
    waitUntil(promise) { work = promise },
  })
  await work
  assert.equal(opened[0], 'https://naifsiam-server.tail1a7d63.ts.net:10000/?app=muify')
})

const choicePath = fileURLToPath(new URL('../src/notifyChoice.ts', import.meta.url))
const bundle = await rolldown({ input: choicePath })
const { output } = await bundle.generate({ format: 'esm' })
await bundle.close()
const { shouldAskForUpdateNotices } = await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'))

test('an earlier allow is remembered when the browser does not report permission as granted', () => {
  assert.equal(shouldAskForUpdateNotices('default', 'granted'), false)
  assert.equal(shouldAskForUpdateNotices('default', 'later'), false)
  assert.equal(shouldAskForUpdateNotices('granted', null), false)
  assert.equal(shouldAskForUpdateNotices('default', null), true)
})

test('subscription APIs and protected media bypass the service-worker response cache', () => {
  for (const path of ['/api/subscription/status', '/api/subscription/history', '/api/admin/subscribers', '/api/stream/song?t=token', '/api/artwork/song']) {
    let handled = false
    handlers.fetch({ request: new Request(`https://naifsiam-server.tail1a7d63.ts.net:10000${path}`), respondWith() { handled = true } })
    assert.equal(handled, false, path)
  }
})
