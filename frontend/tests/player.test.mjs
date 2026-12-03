// Exercise the actual player module with a controllable HTML media boundary.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'

const playerPath = fileURLToPath(new URL('../src/player.ts', import.meta.url))
const bundle = await rolldown({
  input: playerPath,
  plugins: [{ name: 'player-test-boundaries', resolveId(source, importer) {
    if (importer === playerPath && ['./api', './cache', './offline', './session'].includes(source)) return '\0test:' + source
  }, load(id) {
    if (id === '\0test:./api') return `
      export const isConnectionError = error => error?.status === 503
      export async function api(path, options) {
        globalThis.requests.push(path)
        if (globalThis.apiGate) await globalThis.apiGate()
        if (path === '/api/playback-position') {
          if (options?.method === 'PUT') {
            globalThis.checkpoints.push(JSON.parse(options.body))
            return { ok: true }
          }
          return globalThis.savedPlayback
        }
        if (path.includes('/tracks/') || path === '/api/downloads') {
          if (globalThis.serverDown) throw Object.assign(new Error('Service unavailable'), { status: 503 })
          return globalThis.workerUnavailable
            ? { track: { ...globalThis.fresh, status: 'pending', streamUrl: null },
                jobs: [{ trackId: globalThis.fresh.id, status: 'queued', progress: 0 }],
                worker: { state: 'unavailable', message: 'The download worker is unavailable. Your song is still queued.' } }
            : { track: globalThis.nextTrack || globalThis.fresh, jobs: [] }
        }
        if (path.includes('/playback-settings')) return { prefetch_enabled: false, prefetch_bytes: 131072 }
        if (String(path).startsWith('/api/recommendations/next')) {
          if (globalThis.recommendationError) throw new Error('recommendations unavailable')
          const tracks = typeof globalThis.recommendationFactory === 'function'
            ? globalThis.recommendationFactory(path)
            : (globalThis.recommendations || [])
          return { recommendations: tracks.map((track) => ({ track, videoId: track.videoId })) }
        }
        if (path === '/api/listening-events') {
          globalThis.events = globalThis.events || []
          if (options?.method === 'POST' && options.body) globalThis.events.push(JSON.parse(options.body))
          return { ok: true, id: 'event' }
        }
        return { historyId: 'history' }
      }`
    if (id === '\0test:./cache') return 'export function invalidate(){}'
    if (id === '\0test:./offline') return 'export async function deviceAudioUrl(){return null}'
    if (id === '\0test:./session') return 'export const useSession={getState:()=>({user:globalThis.playerUser,settings:{autoDownload:true}})}'
  }}],
})
const { output } = await bundle.generate({ format: 'esm' })
await bundle.close()
const saved = new Map()
globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: key => saved.delete(key) }
globalThis.window = Object.assign(new EventTarget(), {
  localStorage: globalThis.localStorage,
  location: { href: 'https://muify.test/', origin: 'https://muify.test' },
  setTimeout,
})
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true })
globalThis.requests = []
globalThis.fresh = { id: 'song', videoId: 'aaaaaaaaaaa', title: 'Song', artist: 'Artist', album: '', status: 'ready', duration: 120, streamUrl: '/api/stream/song?t=fresh' }
const { usePlayer, setPlaybackAccount, restorePlaybackPosition } = await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'))
class Media extends EventTarget {
  dataset = {}; volume = 1; preload = ''; duration = 120; readyState = 4; paused = true; seeking = false; ended = false; error = null
  buffered = { length: 1, start: () => 0, end: () => 20 }; playbackRate = 1; assignments = []; _time = 0; _src = ''
  set src(v) { this._src = new URL(v, window.location.href).href; this.error = null; queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))) }
  get src() { return this._src }
  get currentTime() { return this._time }
  set currentTime(v) { if (!Number.isFinite(v)) throw new Error('Invalid time'); this._time = v; this.assignments.push(v); this.seeking = true; this.dispatchEvent(new Event('seeking')); queueMicrotask(() => { this.seeking = false; this.dispatchEvent(new Event('seeked')) }) }
  play() {
    if (this.failPlay) {
      this.failPlay = false
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    }
    if (this.error) return Promise.reject(new Error('Failed media source'))
    this.readyState = 4
    this.paused = false
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')) }
  removeAttribute(name) { if (name === 'src') this._src = '' }
  load() { this.readyState = 0 }
}
const wait = ms => new Promise(r => setTimeout(r, ms))
test('seeking coalesces slider movement, preserves playback, clamps input, and recovers failed media', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  await usePlayer.getState().playTracks([globalThis.fresh])
  await wait(5)
  assert.equal(media.paused, false)
  const before = media.assignments.length
  usePlayer.getState().seek(60)
  usePlayer.getState().seek(70)
  usePlayer.getState().seek(80)
  await wait(120)
  assert.equal(media.currentTime, 80)
  assert.equal(media.assignments.length, before + 1)
  assert.equal(usePlayer.getState().playing, true)
  assert.equal(usePlayer.getState().waiting, false)
  usePlayer.getState().seek(NaN)
  await wait(120)
  assert.equal(media.currentTime, 80)
  media.error = { code: 3 }
  media.dispatchEvent(new Event('error'))
  assert.equal(usePlayer.getState().playing, false)
  usePlayer.getState().toggle()
  await wait(30)
  assert.ok(requests.includes('/api/tracks/song'))
  assert.equal(media.error, null)
  assert.equal(media.currentTime, 80)
  assert.equal(media.paused, false)
  assert.equal(usePlayer.getState().playing, true)
  media.readyState = 2
  media.dispatchEvent(new Event('waiting'))
  usePlayer.getState().toggle()
  await wait(30)
  assert.equal(usePlayer.getState().waiting, false)
  assert.equal(media.currentTime, 80)
  media.readyState = 4
  usePlayer.getState().seek(1000)
  await wait(120)
  assert.equal(media.currentTime, 119.9)
  window.confirm = () => { throw new Error('Imports must not display permission prompts') }
  await usePlayer.getState().playTracks([{ ...globalThis.fresh, status: 'pending', streamUrl: null }])
  await wait(10)
  assert.equal(usePlayer.getState().error, '')
  assert.equal(usePlayer.getState().playing, true)
  assert.ok(requests.includes('/api/downloads'))
  await usePlayer.getState().playTracks([{ ...globalThis.fresh, id: '', status: 'missing', streamUrl: null }])
  await wait(10)
  assert.equal(usePlayer.getState().error, '')
  assert.equal(usePlayer.getState().playing, true)
  globalThis.workerUnavailable = true
  window.setTimeout = callback => setTimeout(callback, 0)
  await usePlayer.getState().playTracks([{ ...globalThis.fresh, status: 'missing', streamUrl: null }])
  assert.ok(usePlayer.getState().error.includes('download worker is unavailable'))
  assert.equal(usePlayer.getState().waiting, false)
  assert.equal(usePlayer.getState().pending, null)
  globalThis.workerUnavailable = false
  window.setTimeout = setTimeout
  usePlayer.getState().stopForAccess()
  assert.equal(media.paused, true)
  assert.equal(media.src, '')
  assert.equal(usePlayer.getState().playing, false)
  assert.equal(usePlayer.getState().pending, null)
})

test('seek keeps the source, waits for metadata, and reports each buffered range', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  await usePlayer.getState().playTracks([globalThis.fresh])
  await wait(5)
  const source = media.src
  media.pause()
  media.readyState = 0
  const marks = media.assignments.length
  usePlayer.getState().seek(30)
  assert.equal(media.assignments.length, marks)
  assert.equal(media.src, source)
  assert.equal(media.paused, true)
  assert.equal(usePlayer.getState().currentTime, 30)
  media.readyState = 1
  media.dispatchEvent(new Event('loadedmetadata'))
  await wait(20)
  assert.equal(media.currentTime, 30)
  assert.equal(media.src, source)
  assert.equal(media.paused, true)
  media.readyState = 4
  media.buffered = { length: 2, start: (i) => (i === 0 ? 0 : 50), end: (i) => (i === 0 ? 12 : 70) }
  media.dispatchEvent(new Event('progress'))
  assert.deepEqual(usePlayer.getState().bufferedRanges, [[0, 12], [50, 70]])
  usePlayer.getState().seek(45)
  media._time = 0
  media.dispatchEvent(new Event('timeupdate'))
  assert.equal(usePlayer.getState().currentTime, 45)
  assert.equal(media.src, source)
  await wait(120)
  assert.equal(media.currentTime, 45)
  assert.equal(media.src, source)
  assert.equal(media.paused, true)
  usePlayer.getState().seek(60)
  await wait(120)
  assert.equal(media.currentTime, 60)
  usePlayer.getState().seek(119)
  await wait(120)
  assert.equal(media.currentTime, 119)
})

test('a new song releases the previous buffer and a finished song can play again', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  await usePlayer.getState().playTracks([globalThis.fresh])
  await wait(5)
  const other = { ...globalThis.fresh, id: 'other', title: 'Other', streamUrl: '/api/stream/other?t=1' }
  await usePlayer.getState().playTracks([other])
  await wait(5)
  assert.ok(media.src.endsWith('/api/stream/other?t=1'))
  media.buffered = { length: 0 }
  media.dispatchEvent(new Event('progress'))
  assert.deepEqual(usePlayer.getState().bufferedRanges, [])
  usePlayer.setState({ repeat: 'one' })
  media._time = media.duration
  media.dispatchEvent(new Event('ended'))
  await wait(10)
  assert.ok(media.src.endsWith('/api/stream/other?t=1'))
  assert.equal(media.currentTime, 0)
  usePlayer.setState({ repeat: 'off' })
  media._time = media.duration
  media.dispatchEvent(new Event('ended'))
  await wait(10)
  assert.equal(media.src, '')
  assert.deepEqual(usePlayer.getState().bufferedRanges, [])
  usePlayer.getState().toggle()
  await wait(20)
  assert.ok(media.src.includes('/api/stream/other'))
  assert.equal(media.paused, false)
})

test('a search click replaces the audible source and a stale request cannot resume it', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  const songA = { ...globalThis.fresh, id: 'song-a', videoId: 'aaaaaaaaaaa', title: 'Song A', artist: 'Artist A', streamUrl: '/api/stream/song-a?t=a' }
  const songB = { ...globalThis.fresh, id: 'song-b', videoId: 'bbbbbbbbbbb', title: 'Song B', artist: 'Artist B', streamUrl: '/api/stream/song-b?t=b' }
  const songC = { ...globalThis.fresh, id: 'song-c', videoId: 'ccccccccccc', title: 'Song C', artist: 'Artist C', status: 'missing', streamUrl: null }
  await usePlayer.getState().playTracks([songA], 0)
  await wait(5)
  assert.ok(media.src.endsWith('/api/stream/song-a?t=a'))
  assert.equal(media.paused, false)
  await usePlayer.getState().playTracks([songA, songB], 1)
  await wait(5)
  assert.ok(media.src.endsWith('/api/stream/song-b?t=b'))
  assert.equal(usePlayer.getState().queue[usePlayer.getState().index].title, 'Song B')
  assert.equal(media.paused, false)
  assert.equal(usePlayer.getState().currentTime, 0)
  usePlayer.getState().seek(30)
  await wait(120)
  assert.equal(media.currentTime, 30)
  media.pause()
  usePlayer.getState().toggle()
  await wait(5)
  assert.equal(media.paused, false)
  assert.equal(media.currentTime, 30)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  globalThis.apiGate = () => gate
  const stale = usePlayer.getState().playTracks([songC], 0)
  await wait(5)
  assert.equal(media.src, '')
  assert.equal(media.paused, true)
  assert.equal(usePlayer.getState().queue[0].title, 'Song C')
  globalThis.apiGate = null
  globalThis.nextTrack = songB
  await usePlayer.getState().playTracks([songB], 0)
  await wait(5)
  assert.ok(media.src.endsWith('/api/stream/song-b?t=b'))
  globalThis.nextTrack = { ...songC, status: 'ready', streamUrl: '/api/stream/song-c?t=c' }
  release()
  await stale
  await wait(10)
  assert.ok(media.src.endsWith('/api/stream/song-b?t=b'))
  assert.equal(usePlayer.getState().queue[usePlayer.getState().index].title, 'Song B')
  assert.equal(media.paused, false)
  globalThis.nextTrack = null
  globalThis.apiGate = null
})

test('ended advances exactly one track and an interrupted play stays resumable', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  const first = { ...globalThis.fresh, id: 'queue-a', title: 'A', streamUrl: '/api/stream/queue-a?t=1' }
  const second = { ...globalThis.fresh, id: 'queue-b', title: 'B', streamUrl: '/api/stream/queue-b?t=1' }
  await usePlayer.getState().playTracks([first, second], 0)
  await wait(5)
  media._time = media.duration
  media.dispatchEvent(new Event('ended'))
  media._time = 0
  media.dispatchEvent(new Event('ended'))
  await wait(10)
  assert.ok(media.src.endsWith('/api/stream/queue-b?t=1'))
  assert.equal(usePlayer.getState().index, 1)
  assert.equal(media.paused, false)
  media._time = 0
  media.dispatchEvent(new Event('ended'))
  await wait(10)
  assert.ok(media.src.endsWith('/api/stream/queue-b?t=1'))
  media._time = media.duration
  media.dispatchEvent(new Event('ended'))
  await wait(10)
  assert.equal(media.src, '')
  media.failPlay = true
  await usePlayer.getState().playTracks([first], 0)
  await wait(15)
  assert.equal(usePlayer.getState().error, '')
  assert.equal(media.paused, true)
  usePlayer.getState().toggle()
  await wait(15)
  assert.equal(media.paused, false)
  assert.ok(media.src.endsWith('/api/stream/queue-a?t=1'))
})

test('a network media error retries across a server restart and preserves position', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  await usePlayer.getState().playTracks([globalThis.fresh])
  media._time = 37
  media.dispatchEvent(new Event('timeupdate'))
  globalThis.serverDown = true
  const initialRequests = requests.length
  try {
    media.error = { code: 2 }
    media.dispatchEvent(new Event('error'))
    assert.equal(usePlayer.getState().waiting, true)
    await wait(1550)
    assert.ok(requests.slice(initialRequests).includes('/api/tracks/song'))
    assert.equal(usePlayer.getState().currentTime, 37)

    globalThis.serverDown = false
    window.dispatchEvent(new Event('muify-server-reconnected'))
    await wait(30)
    assert.equal(media.error, null)
    assert.equal(media.currentTime, 37)
    assert.equal(usePlayer.getState().playing, true)
  } finally {
    globalThis.serverDown = false
    usePlayer.getState().stopForAccess()
  }
})

test('the account checkpoint restores paused and saves playback after resuming', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  globalThis.playerUser = { id: 'listener' }
  globalThis.checkpoints = []
  globalThis.savedPlayback = { userId: 'listener', playback: { track: globalThis.fresh, position: 42 } }
  try {
    setPlaybackAccount('listener')
    await restorePlaybackPosition('listener')
    assert.equal(usePlayer.getState().queue[0].id, globalThis.fresh.id)
    assert.equal(usePlayer.getState().currentTime, 42)
    assert.equal(media.paused, true)
    assert.deepEqual(globalThis.checkpoints, [])

    usePlayer.getState().toggle()
    await wait(20)
    assert.equal(media.currentTime, 42)
    assert.equal(media.paused, false)
    media._time = 47
    media.dispatchEvent(new Event('timeupdate'))
    usePlayer.getState().toggle()
    await wait(20)
    assert.deepEqual(globalThis.checkpoints.at(-1), { userId: 'listener', trackId: globalThis.fresh.id, position: 47 })

    globalThis.playerUser = { id: 'other-account' }
    setPlaybackAccount('other-account')
    await restorePlaybackPosition('other-account')
    assert.deepEqual(usePlayer.getState().queue, [])
  } finally {
    globalThis.playerUser = undefined
    setPlaybackAccount('')
  }
})

function recommended(number) {
  const videoId = `r${String(number).padStart(10, '0')}`
  return {
    id: `rec-${number}`,
    videoId,
    title: `Rec ${number}`,
    artist: 'Radio',
    album: '',
    duration: 180,
    status: 'ready',
    streamUrl: `/api/stream/rec-${number}?t=1`,
    artworkUrl: null,
  }
}

test('up next fills from the recommendation API and a manual choice keeps queued songs', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  let batch = 0
  globalThis.recommendationError = false
  globalThis.events = []
  globalThis.recommendationFactory = () => {
    const start = batch * 10
    batch += 1
    return Array.from({ length: 10 }, (_, index) => recommended(start + index))
  }
  const songA = { ...globalThis.fresh, id: 'song-a', videoId: 'aaaaaaaaaaa', title: 'Song A', streamUrl: '/api/stream/song-a?t=1' }
  const songB = { ...globalThis.fresh, id: 'song-b', videoId: 'bbbbbbbbbbb', title: 'Song B', streamUrl: '/api/stream/song-b?t=1' }
  try {
    await usePlayer.getState().playTracks([songA, songB], 0)
    await wait(30)
    let queue = usePlayer.getState().queue
    assert.equal(queue[0].title, 'Song A')
    assert.equal(queue[1].title, 'Song B')
    assert.equal(queue.length, 12)
    assert.equal(usePlayer.getState().index, 0)
    assert.ok(queue.slice(2).every((track) => track.suggested))
    assert.equal(media.paused, false)
    assert.ok(requests.some((path) => path.startsWith('/api/recommendations/next') && path.includes('limit=10')))
    const firstRecommendation = queue[2].videoId

    await usePlayer.getState().playTracks(usePlayer.getState().queue, 1)
    await wait(30)
    queue = usePlayer.getState().queue
    assert.equal(usePlayer.getState().index, 1)
    assert.equal(queue[0].title, 'Song A')
    assert.equal(queue[1].title, 'Song B')
    assert.equal(queue[0].suggested, undefined)
    assert.equal(queue[1].suggested, undefined)
    assert.equal(queue.length, 12)
    assert.ok(queue.slice(2).every((track) => track.suggested))
    assert.notEqual(queue[2].videoId, firstRecommendation)
    assert.ok(media.src.endsWith('/api/stream/song-b?t=1'))

    media._time = media.duration
    media.dispatchEvent(new Event('ended'))
    await wait(20)
    const completion = globalThis.events.find((event) => event.type === 'complete' && event.videoId === songB.videoId)
    assert.ok(completion)
    assert.equal(typeof completion.position, 'number')
    assert.equal(completion.duration, songB.duration)

    globalThis.events = []
    await usePlayer.getState().playTracks([songA], 0)
    await wait(10)
    await usePlayer.getState().playTracks([songB], 0)
    await wait(20)
    const skip = globalThis.events.find((event) => event.type === 'skip' && event.videoId === songA.videoId)
    assert.ok(skip)
    assert.equal(typeof skip.position, 'number')
    assert.equal(skip.duration, songA.duration)
  } finally {
    globalThis.recommendationFactory = null
    globalThis.recommendationError = false
  }
})

test('the queue refills when three songs remain and a failed request leaves playback alone', async () => {
  const media = new Media()
  usePlayer.getState().bind(media)
  let batch = 0
  globalThis.recommendationFactory = () => {
    const start = batch * 10
    batch += 1
    return Array.from({ length: 10 }, (_, index) => recommended(start + index))
  }
  try {
    await usePlayer.getState().playTracks([globalThis.fresh], 0)
    await wait(30)
    assert.equal(usePlayer.getState().queue.length, 11)
    assert.equal(usePlayer.getState().index, 0)
    for (let step = 0; step < 7; step += 1) usePlayer.getState().next()
    await wait(30)
    assert.equal(usePlayer.getState().index, 7)
    assert.equal(usePlayer.getState().queue.length, 21)
    assert.equal(usePlayer.getState().queue[0].title, 'Song')
    assert.equal(usePlayer.getState().queue[0].suggested, undefined)
    assert.ok(media.src.includes('/api/stream/rec-6'))
    assert.equal(media.paused, false)

    globalThis.recommendationError = true
    const src = media.src
    await usePlayer.getState().playTracks([{ ...globalThis.fresh, id: 'kept', videoId: 'ccccccccccc', title: 'Kept', streamUrl: '/api/stream/kept?t=1' }], 0)
    await wait(30)
    assert.equal(usePlayer.getState().queue.length, 1)
    assert.equal(usePlayer.getState().queue[0].title, 'Kept')
    assert.equal(usePlayer.getState().error, '')
    assert.equal(media.paused, false)
    assert.ok(media.src.endsWith('/api/stream/kept?t=1'))
    assert.notEqual(media.src, src)
  } finally {
    globalThis.recommendationFactory = null
    globalThis.recommendationError = false
  }
})
