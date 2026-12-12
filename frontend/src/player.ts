import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api, isConnectionError } from './api'
import { invalidate } from './cache'
import { deviceAudioUrl } from './offline'
import { useSession } from './session'
import { getJamBridge } from './jamBridge'
import type { Job, Track } from './types'

export type RepeatMode = 'off' | 'all' | 'one'
export type BufferRange = [number, number]

type PlayerState = {
  accountId: string
  queue: Track[]
  index: number
  shuffle: boolean
  repeat: RepeatMode
  order: number[]
  playing: boolean
  currentTime: number
  duration: number
  bufferedRanges: BufferRange[]
  volume: number
  waiting: boolean
  error: string
  pending: { title: string; progress: number; status: string } | null
  bind: (element: HTMLAudioElement) => void
  playSong: (track: Track) => Promise<void>
  playTracks: (tracks: Track[], start?: number) => Promise<void>
  syncJam: (tracks: Track[], index: number, positionSec: number, shouldPlay: boolean, versionChanged: boolean) => void
  toggle: () => void
  next: () => void
  previous: () => void
  seek: (seconds: number) => void
  setVolume: (value: number) => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  removeAt: (index: number) => void
  clearError: () => void
  stopForAccess: () => void
}

let audio: HTMLAudioElement | null = null
let generation = 0
let historyId = ''
let reportedFor = ''
let lastSent = 0
let listenedSeconds = 0
let progressClock = 0
let lastReportClock = 0
let advancing = false
let primedUrl = ''
// playbackSettings: frontend state, API, or UI behavior for this part of Muify.
let playbackSettings = { prefetch_enabled: false, prefetch_bytes: 131072 }
let playbackSettingsAt = 0
let recoveryTimer: ReturnType<typeof setTimeout> | undefined
let recoveryRequest: AbortController | undefined
let recoveryDelay = 1500
let recoveryReloads = 0
let seekTimer: ReturnType<typeof setTimeout> | null = null
let pendingSeek: number | null = null
let seekIntent: number | null = null
let stablePosition = 0
let releasing = false
let wantPlayback = false
let endedArmed = false
let autoSkips = 0
let mediaActionsBound = false
let resumeArmed = false
let gestureHook = false
let lastPositionPublish = 0
let playedTrackId = ''

type Checkpoint = { userId: string; trackId: string; position: number }
type SavedPlayback = { userId: string; playback: { track: Track; position: number | null } | null }
let lastCheckpoint: Checkpoint | undefined
let pendingCheckpoint: Checkpoint | undefined
let savingCheckpoint = false
let lastCheckpointTime = 0
let restoringCheckpoint: symbol | undefined

async function flushCheckpoint() {
  if (savingCheckpoint || !pendingCheckpoint || !navigator.onLine) return
  const checkpoint = pendingCheckpoint
  if (checkpoint.userId !== useSession.getState().user?.id) return
  savingCheckpoint = true
  pendingCheckpoint = undefined
  try {
    await api('/api/playback-position', {
      method: 'PUT',
      body: JSON.stringify(checkpoint),
      keepalive: true,
      signal: AbortSignal.timeout?.(8000),
    })
  } catch (error) {
    if (isConnectionError(error) && checkpoint.userId === useSession.getState().user?.id) {
      pendingCheckpoint ??= checkpoint
      return
    }
  } finally {
    savingCheckpoint = false
  }
  if (pendingCheckpoint) void flushCheckpoint()
}

function savePosition(force = false) {
  const now = Date.now()
  if (!force && now - lastCheckpointTime < 5000) return
  const state = usePlayer.getState()
  const track = state.queue[state.index]
  if (!state.accountId || track?.status !== 'ready' || !playedTrackId || playedTrackId !== track.id) return
  if (state.accountId !== useSession.getState().user?.id || !Number.isFinite(state.currentTime)) return
  const position = Math.round(Math.max(0, state.currentTime) * 10) / 10
  if (lastCheckpoint?.trackId !== track.id || lastCheckpoint.position !== position) {
    lastCheckpoint = pendingCheckpoint = { userId: state.accountId, trackId: track.id, position }
    lastCheckpointTime = now
  }
  void flushCheckpoint()
}

// errorName: frontend state, API, or UI behavior for this part of Muify.
function errorName(error: unknown) {
  return error && typeof error === 'object' && 'name' in error ? String((error as { name?: string }).name) : ''
}

// interrupted: frontend state, API, or UI behavior for this part of Muify.
function interrupted(error: unknown) {
  const name = errorName(error)
  return name === 'AbortError' || name === 'NotAllowedError'
}

// armEndedSoon: frontend state, API, or UI behavior for this part of Muify.
function armEndedSoon() {
  endedArmed = false
  queueMicrotask(() => {
    endedArmed = true
  })
}

// sequenceOf: frontend state, API, or UI behavior for this part of Muify.
function sequenceOf(state: PlayerState): number[] {
  if (state.shuffle && state.order.length === state.queue.length) return state.order
  return state.queue.map((_, index) => index)
}

// shuffled: frontend state, API, or UI behavior for this part of Muify.
function shuffled(length: number, start: number): number[] {
  // rest: frontend state, API, or UI behavior for this part of Muify.
  const rest = Array.from({ length }, (_, index) => index).filter((index) => index !== start)
  for (let index = rest.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[rest[index], rest[swap]] = [rest[swap], rest[index]]
  }
  return [start, ...rest]
}

// resolveTrack: frontend state, API, or UI behavior for this part of Muify.
async function resolveTrack(track: Track, token: number): Promise<Track> {
  if (!navigator.onLine) {
    const local = await deviceAudioUrl(track.id)
    if (local) return { ...track, streamUrl: local, status: 'ready' }
    throw new Error('This song is not saved on this device.')
  }
  if (track.status === 'ready' && track.streamUrl) return track
  if (useSession.getState().settings?.autoDownload === false) {
    throw new Error('This song is not stored yet. Use the download button, or turn play-to-download back on in Settings.')
  }
  // created: frontend state, API, or UI behavior for this part of Muify.
  const created = await api<{ track: Track; job: Job | null }>('/api/downloads', {
    method: 'POST',
    body: JSON.stringify({
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      album: track.album,
      duration: track.duration,
      thumbnail: track.artworkUrl?.startsWith('http') ? track.artworkUrl : '',
    }),
  })
  invalidate(['/api/home', '/api/tracks', '/api/explore'])
  let current = created.track
  if (current.status === 'ready' && current.streamUrl) return current
  let unavailableChecks = 0
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (token !== generation) throw new Error('cancelled')
    await new Promise((resolve) => window.setTimeout(resolve, 1500))
    if (token !== generation) throw new Error('cancelled')
    // listing: frontend state, API, or UI behavior for this part of Muify.
    const listing = await api<{ jobs: Job[]; worker?: { state: string; message: string } }>('/api/downloads')
    // job: frontend state, API, or UI behavior for this part of Muify.
    const job = listing.jobs.find((item) => item.trackId === current.id)
    unavailableChecks = listing.worker?.state === 'unavailable' ? unavailableChecks + 1 : 0
    usePlayer.setState({
      pending: {
        title: current.title,
        progress: job?.progress ?? 0,
        status: job?.status ?? 'queued',
      },
    })
    if (job?.status === 'failed' || job?.status === 'cancelled') {
      throw new Error(job.error || 'Download failed.')
    }
    // detail: frontend state, API, or UI behavior for this part of Muify.
    const detail = await api<{ track: Track }>(`/api/tracks/${current.id}`)
    current = detail.track
    if (current.status === 'ready' && current.streamUrl) return current
    if (unavailableChecks >= 3) throw new Error(listing.worker?.message || 'The download worker is unavailable. Your song is still queued.')
  }
  throw new Error('The download is taking too long.')
}

type ListenSource = 'manual' | 'queue' | 'recommendation'

const RECOMMENDATION_BATCH = 10
const REFILL_WHEN_REMAINING = 3

let listenCursor: { id: string; videoId: string; duration: number; source: ListenSource } | null = null
let naturalEnd = false
let fillToken = 0
let fillChain: Promise<void> = Promise.resolve()
let emptyRecommendationKey = ''

function postListen(body: Record<string, unknown>) {
  void api('/api/listening-events', { method: 'POST', body: JSON.stringify(body) }).catch(() => undefined)
}

function songKey(track: Track | undefined) {
  return track?.id || track?.videoId || ''
}

function upcomingCount(state: PlayerState) {
  const sequence = sequenceOf(state)
  const place = sequence.indexOf(state.index)
  if (place < 0) return 0
  return Math.max(0, sequence.length - place - 1)
}

function queuedSource(index: number): ListenSource {
  return usePlayer.getState().queue[index]?.suggested ? 'recommendation' : 'queue'
}

function asManual(track: Track): Track {
  if (!track.suggested) return track
  const next = { ...track }
  delete next.suggested
  return next
}

function cancelRecommendations() {
  fillToken += 1
  emptyRecommendationKey = ''
}

function rememberTransition(track: Track, source: ListenSource) {
  const heard = listenedSeconds
  const previous = listenCursor
  listenCursor = {
    id: track.id,
    videoId: track.videoId,
    duration: track.duration || 0,
    source,
  }
  if (!previous?.videoId || previous.videoId === track.videoId) {
    naturalEnd = false
    return
  }
  const duration = previous.duration || 0
  const skipped = !naturalEnd && (duration > 5 ? heard < duration * 0.7 : heard < 30)
  naturalEnd = false
  postListen({
    type: skipped ? 'skip' : 'complete',
    videoId: previous.videoId,
    trackId: previous.id || undefined,
    position: Math.round(heard * 10) / 10,
    duration,
    source: previous.source,
  })
  postListen({
    type: 'transition',
    videoId: track.videoId,
    trackId: track.id || undefined,
    fromVideoId: previous.videoId,
    fromTrackId: previous.id || undefined,
    position: Math.round(heard * 10) / 10,
    duration,
    source,
  })
}

function excludeIds(queue: Track[], index: number) {
  const ids: string[] = []
  const push = (videoId: string | undefined) => {
    if (!videoId || videoId.length !== 11 || ids.includes(videoId) || ids.length >= 40) return
    ids.push(videoId)
  }
  push(queue[index]?.videoId)
  for (let item = index + 1; item < queue.length; item += 1) push(queue[item]?.videoId)
  for (let item = index - 1; item >= 0; item -= 1) push(queue[item]?.videoId)
  return ids
}

function recommendationTrack(item: {
  track?: Track
  videoId?: string
  trackId?: string | null
  title?: string
  artist?: string
  album?: string
  duration?: number
  thumbnail?: string
  status?: string
}): Track | null {
  const source = item.track
  if (source?.videoId) return { ...source, suggested: true }
  if (!item.videoId) return null
  return {
    id: item.trackId || '',
    videoId: item.videoId,
    title: item.title || 'Untitled',
    artist: item.artist || '',
    album: item.album || '',
    duration: item.duration || 0,
    artworkUrl: item.thumbnail || null,
    status: item.status || 'external',
    streamUrl: null,
    suggested: true,
  }
}

async function fetchRecommendations(seed: Track, queue: Track[], index: number): Promise<Track[]> {
  const params = new URLSearchParams({ limit: String(RECOMMENDATION_BATCH) })
  if (seed.id) params.set('trackId', seed.id)
  if (seed.videoId) params.set('videoId', seed.videoId)
  const exclude = excludeIds(queue, index)
  if (exclude.length) params.set('exclude', exclude.join(','))
  const body = await api<{ recommendations?: Parameters<typeof recommendationTrack>[0][] }>(`/api/recommendations/next?${params}`)
  const found: Track[] = []
  const seen = new Set(queue.map((item) => item.videoId).filter(Boolean))
  for (const item of body.recommendations || []) {
    const track = recommendationTrack(item)
    if (!track?.videoId || seen.has(track.videoId)) continue
    seen.add(track.videoId)
    found.push(track)
  }
  return found
}

function appendSuggestions(additions: Track[]) {
  if (!additions.length) return 0
  const state = usePlayer.getState()
  const seen = new Set(state.queue.map((item) => item.videoId).filter(Boolean))
  const fresh: Track[] = []
  for (const track of additions) {
    if (!track.videoId || seen.has(track.videoId)) continue
    seen.add(track.videoId)
    fresh.push({ ...track, suggested: true })
  }
  if (!fresh.length) return 0
  const base = state.queue.length
  const queue = [...state.queue, ...fresh]
  const order = state.shuffle && state.order.length === base
    ? [...state.order, ...fresh.map((_, item) => base + item)]
    : queue.map((_, item) => item)
  usePlayer.setState({ queue, order })
  return fresh.length
}

function dropSuggestions(keepIndex: number) {
  const state = usePlayer.getState()
  const queue: Track[] = []
  const remap = new Map<number, number>()
  state.queue.forEach((track, index) => {
    if (track.suggested && index !== keepIndex) return
    remap.set(index, queue.length)
    queue.push(index === keepIndex ? asManual(track) : track)
  })
  const index = remap.get(keepIndex) ?? 0
  const order = state.shuffle && state.order.length === state.queue.length
    ? state.order.flatMap((item) => {
      const mapped = remap.get(item)
      return mapped === undefined ? [] : [mapped]
    })
    : queue.map((_, item) => item)
  usePlayer.setState({ queue, index, order })
  return index
}

function requestFill(mode: 'append' | 'topup'): Promise<void> {
  if (getJamBridge()?.isActive()) return Promise.resolve()
  if (mode === 'append') {
    fillToken += 1
    emptyRecommendationKey = ''
  }
  const token = fillToken
  const state = usePlayer.getState()
  const seed = state.queue[state.index]
  const seedKey = songKey(seed)
  if (!seed || !seedKey) return Promise.resolve()
  if (mode === 'topup' && (state.repeat === 'one' || upcomingCount(state) > REFILL_WHEN_REMAINING || emptyRecommendationKey === seedKey)) {
    return Promise.resolve()
  }
  const job = fillChain.then(() => executeFill(token, mode, seedKey))
  fillChain = job.then(() => undefined, () => undefined)
  return job
}

async function executeFill(token: number, mode: 'append' | 'topup', seedKey: string) {
  if (token !== fillToken || getJamBridge()?.isActive()) return
  const state = usePlayer.getState()
  const seed = state.queue[state.index]
  if (!seed || songKey(seed) !== seedKey) return
  if (mode === 'topup' && (state.repeat === 'one' || upcomingCount(state) > REFILL_WHEN_REMAINING || emptyRecommendationKey === seedKey)) return
  let tracks: Track[] = []
  try {
    tracks = await fetchRecommendations(seed, state.queue, state.index)
  } catch {
    return
  }
  if (token !== fillToken) return
  const now = usePlayer.getState()
  const current = now.queue[now.index]
  if (!current || songKey(current) !== seedKey) return
  if (mode === 'topup' && (now.repeat === 'one' || upcomingCount(now) > REFILL_WHEN_REMAINING)) return
  const added = appendSuggestions(tracks)
  if (added > 0) emptyRecommendationKey = ''
  else if (mode === 'topup') emptyRecommendationKey = seedKey
}

async function continueFromRecommendation(element: HTMLAudioElement) {
  if (getJamBridge()?.isActive()) {
    stopAtEnd(element)
    return
  }
  const token = generation
  await requestFill('topup')
  if (token !== generation || audio !== element || !wantPlayback) return
  const nextIndex = upcomingIndex(usePlayer.getState())
  if (nextIndex == null) {
    stopAtEnd(element)
    return
  }
  const source = queuedSource(nextIndex)
  if (!playNow(nextIndex, true, source)) await load(nextIndex, true, 0, source)
}

function stopAtEnd(element: HTMLAudioElement) {
  wantPlayback = false
  const state = usePlayer.getState()
  const track = state.queue[state.index]
  if (track) publishSession(track, false)
  usePlayer.setState({ currentTime: 0 })
  savePosition(true)
  if (element.src) releaseSource(element)
  usePlayer.setState({ playing: false, waiting: false, currentTime: 0, bufferedRanges: [] })
}

// rememberPlay: frontend state, API, or UI behavior for this part of Muify.
async function rememberPlay(track: Track, source: ListenSource = 'queue') {
  if (!navigator.onLine) return
  rememberTransition(track, source)
  listenedSeconds = 0
  progressClock = performance.now()
  if (!track.id || reportedFor === track.id) return
  reportedFor = track.id
  try {
    // row: frontend state, API, or UI behavior for this part of Muify.
    const row = await api<{ historyId: string }>(`/api/tracks/${track.id}/play`, { method: 'POST' })
    historyId = row.historyId
    lastSent = 0
    progressClock = performance.now()
    lastReportClock = performance.now()
    invalidate(['/api/history', '/api/home', '/api/tracks', '/api/me'])
  } catch {
    historyId = ''
  }
}

// sendProgress: frontend state, API, or UI behavior for this part of Muify.
function sendProgress(_position: number) {
  const now = performance.now()
  const elapsed = progressClock ? Math.min(2, (now - progressClock) / 1000) : 0
  progressClock = now
  if (audio && !audio.paused && !audio.seeking && audio.readyState >= 3) listenedSeconds += elapsed
  if (!historyId || now - lastReportClock < 15000) return
  lastReportClock = now
  lastSent = listenedSeconds
  void api(`/api/history/${historyId}`, {
    method: 'POST', body: JSON.stringify({ seconds: listenedSeconds }),
  }).catch(() => undefined)
}

// upcomingIndex: frontend state, API, or UI behavior for this part of Muify.
function upcomingIndex(state: PlayerState): number | null {
  const sequence = sequenceOf(state)
  if (!sequence.length) return null
  const place = sequence.indexOf(state.index)
  const current = place === -1 ? 0 : place
  if (current + 1 < sequence.length) return sequence[current + 1]
  if (state.repeat === 'all') return sequence[0] ?? null
  return null
}

// absoluteUrl: frontend state, API, or UI behavior for this part of Muify.
function absoluteUrl(url: string) {
  return new URL(url, window.location.href).href
}

// readRanges: frontend state, API, or UI behavior for this part of Muify.
function readRanges(element: HTMLAudioElement): BufferRange[] {
  const source = element.buffered
  if (!source?.length) return []
  const ranges: BufferRange[] = []
  for (let index = 0; index < source.length; index += 1) {
    const start = source.start(index)
    const end = source.end(index)
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) ranges.push([start, end])
  }
  return ranges
}

// clearSeek: frontend state, API, or UI behavior for this part of Muify.
function clearSeek() {
  pendingSeek = null
  seekIntent = null
  stablePosition = 0
  if (seekTimer) {
    clearTimeout(seekTimer)
    seekTimer = null
  }
}

// releaseSource: frontend state, API, or UI behavior for this part of Muify.
function releaseSource(element: HTMLAudioElement) {
  clearSeek()
  playedTrackId = ''
  if (!element.src) return
  releasing = true
  try {
    element.pause()
    if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src)
    element.removeAttribute('src')
    element.load()
  } finally {
    releasing = false
  }
}

// commitSource: frontend state, API, or UI behavior for this part of Muify.
function commitSource(element: HTMLAudioElement, url: string) {
  const next = absoluteUrl(url)
  clearSeek()
  playedTrackId = ''
  if (element.src === next) {
    try { element.currentTime = 0 } catch { /* Metadata may still be loading. */ }
    return
  }
  element.pause()
  if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src)
  element.src = url
}

// elementMatchesSelection: frontend state, API, or UI behavior for this part of Muify.
function elementMatchesSelection(element: HTMLAudioElement) {
  const state = usePlayer.getState()
  const selected = state.queue[state.index]
  if (!element.src) return !selected?.streamUrl
  if (!selected?.streamUrl) return false
  return element.src === absoluteUrl(selected.streamUrl)
}

// clampSeek: frontend state, API, or UI behavior for this part of Muify.
function clampSeek(seconds: number, duration: number) {
  return Math.min(Math.max(0, seconds), Math.max(0, duration - 0.1))
}

// artworkType: frontend state, API, or UI behavior for this part of Muify.
function artworkType(url: string) {
  const clean = url.split('?')[0].toLowerCase()
  if (clean.endsWith('.png')) return 'image/png'
  if (clean.endsWith('.webp')) return 'image/webp'
  if (clean.endsWith('.gif')) return 'image/gif'
  return 'image/jpeg'
}

// publishSession: frontend state, API, or UI behavior for this part of Muify.
function publishSession(track: Track, playing: boolean, metadata = true, positionOverride: number | null = null) {
  if (!('mediaSession' in navigator) || !track) return
  try {
    if (metadata) {
      const artworkUrl = track.artworkUrl ? new URL(track.artworkUrl, window.location.origin).toString() : ''
      const artwork = artworkUrl
        ? [96, 128, 256, 512].map((size) => ({ src: artworkUrl, sizes: `${size}x${size}`, type: artworkType(artworkUrl) }))
        : []
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || '',
        album: track.album || '',
        artwork,
      })
    }
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!metadata && positionOverride == null && now - lastPositionPublish < 1000) return
    const duration = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.duration || 0
    const raw = positionOverride != null ? positionOverride : (audio?.currentTime || 0)
    if (!(duration > 0)) return
    const position = Math.min(Math.max(raw, 0), Math.max(0, duration - 0.25))
    if (!(position < duration)) return
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: audio?.playbackRate || 1,
      position,
    })
    lastPositionPublish = now
  } catch {
    /* The lock-screen session can reject a position before the file has a duration. */
  }
}

// bindMediaActions: frontend state, API, or UI behavior for this part of Muify.
function bindMediaActions() {
  if (mediaActionsBound || !('mediaSession' in navigator)) return
  mediaActionsBound = true
  const session = navigator.mediaSession
  // bindAction: frontend state, API, or UI behavior for this part of Muify.
  const bindAction = (name: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try { session.setActionHandler(name, handler) } catch { /* This browser does not expose that media action. */ }
  }
  bindAction('play', () => {
    const element = audio
    const state = usePlayer.getState()
    if (!element?.src) { void load(state.index, false, state.currentTime); return }
    wantPlayback = true
    if (element.error) { void recoverPlayback(); return }
    void element.play().catch((error: unknown) => {
      if (interrupted(error)) noteInterruption()
      else scheduleRecovery()
    })
  })
  bindAction('pause', pausePlayback)
  bindAction('previoustrack', () => usePlayer.getState().previous())
  bindAction('nexttrack', () => usePlayer.getState().next())
  bindAction('seekto', (details) => {
    if (typeof details.seekTime === 'number') usePlayer.getState().seek(details.seekTime)
  })
}

function cancelRecovery() {
  clearTimeout(recoveryTimer)
  recoveryTimer = undefined
  recoveryRequest?.abort()
  recoveryRequest = undefined
}

function pausePlayback() {
  wantPlayback = false
  generation++
  advancing = false
  cancelRecovery()
  audio?.pause()
  usePlayer.setState({ playing: false, waiting: false, pending: null })
  savePosition(true)
}

function scheduleRecovery(delay = recoveryDelay) {
  if (!wantPlayback || recoveryTimer || recoveryRequest) return
  recoveryTimer = setTimeout(() => {
    recoveryTimer = undefined
    void recoverPlayback()
  }, delay)
}

async function recoverPlayback() {
  const element = audio
  if (!element || !wantPlayback || recoveryRequest) return
  const { queue, index, currentTime } = usePlayer.getState()
  const track = queue[index]
  if (!track) return
  cancelRecovery()
  if (!navigator.onLine) {
    scheduleRecovery(5000)
    return
  }
  if (track.status !== 'ready' || !track.id) {
    void load(index, false, currentTime)
    return
  }
  const token = ++generation
  const controller = new AbortController()
  recoveryRequest = controller
  usePlayer.setState({ waiting: true, error: '', currentTime })
  let fresh: Track
  try {
    const timeout = setTimeout(() => controller.abort('timeout'), 6000)
    try {
      const result = await api<{ track: Track }>(`/api/tracks/${track.id}`, { signal: controller.signal, cache: 'no-store' })
      fresh = result.track
    } finally {
      clearTimeout(timeout)
    }
  } catch (error) {
    if (recoveryRequest !== controller || token !== generation || !wantPlayback) return
    recoveryRequest = undefined
    if (isConnectionError(error) || controller.signal.reason === 'timeout') {
      recoveryDelay = Math.min(recoveryDelay * 2, 10000)
      scheduleRecovery()
      return
    }
    wantPlayback = false
    usePlayer.setState({ waiting: false, playing: false, error: error instanceof Error ? error.message : 'Could not recover playback.' })
    return
  }
  if (recoveryRequest !== controller || token !== generation || !wantPlayback) return
  recoveryRequest = undefined
  const state = usePlayer.getState()
  if (state.queue[state.index]?.id !== track.id) return
  recoveryReloads += 1
  releaseSource(element)
  usePlayer.setState({ queue: state.queue.map((item, i) => i === state.index ? fresh : item) })
  void load(state.index, false, state.currentTime)
}

// retryPlayback: frontend state, API, or UI behavior for this part of Muify.
function retryPlayback() {
  const element = audio
  if (!element || !wantPlayback) return
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  if (!element.paused && !element.ended && element.src) return
  const state = usePlayer.getState()
  const track = state.queue[state.index]
  if (!track) return
  if (recoveryTimer || element.error) {
    void recoverPlayback()
    return
  }
  // A download is still resolving. Let that attempt call play() when the file exists.
  if (state.waiting && !element.src) return
  if (!element.src || !elementMatchesSelection(element)) {
    void load(state.index, false, state.currentTime)
    return
  }
  void element.play().then(() => {
    if (!elementMatchesSelection(element)) return
    usePlayer.setState({ playing: true, waiting: false, error: '' })
    const current = usePlayer.getState().queue[usePlayer.getState().index]
    if (current) publishSession(current, true, true, element.currentTime || 0)
  }).catch((error: unknown) => {
    if (interrupted(error)) noteInterruption()
  })
}

// armResume: frontend state, API, or UI behavior for this part of Muify.
function armResume() {
  if (resumeArmed || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  resumeArmed = true
  // onVisible: frontend state, API, or UI behavior for this part of Muify.
  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    retryPlayback()
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) savePosition(true)
      else onVisible()
    })
  }
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
  const reconnect = () => {
    if (recoveryTimer) void recoverPlayback()
    else retryPlayback()
    void flushCheckpoint()
  }
  window.addEventListener('online', reconnect)
  window.addEventListener('muify-server-reconnected', reconnect)
  window.addEventListener('pagehide', () => savePosition(true))
}

// iOS will not start audio that never began before the screen locked, and a
// silent keepalive is not a supported way to hold the audio session. Resume
// when the page is visible again, or on the next tap if the browser still
// requires a gesture. Playback that already started keeps running where the
// platform allows background audio.
function noteInterruption() {
  if (!wantPlayback) return
  const element = audio
  advancing = false
  usePlayer.setState({
    waiting: false,
    playing: Boolean(element && !element.paused && !element.ended),
    error: '',
  })
  armResume()
  if (gestureHook || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  gestureHook = true
  // once: frontend state, API, or UI behavior for this part of Muify.
  const once = () => {
    gestureHook = false
    window.removeEventListener('pointerdown', once, true)
    retryPlayback()
  }
  window.addEventListener('pointerdown', once, true)
}

// prime: frontend state, API, or UI behavior for this part of Muify.
function prime(url: string) {
  if (!url || primedUrl === url) return
  primedUrl = url
  void fetch(url, {
    headers: { Range: `bytes=0-${playbackSettings.prefetch_bytes - 1}`, 'X-Muify-Prefetch': '1' },
    credentials: 'include',
  }).catch(() => undefined)
}

// prepareAhead: frontend state, API, or UI behavior for this part of Muify.
function prepareAhead() {
  void requestFill('topup')
  if (Date.now() - playbackSettingsAt > 60000) {
    playbackSettingsAt = Date.now()
    void api<typeof playbackSettings>('/api/playback-settings').then(settings => { playbackSettings = settings }).catch(() => undefined)
  }
  if (!playbackSettings.prefetch_enabled) return
  const state = usePlayer.getState()
  if (state.repeat === 'one') return
  const nextIndex = upcomingIndex(state)
  if (nextIndex == null) return
  const track = state.queue[nextIndex]
  if (!track) return
  if (track.status === 'ready' && track.streamUrl) {
    prime(track.streamUrl)
    return
  }

}

// playNow: frontend state, API, or UI behavior for this part of Muify.
function playNow(index: number, auto = false, source: ListenSource = 'queue') {
  const element = audio
  const track = usePlayer.getState().queue[index]
  if (!element || !track?.streamUrl) return false
  cancelRecovery()
  recoveryReloads = 0
  const token = ++generation
  advancing = true
  endedArmed = false
  wantPlayback = true
  // Publish the next item before the element leaves the ended state, so the
  // lock-screen card updates instead of disappearing in the gap.
  publishSession(track, true, true, 0)
  commitSource(element, track.streamUrl)
  usePlayer.setState({ currentTime: 0, duration: track.duration || 0, bufferedRanges: [], index, waiting: true, error: '', pending: null, playing: true })
  const pendingPlay = element.play()
  publishSession(track, true, true, 0)
  void pendingPlay.then(() => {
    if (token !== generation || !elementMatchesSelection(element)) return
    advancing = false
    autoSkips = 0
    usePlayer.setState({ waiting: false, playing: true, pending: null })
    publishSession(usePlayer.getState().queue[index] ?? track, true, true, 0)
    armEndedSoon()
    void rememberPlay(track, source)
    prepareAhead()
  }).catch((error: unknown) => {
    if (token !== generation) return
    advancing = false
    if (interrupted(error)) {
      noteInterruption()
      return
    }
    if (auto && element.error?.code === 3 && skipFailed(index)) return
    scheduleRecovery()
  })
  return true
}

// skipFailed: frontend state, API, or UI behavior for this part of Muify.
function skipFailed(fromIndex: number) {
  const state = usePlayer.getState()
  if (autoSkips >= Math.max(1, state.queue.length)) return false
  // nextIndex: frontend state, API, or UI behavior for this part of Muify.
  const nextIndex = upcomingIndex({ ...state, index: fromIndex })
  if (nextIndex == null || nextIndex === fromIndex) return false
  autoSkips += 1
  endedArmed = false
  const source = queuedSource(nextIndex)
  if (!playNow(nextIndex, true, source)) void load(nextIndex, true, 0, source)
  return true
}

// onEnded: frontend state, API, or UI behavior for this part of Muify.
function onEnded() {
  const element = audio
  if (!element || !endedArmed || advancing || releasing || !element.src) return
  // A repeated ended event after the source swap reports the new item at
  // time zero. A real ending is at the end of a file that has been playing.
  if (Number.isFinite(element.duration) && element.duration > 1 && element.currentTime < 0.5) return
  endedArmed = false
  const state = usePlayer.getState()
  if (!state.queue.length) return
  const jamBridge = getJamBridge()
  if (jamBridge?.isActive()) {
    if (jamBridge.onTrackEnded(state.index)) return
  }
  if (state.repeat === 'one') {
    const token = ++generation
    advancing = true
    wantPlayback = true
    const track = state.queue[state.index]
    if (track) publishSession(track, true, true, 0)
    try { element.currentTime = 0 } catch { /* Ended media may reject the seek until play(). */ }
    const pendingPlay = element.play()
    void pendingPlay.then(() => {
      if (token !== generation) return
      advancing = false
      armEndedSoon()
    }).catch((error: unknown) => {
      advancing = false
      if (token !== generation) return
      if (interrupted(error)) noteInterruption()
    })
    return
  }
  naturalEnd = true
  const nextIndex = upcomingIndex(state)
  if (nextIndex == null) {
    void continueFromRecommendation(element)
    return
  }
  const source = queuedSource(nextIndex)
  if (!playNow(nextIndex, true, source)) void load(nextIndex, true, 0, source)
}

// load: frontend state, API, or UI behavior for this part of Muify.
async function load(index: number, auto = false, restorePosition = 0, source: ListenSource = 'queue') {
  const token = ++generation
  const track = usePlayer.getState().queue[index]
  if (!track || !audio) return
  cancelRecovery()
  clearSeek()
  advancing = true
  endedArmed = false
  const readyNow = Boolean(track.streamUrl && (track.status === 'ready' || track.streamUrl.startsWith('blob:')))
  if (!readyNow) releaseSource(audio)
  else if (!audio.paused) audio.pause()
  wantPlayback = true
  usePlayer.setState({
    currentTime: restorePosition > 0 ? restorePosition : 0,
    duration: track.duration || 0,
    bufferedRanges: [],
    index,
    waiting: true,
    error: '',
    pending: null,
  })
  try {
    const ready = await resolveTrack(track, token)
    if (token !== generation || !audio) return
    const next = ready.streamUrl || ''
    if (!next) throw new Error('This song has no audio yet.')
    if (audio.error) releaseSource(audio)
    commitSource(audio, next)
    if (Number.isFinite(restorePosition) && restorePosition > 0) {
      if (audio.readyState >= 1) {
        const target = Number.isFinite(audio.duration) && audio.duration > 0
          ? clampSeek(restorePosition, audio.duration)
          : restorePosition
        seekIntent = target
        try {
          audio.currentTime = target
        } catch {
          pendingSeek = target
        }
      } else {
        pendingSeek = restorePosition
        seekIntent = restorePosition
      }
    }
    usePlayer.setState((state) => ({
      queue: state.queue.map((item, itemIndex) => (itemIndex === index ? { ...ready, ...(item.suggested ? { suggested: true } : {}) } : item)),
      pending: null,
    }))
    publishSession(ready, true, true, restorePosition > 0 ? restorePosition : 0)
    wantPlayback = true
    await audio.play()
    if (token !== generation) return
    advancing = false
    autoSkips = 0
    armEndedSoon()
    publishSession(ready, true, true, audio.currentTime || 0)
    void rememberPlay(ready, source)
    prepareAhead()
  } catch (error) {
    if (token !== generation) return
    advancing = false
    if (error instanceof Error && error.message === 'cancelled') return
    if (interrupted(error)) {
      noteInterruption()
      return
    }
    if (isConnectionError(error) || (audio?.error && track.status === 'ready' && [2, 4].includes(audio.error.code) && recoveryReloads < 3)) {
      usePlayer.setState({ waiting: true, pending: null, playing: false, error: 'Reconnecting to Muify…' })
      recoveryDelay = Math.min(recoveryDelay * 2, 10000)
      scheduleRecovery()
      return
    }
    if (auto && skipFailed(index)) return
    wantPlayback = false
    usePlayer.setState({
      waiting: false,
      pending: null,
      playing: false,
      error: error instanceof Error ? error.message : 'Could not play that song.',
    })
  }
}

// playSong: frontend state, API, or UI behavior for this part of Muify.
async function jumpWithinQueue(start: number) {
  const state = usePlayer.getState()
  if (!state.queue.length) return
  const index = Math.min(Math.max(start, 0), state.queue.length - 1)
  const target = state.queue[index]
  if (!target) return
  const different = songKey(state.queue[state.index]) !== songKey(target)
  let playIndex = index
  if (different) {
    cancelRecommendations()
    playIndex = dropSuggestions(index)
  }
  recoveryReloads = 0
  const track = usePlayer.getState().queue[playIndex]
  const playable = Boolean(track?.streamUrl && (track.status === 'ready' || track.streamUrl.startsWith('blob:')))
  if (playable && playNow(playIndex, false, 'manual')) {
    if (different) void requestFill('append')
    return
  }
  await load(playIndex, false, 0, 'manual')
  if (different && songKey(usePlayer.getState().queue[usePlayer.getState().index]) === songKey(track)) {
    void requestFill('append')
  }
}

async function playSong(tracks: Track[] | Track, start = 0) {
  if (tracks === usePlayer.getState().queue) {
    await jumpWithinQueue(start)
    return
  }
  const incoming = (Array.isArray(tracks) ? tracks : [tracks]).filter((track) => track && (track.id || track.videoId))
  if (!incoming.length) return
  const queue = incoming.map(asManual)
  recoveryReloads = 0
  cancelRecommendations()
  const index = Math.min(Math.max(start, 0), queue.length - 1)
  const current = queue[index]
  const state = usePlayer.getState()
  const order = state.shuffle ? shuffled(queue.length, index) : queue.map((_, item) => item)
  usePlayer.setState({
    queue,
    index,
    order,
    error: '',
    currentTime: 0,
    duration: current?.duration || 0,
    bufferedRanges: [],
    waiting: true,
    pending: null,
  })
  if (current?.streamUrl && (current.status === 'ready' || current.streamUrl.startsWith('blob:'))) {
    if (playNow(index, false, 'manual')) {
      void requestFill('append')
      return
    }
  }
  await load(index, false, 0, 'manual')
  if (songKey(usePlayer.getState().queue[usePlayer.getState().index]) === songKey(current)) {
    void requestFill('append')
  }
}

// usePlayer: frontend state, API, or UI behavior for this part of Muify.
export const usePlayer = create<PlayerState>()(persist((set, get) => ({
  accountId: useSession.getState().user?.id || '',
  queue: [],
  index: 0,
  shuffle: false,
  repeat: 'off',
  order: [],
  playing: false,
  currentTime: 0,
  duration: 0,
  bufferedRanges: [],
  volume: 0.9,
  waiting: false,
  error: '',
  pending: null,
  bind: (element) => {
    audio = element
    element.preload = 'auto'
    element.volume = get().volume
    if (element.dataset.bound === '1') return
    element.dataset.bound = '1'
    armResume()
    // stamp: frontend state, API, or UI behavior for this part of Muify.
    const stamp = () => {
      if (!element.src || element.error || element.readyState === 0) return
      if (!elementMatchesSelection(element)) return
      const live = element.currentTime || 0
      const hold = seekIntent != null && (pendingSeek != null || Math.abs(live - seekIntent) > 0.75)
      if (!hold && live > 0.25) stablePosition = live
      set({
        currentTime: hold && seekIntent != null ? seekIntent : live,
        duration: Number.isFinite(element.duration) && element.duration > 0 ? element.duration : get().duration,
        bufferedRanges: readRanges(element),
      })
      sendProgress(hold && seekIntent != null ? seekIntent : live)
      if (wantPlayback && !element.paused && element.readyState >= 3) savePosition()
      const track = get().queue[get().index]
      if (track && !element.paused) publishSession(track, true, false)
    }
    // applyPending: frontend state, API, or UI behavior for this part of Muify.
    const applyPending = () => {
      if (pendingSeek == null) {
        stamp()
        return
      }
      const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : get().duration
      if (!(duration > 0)) return
      const target = clampSeek(pendingSeek, duration)
      pendingSeek = null
      seekIntent = target
      set({ currentTime: target, duration, error: '' })
      try {
        const wasPaused = element.paused
        element.currentTime = target
        if (wasPaused && !element.paused) element.pause()
      } catch {
        pendingSeek = target
      }
    }
    element.addEventListener('timeupdate', stamp)
    element.addEventListener('durationchange', stamp)
    element.addEventListener('progress', stamp)
    element.addEventListener('loadedmetadata', applyPending)
    element.addEventListener('play', () => {
      set({ playing: true })
      const track = get().queue[get().index]
      if (track) publishSession(track, true)
    })
    element.addEventListener('pause', () => {
      const atEnd = Number.isFinite(element.duration) && element.duration > 0 && element.currentTime >= element.duration - 0.35
      if (advancing || releasing || element.seeking || seekIntent != null || element.ended || atEnd || element.error) return
      // The platform may pause the element when the screen locks. That is not
      // a user pause, and clearing the intent would stop the resume path.
      if (typeof document !== 'undefined' && document.hidden && wantPlayback) return
      if (wantPlayback && (recoveryTimer || recoveryRequest)) return
      wantPlayback = false
      set({ playing: false, waiting: false })
      cancelRecovery()
      savePosition(true)
      const track = get().queue[get().index]
      if (track) publishSession(track, false)
    })
    const buffering = () => {
      if (!wantPlayback || !elementMatchesSelection(element) || element.readyState >= 3) return
      set({ waiting: true })
      scheduleRecovery(6000)
    }
    element.addEventListener('waiting', buffering)
    element.addEventListener('stalled', buffering)
    element.addEventListener('seeking', () => {
      set({ waiting: !element.paused && element.readyState < 3 })
    })
    element.addEventListener('seeked', () => {
      seekIntent = null
      stamp()
      savePosition(true)
      set({ waiting: !element.paused && element.readyState < 3 })
    })
    element.addEventListener('canplay', () => {
      if (!element.seeking) set({ waiting: false })
    })
    element.addEventListener('playing', () => {
      if (releasing || !elementMatchesSelection(element)) return
      advancing = false
      autoSkips = 0
      wantPlayback = true
      cancelRecovery()
      recoveryDelay = 1500
      recoveryReloads = 0
      armEndedSoon()
      set({ waiting: false, playing: true, error: '' })
      const track = get().queue[get().index]
      if (track) {
        playedTrackId = track.id
        savePosition(true)
        publishSession(track, true, true, element.currentTime || 0)
      }
      prepareAhead()
    })
    element.addEventListener('ended', () => onEnded())
    bindMediaActions()
    element.addEventListener('error', () => {
      if (releasing || !element.src || !elementMatchesSelection(element)) return
      const live = Number.isFinite(element.currentTime) ? element.currentTime : 0
      const position = seekIntent ?? (live > 0.5 ? live : (stablePosition || get().currentTime || 0))
      if (wantPlayback && element.error && [2, 4].includes(element.error.code) && recoveryReloads < 3) {
        set({ playing: false, waiting: true, currentTime: position, error: 'Reconnecting to Muify…' })
        scheduleRecovery()
      } else {
        wantPlayback = false
        cancelRecovery()
        set({ playing: false, waiting: false, currentTime: position, error: 'Playback stopped before the song finished.' })
      }
    })
  },
  playSong: (track) => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote() && jamBridge.onPlayTracks([track], 0)) {
      return Promise.resolve()
    }
    return playSong(track)
  },
  playTracks: (tracks, start = 0) => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote() && jamBridge.onPlayTracks(tracks, start)) {
      return Promise.resolve()
    }
    return playSong(tracks, start)
  },
  syncJam: (rawTracks, rawIndex, positionSec, shouldPlay, versionChanged) => {
    cancelRecommendations()
    const incoming = rawTracks
      .filter((track) => track && (track.id || track.videoId || track.title))
      .map(asManual)
    if (!incoming.length) {
      if (wantPlayback || (audio && !audio.paused)) pausePlayback()
      set({ queue: [], index: 0, order: [], shuffle: false })
      return
    }
    const clampedIndex = Math.min(Math.max(rawIndex, 0), incoming.length - 1)
    const target = incoming[clampedIndex]
    const state = get()
    const current = state.queue[state.index]
    const identity = (track: Track | undefined) => (track ? songKey(track) || track.title : '')
    const sameActive = Boolean(current && target && identity(current) === identity(target))

    if (sameActive && current) {
      const preserveStream = Boolean(
        current.streamUrl &&
        (!audio?.src || audio.src === absoluteUrl(current.streamUrl)),
      )
      const nextQueue = incoming.map((item, idx) => (
        idx === clampedIndex && preserveStream
          ? { ...item, streamUrl: current.streamUrl, status: current.status || item.status }
          : item
      ))
      const queueChanged =
        state.queue.length !== nextQueue.length ||
        state.index !== clampedIndex ||
        state.shuffle ||
        state.queue.some((item, idx) => (
          identity(item) !== identity(nextQueue[idx]) ||
          item.streamUrl !== nextQueue[idx]?.streamUrl
        ))
      if (queueChanged) {
        set({
          queue: nextQueue,
          index: clampedIndex,
          order: nextQueue.map((_, idx) => idx),
          shuffle: false,
        })
      }

      const safePos = Math.max(0, Number.isFinite(positionSec) ? positionSec : 0)
      if (advancing || state.pending != null || (wantPlayback && !audio?.src && state.waiting)) {
        if (!shouldPlay) {
          pausePlayback()
          set({ currentTime: safePos })
        } else if (Math.abs((pendingSeek ?? state.currentTime) - safePos) > 2.5) {
          pendingSeek = safePos
          seekIntent = safePos
        }
        return
      }

      if (!shouldPlay) {
        if (wantPlayback || (audio && !audio.paused)) pausePlayback()
        if (audio && audio.readyState >= 1 && !audio.seeking) {
          const dur = (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : state.duration) || target.duration || 0
          const clamped = dur > 0 ? clampSeek(safePos, dur) : safePos
          if (Math.abs((audio.currentTime || 0) - clamped) > 0.5) {
            try { audio.currentTime = clamped } catch { /* ignore */ }
            set({ currentTime: clamped })
          }
        }
        return
      }

      if (!audio) {
        set({ currentTime: safePos })
        return
      }
      if (!audio.src || !elementMatchesSelection(audio)) {
        void load(clampedIndex, false, safePos, 'manual')
        return
      }

      const dur = (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : state.duration) || target.duration || 0
      const clamped = dur > 0 ? clampSeek(safePos, dur) : safePos
      const live = seekIntent ?? (audio.currentTime || 0)
      const drift = Math.abs(live - clamped)
      const threshold = audio.paused ? 0.5 : (versionChanged ? 1.35 : 3.5)
      if (drift > threshold && (versionChanged || (!audio.seeking && seekIntent == null && !state.waiting && audio.readyState >= 3))) {
        if (seekTimer) {
          clearTimeout(seekTimer)
          seekTimer = null
        }
        pendingSeek = null
        seekIntent = clamped
        set({ currentTime: clamped, error: '' })
        try {
          audio.currentTime = clamped
        } catch {
          pendingSeek = clamped
        }
      }
      if (audio.paused) {
        wantPlayback = true
        set({ error: '' })
        const token = generation
        void audio.play().catch((error: unknown) => {
          if (token !== generation || !wantPlayback) return
          if (interrupted(error)) noteInterruption()
          else scheduleRecovery()
        })
      }
      return
    }

    recoveryReloads = 0
    const order = incoming.map((_, idx) => idx)
    const safePos = Math.max(0, Number.isFinite(positionSec) ? positionSec : 0)
    if (!shouldPlay) {
      wantPlayback = false
      generation++
      advancing = false
      cancelRecovery()
      if (audio) releaseSource(audio)
      set({
        queue: incoming,
        index: clampedIndex,
        order,
        shuffle: false,
        playing: false,
        waiting: false,
        pending: null,
        error: '',
        currentTime: safePos,
        duration: target.duration || 0,
        bufferedRanges: [],
      })
      publishSession(target, false, true, safePos)
      return
    }

    set({
      queue: incoming,
      index: clampedIndex,
      order,
      shuffle: false,
      error: '',
      currentTime: safePos,
      duration: target.duration || 0,
      bufferedRanges: [],
      waiting: true,
      pending: null,
    })
    void load(clampedIndex, false, safePos, 'manual')
  },
  toggle: () => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote()) {
      const state = get()
      if (jamBridge.onToggle(state.playing, Math.round((audio?.currentTime ?? state.currentTime) * 1000))) return
    }
    if (!audio) return
    if (recoveryRequest || (wantPlayback && get().waiting && audio.error)) { pausePlayback(); return }
    if (!audio.src) {
      const { queue, index, currentTime } = get()
      if (queue[index]) void load(index, false, currentTime)
      return
    }
    if (audio.error || get().error) {
      wantPlayback = true
      recoveryReloads = 0
      void recoverPlayback()
      return
    }
    if (audio.paused || get().waiting) {
      wantPlayback = true
      set({ error: '' })
      const token = generation
      void audio.play().catch((error: unknown) => {
        if (token !== generation || !wantPlayback) return
        if (interrupted(error)) noteInterruption()
        else void recoverPlayback()
      })
    } else {
      pausePlayback()
    }
  },
  next: () => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote() && jamBridge.onNext()) return
    const state = get()
    if (!state.queue.length) return
    endedArmed = false
    const nextIndex = upcomingIndex(state)
    if (nextIndex == null) {
      const token = generation
      void requestFill('topup').then(() => {
        if (token !== generation) return
        const upcoming = upcomingIndex(usePlayer.getState())
        if (upcoming == null) {
          pausePlayback()
          const track = state.queue[state.index]
          if (track) publishSession(track, false)
          set({ playing: false, waiting: false })
          return
        }
        const source = queuedSource(upcoming)
        if (!playNow(upcoming, true, source)) void load(upcoming, true, 0, source)
      })
      return
    }
    const source = queuedSource(nextIndex)
    if (!playNow(nextIndex, true, source)) void load(nextIndex, true, 0, source)
  },
  previous: () => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote() && jamBridge.onPrevious()) return
    const state = get()
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      return
    }
    const sequence = sequenceOf(state)
    const place = Math.max(0, sequence.indexOf(state.index))
    const target = sequence[Math.max(0, place - 1)] ?? 0
    const different = songKey(state.queue[target]) !== songKey(state.queue[state.index])
    let playIndex = target
    if (different) {
      cancelRecommendations()
      playIndex = dropSuggestions(target)
    }
    const track = get().queue[playIndex]
    void load(playIndex, false, 0, 'manual').then(() => {
      if (different && songKey(get().queue[get().index]) === songKey(track)) void requestFill('append')
    })
  },
  seek: (seconds) => {
    const jamBridge = getJamBridge()
    if (jamBridge?.isActive() && !jamBridge.isApplyingRemote() && jamBridge.onSeek(Math.round(seconds * 1000))) return
    if (!audio || !Number.isFinite(seconds)) return
    const element = audio
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : get().duration
    if (!(duration > 0) || element.readyState === 0) {
      pendingSeek = duration > 0 ? clampSeek(seconds, duration) : Math.max(0, seconds)
      seekIntent = pendingSeek
      if (duration > 0) set({ currentTime: pendingSeek, error: '' })
      return
    }
    const target = clampSeek(seconds, duration)
    pendingSeek = null
    seekIntent = target
    set({ currentTime: target, error: '' })
    // Coalesce slider movement so mobile browsers do not start a new Range request on every pixel.
    if (seekTimer) clearTimeout(seekTimer)
    const source = element.src
    const wasPaused = element.paused
    seekTimer = setTimeout(() => {
      if (audio !== element || element.src !== source) return
      try {
        element.currentTime = target
        if (wasPaused && !element.paused) element.pause()
        set({ waiting: !wasPaused && element.readyState < 3 })
      } catch {
        pendingSeek = target
      }
    }, 100)
  },
  setVolume: (value) => {
    const volume = Math.min(1, Math.max(0, value))
    if (audio) audio.volume = volume
    set({ volume })
  },
  toggleShuffle: () => {
    const state = get()
    const shuffle = !state.shuffle
    // order: frontend state, API, or UI behavior for this part of Muify.
    const order = shuffle ? shuffled(state.queue.length, state.index) : state.queue.map((_, index) => index)
    set({ shuffle, order })
  },
  cycleRepeat: () => {
    const repeat = get().repeat === 'off' ? 'all' : get().repeat === 'all' ? 'one' : 'off'
    set({ repeat })
  },
  removeAt: (index) => {
    const state = get()
    // queue: frontend state, API, or UI behavior for this part of Muify.
    const queue = state.queue.filter((_, item) => item !== index)
    let nextIndex = state.index
    if (index < state.index) nextIndex -= 1
    if (nextIndex >= queue.length) nextIndex = Math.max(0, queue.length - 1)
    set({ queue, index: nextIndex, order: queue.map((_, item) => item) })
    if (index === state.index) {
      if (queue.length) {
        const playIndex = dropSuggestions(nextIndex)
        const track = get().queue[playIndex]
        void load(playIndex, false, 0, 'manual').then(() => {
          if (songKey(get().queue[get().index]) === songKey(track)) void requestFill('append')
        })
      } else {
        wantPlayback = false
        generation++
        cancelRecovery()
        if (audio) releaseSource(audio)
        set({ playing: false, waiting: false, pending: null, currentTime: 0, duration: 0, bufferedRanges: [] })
      }
    } else {
      void requestFill('topup')
    }
  },
  stopForAccess: () => {
    getJamBridge()?.onStop()
    generation++
    cancelRecommendations()
    cancelRecovery()
    advancing = false
    wantPlayback = false
    endedArmed = false
    autoSkips = 0
    historyId = ''
    reportedFor = ''
    if (audio) releaseSource(audio)
    set({ playing: false, waiting: false, pending: null, currentTime: 0, duration: 0, bufferedRanges: [], error: '' })
    if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'none'; navigator.mediaSession.metadata = null }
  },
  clearError: () => set({ error: '' }),
}), {
  name: 'muify-player',
  partialize: (state) => ({
    accountId: state.accountId,
    queue: state.queue,
    index: state.index,
    shuffle: state.shuffle,
    repeat: state.repeat,
    order: state.order,
    volume: state.volume,
    currentTime: state.currentTime,
    duration: state.duration,
  }),
}))

export function setPlaybackAccount(accountId: string) {
  const player = usePlayer.getState()
  if (accountId === player.accountId && (accountId || !player.queue.length)) return
  player.stopForAccess()
  lastCheckpoint = undefined
  pendingCheckpoint = undefined
  lastCheckpointTime = 0
  restoringCheckpoint = undefined
  usePlayer.setState({ accountId, queue: [], index: 0, order: [], shuffle: false, repeat: 'off' })
}

export async function restorePlaybackPosition(accountId: string) {
  const player = usePlayer.getState()
  if (!accountId || player.accountId !== accountId || wantPlayback || player.waiting || !navigator.onLine) return
  if (restoringCheckpoint || savingCheckpoint || pendingCheckpoint) return
  const token = generation
  const request = Symbol()
  restoringCheckpoint = request
  try {
    const { userId, playback } = await api<SavedPlayback>('/api/playback-position', {
      cache: 'no-store',
      signal: AbortSignal.timeout?.(8000),
    })
    const state = usePlayer.getState()
    if (!playback || userId !== accountId || state.accountId !== accountId || token !== generation || wantPlayback) return
    if (state.currentTime !== player.currentTime || state.queue !== player.queue) return
    const { track } = playback
    // Listening history identifies the song but has no playback timestamp.
    if (playback.position === null && state.queue[state.index]) return
    const position = playback.position ?? 0
    if (state.queue[state.index]?.id === track.id && Math.abs(state.currentTime - position) < 0.5) return
    const existingIndex = state.queue.findIndex((item) => item.id === track.id)
    const queue = existingIndex < 0 ? [track] : state.queue.map((item, i) => i === existingIndex ? track : item)
    if (audio) releaseSource(audio)
    usePlayer.setState({
      queue,
      index: Math.max(0, existingIndex),
      order: existingIndex < 0 ? [0] : state.order,
      playing: false,
      waiting: false,
      currentTime: position,
      duration: track.duration,
      bufferedRanges: [],
      error: '',
      pending: null,
    })
    publishSession(track, false, true, position)
  } catch {
    // Keep the device's playback state until the account is reachable.
  } finally {
    if (restoringCheckpoint === request) restoringCheckpoint = undefined
  }
}

// currentTrack: frontend state, API, or UI behavior for this part of Muify.
export function currentTrack(): Track | null {
  const { queue, index } = usePlayer.getState()
  return queue[index] ?? null
}
