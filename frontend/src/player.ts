import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api } from './api'
import { invalidate } from './cache'
import { deviceAudioUrl } from './offline'
import { useSession } from './session'
import type { Job, Track } from './types'

export type RepeatMode = 'off' | 'all' | 'one'
export type BufferRange = [number, number]

type PlayerState = {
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
let recoveryPosition = 0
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

// rememberPlay: frontend state, API, or UI behavior for this part of Muify.
async function rememberPlay(track: Track) {
  if (!navigator.onLine || reportedFor === track.id) return
  reportedFor = track.id
  try {
    // row: frontend state, API, or UI behavior for this part of Muify.
    const row = await api<{ historyId: string }>(`/api/tracks/${track.id}/play`, { method: 'POST' })
    historyId = row.historyId
    lastSent = 0
    listenedSeconds = 0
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
    wantPlayback = true
    const element = audio
    const state = usePlayer.getState()
    if (!element?.src || element.error) {
      if (state.queue[state.index]) {
        recoveryPosition = state.currentTime
        void load(state.index)
      }

      return
    }
    void element.play().catch((error: unknown) => {
      if (interrupted(error)) noteInterruption()
    })
  })
  bindAction('pause', () => {
    wantPlayback = false
    audio?.pause()
  })
  bindAction('previoustrack', () => usePlayer.getState().previous())
  bindAction('nexttrack', () => usePlayer.getState().next())
  bindAction('seekto', (details) => {
    if (typeof details.seekTime === 'number') usePlayer.getState().seek(details.seekTime)
  })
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
  // A download is still resolving. Let that attempt call play() when the file exists.
  if (state.waiting && !element.src) return
  if (!element.src || !elementMatchesSelection(element)) {
    recoveryPosition = state.currentTime
    void load(state.index)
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
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('focus', onVisible)
}

// iOS will not start audio that never began before the screen locked, and a
// silent keepalive is not a supported way to hold the audio session. Resume
// when the page is visible again, or on the next tap if the browser still
// requires a gesture. Playback that already started keeps running where the
// platform allows background audio.
function noteInterruption() {
  wantPlayback = true
  const element = audio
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
function playNow(index: number, auto = false) {
  const element = audio
  const track = usePlayer.getState().queue[index]
  if (!element || !track?.streamUrl) return false
  const token = ++generation
  advancing = true
  endedArmed = false
  wantPlayback = true
  // Publish the next item before the element leaves the ended state, so the
  // lock-screen card updates instead of disappearing in the gap.
  publishSession(track, true, true, 0)
  commitSource(element, track.streamUrl)
  const pendingPlay = element.play()
  usePlayer.setState({ currentTime: 0, duration: track.duration || 0, bufferedRanges: [], index, waiting: true, error: '', pending: null, playing: true })
  publishSession(track, true, true, 0)
  void pendingPlay.then(() => {
    if (token !== generation || !elementMatchesSelection(element)) return
    advancing = false
    autoSkips = 0
    usePlayer.setState({ waiting: false, playing: true, pending: null })
    publishSession(usePlayer.getState().queue[index] ?? track, true, true, 0)
    armEndedSoon()
    void rememberPlay(track)
    prepareAhead()
  }).catch((error: unknown) => {
    advancing = false
    if (token !== generation) return
    if (interrupted(error)) {
      noteInterruption()
      return
    }
    if (auto && skipFailed(index)) return
    void load(index, auto)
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
  if (!playNow(nextIndex, true)) void load(nextIndex, true)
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
  const nextIndex = upcomingIndex(state)
  if (nextIndex == null) {
    wantPlayback = false
    const track = state.queue[state.index]
    if (track) publishSession(track, false)
    if (element.src) releaseSource(element)
    usePlayer.setState({ playing: false, waiting: false, currentTime: 0, bufferedRanges: [] })
    return
  }
  if (!playNow(nextIndex, true)) void load(nextIndex, true)
}

// load: frontend state, API, or UI behavior for this part of Muify.
async function load(index: number, auto = false) {
  const token = ++generation
  const track = usePlayer.getState().queue[index]
  if (!track || !audio) return
  const restorePosition = recoveryPosition
  recoveryPosition = 0
  clearSeek()
  endedArmed = false
  wantPlayback = true
  const readyNow = Boolean(track.streamUrl && (track.status === 'ready' || track.streamUrl.startsWith('blob:')))
  if (!readyNow) releaseSource(audio)
  else audio.pause()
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
      queue: state.queue.map((item, itemIndex) => (itemIndex === index ? ready : item)),
      pending: null,
    }))
    publishSession(ready, true, true, restorePosition > 0 ? restorePosition : 0)
    await audio.play()
    if (token !== generation) return
    autoSkips = 0
    armEndedSoon()
    publishSession(ready, true, true, audio.currentTime || 0)
    void rememberPlay(ready)
    prepareAhead()
  } catch (error) {
    if (token !== generation) return
    if (error instanceof Error && error.message === 'cancelled') return
    if (interrupted(error)) {
      noteInterruption()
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
async function playSong(tracks: Track[] | Track, start = 0) {
  // queue: frontend state, API, or UI behavior for this part of Muify.
  const queue = (Array.isArray(tracks) ? tracks : [tracks]).filter((track) => track && (track.id || track.videoId))
  if (!queue.length) return
  const index = Math.min(Math.max(start, 0), queue.length - 1)
  const current = queue[index]
  const state = usePlayer.getState()
  // order: frontend state, API, or UI behavior for this part of Muify.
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
    if (playNow(index)) return
  }
  await load(index)
}

// usePlayer: frontend state, API, or UI behavior for this part of Muify.
export const usePlayer = create<PlayerState>()(persist((set, get) => ({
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
    // stamp: frontend state, API, or UI behavior for this part of Muify.
    const stamp = () => {
      if (!element.src || element.readyState === 0) return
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
      if (advancing || releasing || element.seeking || seekIntent != null || element.ended || atEnd) return
      // The platform may pause the element when the screen locks. That is not
      // a user pause, and clearing the intent would stop the resume path.
      if (typeof document !== 'undefined' && document.hidden && wantPlayback) return
      wantPlayback = false
      set({ playing: false, waiting: false })
      const track = get().queue[get().index]
      if (track) publishSession(track, false)
    })
    element.addEventListener('waiting', () => set({ waiting: true }))
    element.addEventListener('seeking', () => {
      set({ waiting: !element.paused && element.readyState < 3 })
    })
    element.addEventListener('seeked', () => {
      seekIntent = null
      stamp()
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
      armEndedSoon()
      set({ waiting: false, playing: true, error: '' })
      const track = get().queue[get().index]
      if (track) publishSession(track, true, true, element.currentTime || 0)
      prepareAhead()
    })
    element.addEventListener('ended', () => onEnded())
    bindMediaActions()
    element.addEventListener('error', () => {
      if (advancing || releasing || !element.src) return
      wantPlayback = false
      const live = Number.isFinite(element.currentTime) ? element.currentTime : 0
      const remembered = seekIntent ?? stablePosition
      const position = live > 0.5 ? live : (remembered || get().currentTime || 0)
      set({ playing: false, waiting: false, currentTime: position, error: 'Playback stopped before the song finished.' })
    })
  },
  playSong: (track) => playSong(track),
  playTracks: (tracks, start = 0) => playSong(tracks, start),
  toggle: () => {
    if (!audio) return
    if (!audio.src) {
      const { queue, index, currentTime } = get()
      if (queue[index]) {
        recoveryPosition = currentTime
        void load(index)
      }
      return
    }
    // recover: frontend state, API, or UI behavior for this part of Muify.
    const recover = () => {
      const live = Number.isFinite(audio?.currentTime) ? audio!.currentTime : 0
      recoveryPosition = live > 0.5 ? live : (stablePosition || get().currentTime)
      // A fresh detail response renews expired media tokens and recovers a failed source.
      const { queue, index } = get()
      const track = queue[index]
      if (!track) return
      set({ waiting: true, error: '' })
      void api<{ track: Track }>(`/api/tracks/${track.id}`).then(({ track: fresh }) => {
        set({ queue: get().queue.map((item, i) => i === index ? fresh : item) })
        return load(index)
      }).catch((error: unknown) => set({ waiting: false, playing: false, error: error instanceof Error ? error.message : 'Could not recover playback.' }))
    }
    if (audio.error || get().error) { recover(); return }
    if (audio.paused || get().waiting) {
      wantPlayback = true
      set({ error: '' })
      void audio.play().catch((error: unknown) => {
        if (interrupted(error)) noteInterruption()
        else recover()
      })
    } else {
      wantPlayback = false
      audio.pause()
    }
  },
  next: () => {
    const state = get()
    if (!state.queue.length) return
    endedArmed = false
    const nextIndex = upcomingIndex(state)
    if (nextIndex == null) {
      wantPlayback = false
      const track = state.queue[state.index]
      if (track) publishSession(track, false)
      set({ playing: false, waiting: false })
      return
    }
    if (!playNow(nextIndex, true)) void load(nextIndex, true)
  },
  previous: () => {
    const state = get()
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      return
    }
    const sequence = sequenceOf(state)
    const place = Math.max(0, sequence.indexOf(state.index))
    void load(sequence[Math.max(0, place - 1)] ?? 0)
  },
  seek: (seconds) => {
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
      if (queue.length) void load(nextIndex)
      else {
        if (audio) releaseSource(audio)
        set({ playing: false, currentTime: 0, duration: 0, bufferedRanges: [] })
      }
    }
  },
  stopForAccess: () => {
    generation++
    advancing = false
    wantPlayback = false
    endedArmed = false
    autoSkips = 0
    historyId = ''
    if (audio) releaseSource(audio)
    set({ playing: false, waiting: false, pending: null, currentTime: 0, duration: 0, bufferedRanges: [] })
    if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'none'; navigator.mediaSession.metadata = null }
  },
  clearError: () => set({ error: '' }),
}), {
  name: 'muify-player',
  partialize: (state) => ({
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

// currentTrack: frontend state, API, or UI behavior for this part of Muify.
export function currentTrack(): Track | null {
  const { queue, index } = usePlayer.getState()
  return queue[index] ?? null
}
