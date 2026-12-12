// Regression tests for Jam leave lifecycle, control release, and buffer-preserving sync.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'

const jamPath = fileURLToPath(new URL('../src/jam.ts', import.meta.url))
const playerPath = fileURLToPath(new URL('../src/player.ts', import.meta.url))

const bundle = await rolldown({
  input: jamPath,
  plugins: [{
    name: 'jam-test-boundaries',
    resolveId(source, importer) {
      if ((importer === jamPath || importer === playerPath) && ['./api', './cache', './offline', './session'].includes(source)) {
        return '\0test:' + source
      }
    },
    load(id) {
      if (id === '\0test:./api') {
        return `
          export const isConnectionError = error => error?.status === 503
          export async function api(path, options) {
            globalThis.apiCalls.push({ path, method: options?.method || 'GET', body: options?.body ? JSON.parse(options.body) : null })
            if (typeof globalThis.apiHandler === 'function') return globalThis.apiHandler(path, options)
            if (String(path).startsWith('/api/recommendations/next')) {
              return { recommendations: (globalThis.recommendations || []).map((track) => ({ track, videoId: track.videoId })) }
            }
            if (path.includes('/playback-settings')) return { prefetch_enabled: false, prefetch_bytes: 131072 }
            if (path === '/api/listening-events') return { ok: true }
            if (path.includes('/play')) return { historyId: 'hist-1' }
            return { ok: true }
          }`
      }
      if (id === '\0test:./cache') return 'export function invalidate(){}'
      if (id === '\0test:./offline') return 'export async function deviceAudioUrl(){return null}'
      if (id === '\0test:./session') return 'export const useSession={getState:()=>({user:{id:"u-guest",username:"guest"},settings:{autoDownload:true}})}'
    },
  }],
})
const { output } = await bundle.generate({ format: 'esm' })
await bundle.close()

const saved = new Map()
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) }
globalThis.window = Object.assign(new EventTarget(), {
  localStorage: globalThis.localStorage,
  location: { protocol: 'https:', host: 'muify.test', href: 'https://muify.test/jam/ABC123', origin: 'https://muify.test' },
  setTimeout,
  clearTimeout,
})
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true })

class FakeWebSocket {
  static OPEN = 1
  static CLOSED = 3
  readyState = FakeWebSocket.OPEN
  sent = []
  closed = false
  constructor(url) {
    this.url = url
    globalThis.sockets.push(this)
  }
  send(data) {
    this.sent.push(JSON.parse(String(data)))
  }
  close() {
    this.closed = true
    this.readyState = FakeWebSocket.CLOSED
  }
  deliver(payload) {
    this.onmessage?.({ data: JSON.stringify(payload) })
  }
}
globalThis.WebSocket = FakeWebSocket
globalThis.sockets = []
globalThis.apiCalls = []
globalThis.recommendations = Array.from({ length: 10 }, (_, idx) => ({
  id: `rec-${idx}`,
  videoId: `recvideo00${idx}`,
  title: `Rec ${idx}`,
  artist: 'Auto',
  album: '',
  duration: 180,
  status: 'ready',
  streamUrl: `/api/stream/rec-${idx}?t=rec`,
}))

const playerBundle = await rolldown({
  input: playerPath,
  plugins: [{
    name: 'player-expose',
    resolveId(source, importer) {
      if (importer === playerPath && ['./api', './cache', './offline', './session'].includes(source)) {
        return '\0test:' + source
      }
      if (source === './jamBridge') return fileURLToPath(new URL('../src/jamBridge.ts', import.meta.url))
    },
    load(id) {
      if (id === '\0test:./api') {
        return `
          export const isConnectionError = () => false
          export async function api(path, options) {
            globalThis.apiCalls.push({ path, method: options?.method || 'GET' })
            if (String(path).startsWith('/api/recommendations/next')) {
              return { recommendations: (globalThis.recommendations || []).map((track) => ({ track, videoId: track.videoId })) }
            }
            if (path.includes('/playback-settings')) return { prefetch_enabled: false, prefetch_bytes: 131072 }
            return { ok: true, historyId: 'h1' }
          }`
      }
      if (id === '\0test:./cache') return 'export function invalidate(){}'
      if (id === '\0test:./offline') return 'export async function deviceAudioUrl(){return null}'
      if (id === '\0test:./session') return 'export const useSession={getState:()=>({user:{id:"u-guest"},settings:{autoDownload:true}})}'
    },
  }],
})
await playerBundle.close()

// Bundle both jam.ts and player.ts into a single module graph so they share usePlayer and jamBridge.
const combinedBundle = await rolldown({
  input: '\0entry',
  plugins: [{
    name: 'combined-jam-player',
    resolveId(source, importer) {
      if (source === '\0entry') return source
      if ((importer === jamPath || importer === playerPath) && ['./api', './cache', './offline', './session'].includes(source)) {
        return '\0test:' + source
      }
    },
    load(id) {
      if (id === '\0entry') {
        return `export { useJam } from ${JSON.stringify(jamPath)}\nexport { usePlayer } from ${JSON.stringify(playerPath)}`
      }
      if (id === '\0test:./api') {
        return `
          export const isConnectionError = error => error?.status === 503
          export async function api(path, options) {
            globalThis.apiCalls.push({ path, method: options?.method || 'GET', body: options?.body ? JSON.parse(options.body) : null })
            if (typeof globalThis.apiHandler === 'function') return globalThis.apiHandler(path, options)
            if (String(path).startsWith('/api/recommendations/next')) {
              return { recommendations: (globalThis.recommendations || []).map((track) => ({ track, videoId: track.videoId })) }
            }
            if (path.includes('/playback-settings')) return { prefetch_enabled: false, prefetch_bytes: 131072 }
            if (path === '/api/listening-events') return { ok: true }
            if (path.includes('/play')) return { historyId: 'hist-1' }
            return { ok: true }
          }`
      }
      if (id === '\0test:./cache') return 'export function invalidate(){}'
      if (id === '\0test:./offline') return 'export async function deviceAudioUrl(){return null}'
      if (id === '\0test:./session') return 'export const useSession={getState:()=>({user:{id:"u-guest",username:"guest"},settings:{autoDownload:true}})}'
    },
  }],
})
const { output: combinedOut } = await combinedBundle.generate({ format: 'esm' })
await combinedBundle.close()

const { useJam, usePlayer } = await import('data:text/javascript;base64,' + Buffer.from(combinedOut[0].code).toString('base64'))

class Media extends EventTarget {
  dataset = {}
  volume = 1
  preload = ''
  duration = 200
  readyState = 4
  paused = true
  seeking = false
  ended = false
  error = null
  buffered = { length: 1, start: () => 0, end: () => 200 }
  playbackRate = 1
  srcAssignments = []
  timeAssignments = []
  _time = 0
  _src = ''
  set src(v) {
    this._src = new URL(v, window.location.href).href
    this.srcAssignments.push(this._src)
    this.error = null
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  }
  get src() { return this._src }
  get currentTime() { return this._time }
  set currentTime(v) {
    this._time = v
    this.timeAssignments.push(v)
    this.seeking = true
    this.dispatchEvent(new Event('seeking'))
    queueMicrotask(() => {
      this.seeking = false
      this.dispatchEvent(new Event('seeked'))
    })
  }
  play() {
    this.readyState = 4
    this.paused = false
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }
  pause() {
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }
  removeAttribute(name) {
    if (name === 'src') this._src = ''
  }
  load() {
    this.readyState = 0
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function makeRoom(overrides = {}) {
  const now = Date.now()
  return {
    code: 'ABC123',
    hostId: 'u-host',
    hostName: 'Host',
    isHost: false,
    guestsCanControl: false,
    canControl: false,
    queue: [
      {
        id: 'track-1',
        videoId: 'aaaaaaaaaaa',
        title: 'Midnight Groove',
        artist: 'Synth Wave',
        album: 'Night',
        duration: 200,
        status: 'ready',
        streamUrl: '/api/stream/track-1?t=token-v1',
      },
    ],
    index: 0,
    isPlaying: true,
    positionMs: 25000,
    updatedAtMs: now,
    version: 1,
    participants: [
      { id: 'u-host', username: 'host', displayName: 'Host', isHost: true, client: 'web' },
      { id: 'u-guest', username: 'guest', displayName: 'Guest', isHost: false, client: 'web' },
    ],
    participantCount: 2,
    ...overrides,
  }
}

test('leaving a Jam removes all Jam control immediately and ignores late WebSocket state frames', async () => {
  globalThis.sockets = []
  globalThis.apiCalls = []
  const media = new Media()
  usePlayer.getState().bind(media)

  const initialRoom = makeRoom()
  globalThis.apiHandler = async (path) => {
    if (path === '/api/jam/ABC123') return { room: initialRoom, serverTimeMs: Date.now() }
    if (path === '/api/jam/ABC123/leave') return { ok: true, ended: false }
    return { ok: true }
  }

  await useJam.getState().joinJam('ABC123')
  await wait(20)

  assert.equal(useJam.getState().room?.code, 'ABC123')
  const ws = globalThis.sockets.at(-1)
  ws.onopen?.()
  assert.equal(useJam.getState().connected, true)

  // While in Jam with host-only controls, guest toggle is blocked locally.
  usePlayer.getState().toggle()
  assert.equal(useJam.getState().error, 'Only the host can control playback right now.')
  assert.equal(media.paused, false)

  // Guest leaves the Jam.
  await useJam.getState().leaveJam()
  assert.equal(useJam.getState().room, null)
  assert.equal(useJam.getState().connected, false)
  assert.ok(ws.sent.some((m) => m.type === 'leave'), 'leave message sent over WebSocket')
  assert.ok(globalThis.apiCalls.some((c) => c.path === '/api/jam/ABC123/leave' && c.method === 'POST'))

  // A late in-flight state frame from the host must NOT resurrect the Jam or control playback.
  const srcCountBefore = media.srcAssignments.length
  ws.deliver({
    type: 'state',
    serverTimeMs: Date.now(),
    room: makeRoom({ version: 2, isPlaying: false, positionMs: 90000 }),
  })
  await wait(10)
  assert.equal(useJam.getState().room, null)
  assert.equal(media.srcAssignments.length, srcCountBefore)
  assert.equal(media.paused, false)

  // Local player controls now work directly without Jam interception.
  usePlayer.getState().toggle()
  assert.equal(media.paused, true)
  usePlayer.getState().toggle()
  assert.equal(media.paused, false)
})

test('Jam playback suppresses recommendations and never reloads or re-buffers an already-loaded song on sync or queue additions', async () => {
  globalThis.sockets = []
  globalThis.apiCalls = []
  const media = new Media()
  usePlayer.getState().bind(media)

  const initialRoom = makeRoom({ guestsCanControl: true, canControl: true })
  globalThis.apiHandler = async (path) => {
    if (path === '/api/jam/ABC123') return { room: initialRoom, serverTimeMs: Date.now() }
    if (path === '/api/jam/ABC123/leave') return { ok: true, ended: false }
    if (String(path).startsWith('/api/recommendations/next')) {
      return { recommendations: globalThis.recommendations.map((track) => ({ track, videoId: track.videoId })) }
    }
    return { ok: true }
  }

  await useJam.getState().joinJam('ABC123')
  await wait(30)

  const ws = globalThis.sockets.at(-1)
  ws.onopen?.()
  try {
    // Recommendations must NOT be fetched or appended during an active Jam.
  assert.equal(
    globalThis.apiCalls.some((c) => String(c.path).startsWith('/api/recommendations/next')),
    false,
    'recommendations API must not run during active Jam',
  )
  assert.equal(usePlayer.getState().queue.length, 1)
  assert.equal(media.srcAssignments.length, 1)
  assert.equal(usePlayer.getState().waiting, false)

  // Simulate passive 10s sync heartbeat with a different streamUrl token and minor drift (< 3.5s).
  media._time = 35
  const seeksBefore = media.timeAssignments.length
  ws.deliver({
    type: 'state',
    serverTimeMs: Date.now(),
    room: makeRoom({
      version: 1,
      positionMs: 36500,
      updatedAtMs: Date.now(),
      queue: [
        {
          ...initialRoom.queue[0],
          streamUrl: '/api/stream/track-1?t=token-v2-different',
        },
      ],
    }),
  })
  await wait(20)
  assert.equal(media.srcAssignments.length, 1, 'passive sync must not reload audio.src')
  assert.equal(media.timeAssignments.length, seeksBefore, 'passive sync with small drift must not seek')
  assert.equal(usePlayer.getState().waiting, false, 'passive sync must not trigger buffering')

  // Another participant adds a second track to the Jam queue while track 0 is playing.
  ws.deliver({
    type: 'state',
    serverTimeMs: Date.now(),
    room: makeRoom({
      version: 2,
      positionMs: 36600,
      updatedAtMs: Date.now(),
      queue: [
        {
          ...initialRoom.queue[0],
          streamUrl: '/api/stream/track-1?t=token-v3-different',
        },
        {
          id: 'track-2',
          videoId: 'bbbbbbbbbbb',
          title: 'Guest Pick',
          artist: 'Indie',
          album: '',
          duration: 185,
          status: 'ready',
          streamUrl: '/api/stream/track-2?t=token-t2',
        },
      ],
    }),
  })
  await wait(20)
  assert.equal(usePlayer.getState().queue.length, 2, 'shared queue updated in place')
  assert.equal(media.srcAssignments.length, 1, 'adding a song to Jam queue must NOT reload active audio.src')
  assert.equal(usePlayer.getState().waiting, false, 'adding a song to Jam queue must NOT trigger buffering')

  // Natural track end notifies the Jam server via track_ended.
  media._time = 199.9
  media.dispatchEvent(new Event('ended'))
  assert.ok(
    ws.sent.some((m) => m.type === 'track_ended' && m.index === 0),
    'natural end during Jam notifies server with track_ended',
  )
  } finally {
    await useJam.getState().leaveJam()
  }
})
