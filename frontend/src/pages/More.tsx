import { MembershipInfo, PremiumBadge } from '../components/Premium'
import { ChevronDown, ChevronLeft, ChevronRight, Camera, ListMusic, Heart, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Trash2 } from 'lucide-react'
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { FormEvent, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { invalidate, remember } from '../cache'
import { Artwork, ArtworkWash, Empty, TrackRow } from '../components/music'
import { formatBytes, formatHours, formatTime } from '../format'
import { isSavedOnDevice, saveOnDevice } from '../offline'
import { usePlayer } from '../player'
import { SeekBar } from '../components/PlayerBar'
import { useSession } from '../session'
import { useCachedQuery } from '../useCachedQuery'
import { pageRevision, reloadApp } from '../version'
import type { HistoryEvent, Playlist, Stats, Track, User } from '../types'

export function AlbumPage() {
  const { name = '' } = useParams()
  const { data: payload, error } = useCachedQuery<{ name: string; artist: string; tracks: Track[] }>(name ? `/api/albums/${encodeURIComponent(name)}` : null)
  if (!payload && error) return <p className="text-gold">{error}</p>
  if (!payload) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  return (
    <Collection
      kicker="Album"
      title={payload.name}
      subtitle={payload.artist}
      artwork={payload.tracks[0]?.artworkUrl}
      tracks={payload.tracks}
    />
  )
}

export function ArtistPage() {
  const { name = '' } = useParams()
  const { data: payload } = useCachedQuery<{ name: string; following: boolean; tracks: Track[]; songs: Array<{ videoId: string; title: string; artist: string; album: string; duration: number; thumbnail: string; track: Track | null; available: boolean; trackId: string | null; status: string }>; error: string | null }>(name ? `/api/artists/${encodeURIComponent(name)}` : null)
  const [following, setFollowing] = useState<boolean | null>(null)
  useEffect(() => {
    setFollowing(null)
  }, [name])
  if (!payload) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  const isFollowing = following ?? payload.following
  const known = new Set(payload.tracks.map((track) => track.videoId))
  const more: Track[] = payload.songs.filter((song) => song.videoId && !known.has(song.videoId)).map((song) => song.track || ({
    id: song.trackId || '',
    videoId: song.videoId,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: song.duration,
    artworkUrl: song.thumbnail || null,
    status: song.status,
    streamUrl: null,
  }))
  return (
    <div className="space-y-4">
      <Collection kicker="Artist" title={payload.name} subtitle={`${payload.tracks.length} saved`} artwork={payload.tracks[0]?.artworkUrl} tracks={payload.tracks}>
        <button
          type="button"
          className="mt-4 h-11 rounded-full border border-white/10 px-4 text-sm"
          onClick={() => {
            const path = isFollowing ? `/api/follows/${encodeURIComponent(payload.name)}` : '/api/follows'
            const request = isFollowing
              ? api(path, { method: 'DELETE' })
              : api(path, { method: 'POST', body: JSON.stringify({ name: payload.name }) })
            void request.then(() => {
              setFollowing(!isFollowing)
              invalidate([`/api/artists/${encodeURIComponent(payload.name)}`])
            })
          }}
        >
          {isFollowing ? 'Following' : 'Follow'}
        </button>
      </Collection>
      {payload.error && <p className="text-sm text-gold">{payload.error}</p>}
      {more.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">More songs</h2>
          {more.map((track, index) => <TrackRow key={track.videoId} track={track} tracks={more} index={index} />)}
        </section>
      )}
    </div>
  )
}

export function PlaylistPage() {
  const { id = '' } = useParams()
  const { data: playlist, error } = useCachedQuery<Playlist>(id ? `/api/playlists/${id}` : null)
  if (!playlist && error) return <p className="text-gold">{error}</p>
  if (!playlist) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  return (
    <Collection
      kicker="Playlist"
      title={playlist.name}
      subtitle={playlist.description || `${playlist.count} songs`}
      artwork={playlist.artworkUrl}
      tracks={playlist.tracks || []}
      onRemove={(track) => void api(`/api/playlists/${id}/tracks/${track.id}`, { method: 'DELETE' }).then(() => invalidate([`/api/playlists/${id}`, '/api/playlists', '/api/home', '/api/explore']))}
    />
  )
}

function Collection({
  kicker,
  title,
  subtitle,
  artwork,
  tracks,
  children,
  onRemove,
}: {
  kicker: string
  title: string
  subtitle: string
  artwork?: string | null
  tracks: Track[]
  children?: ReactNode
  onRemove?: (track: Track) => void
}) {
  return (
    <div className="collection-detail">
      <div className="collection-hero">
        <ArtworkWash src={artwork} />
        <Link to="/library" className="icon-button mb-2 bg-white/5" aria-label="Back to library"><ChevronLeft size={19} /></Link>
        <div className="collection-heading">
          <Artwork src={artwork} title={title} className="collection-cover" />
          <div className="min-w-0">
            <p className="text-sm text-mist">{kicker}</p>
            <h1 className="break-words">{title}</h1>
            <p className="mt-1 text-mist">{subtitle}</p>
            {tracks.length > 0 && (
              <button type="button" className="play-primary mt-2 inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold" onClick={() => void usePlayer.getState().playTracks(tracks, 0)}>
                <Play size={15} /> Play all
              </button>
            )}
          </div>
        </div>
      </div>
      {children}
      <div className="mt-3">
        {tracks.length ? tracks.map((track, index) => (
          <div key={track.id || track.videoId} className="flex items-center border-b border-white/5">
            <TrackRow track={track} tracks={tracks} index={index} showAlbum />
            {onRemove && (
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-mist hover:bg-white/5 hover:text-paper" aria-label={`Remove ${track.title} from playlist`} title="Remove from playlist" onClick={() => onRemove(track)}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        )) : <p className="text-sm text-mist">No saved songs in this collection yet.</p>}
      </div>
    </div>
  )
}

function PlayerSheet({ artwork, children }: { artwork?: string | null; children: (close: () => void) => ReactNode }) {
  const navigate = useNavigate()
  const sheet = useRef<HTMLDivElement>(null)
  const y = useMotionValue(0)
  const radius = useTransform(y, [0, 48], [0, 28])
  const leaving = useRef(false)
  const dragged = useRef(false)

  function close() {
    if (leaving.current) return
    if (dragged.current) return
    leaving.current = true
    const height = sheet.current?.getBoundingClientRect().height || window.innerHeight
    void animate(y, height, { duration: 0.28, ease: [0.32, 0.72, 0, 1] }).then(() => {
      const index = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (index > 0) navigate(-1)
      else navigate('/', { replace: true })
    })
  }

  useEffect(() => {
    const node = sheet.current
    if (!node) return
    const sheetNode = node
    const state = {
      active: false,
      pointer: -1,
      mode: 'idle' as 'idle' | 'drag' | 'scroll',
      startY: 0,
      lastY: 0,
      lastT: 0,
      velocity: 0,
      atTop: true,
      fromHandle: false,
      locked: false,
    }

    const fineControl = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('button, a, input, textarea, select, label'))

    function settle(offset: number, velocity: number) {
      if (offset > 120 || velocity > 850) {
        leaving.current = true
        const height = sheetNode.getBoundingClientRect().height || window.innerHeight
        void animate(y, height, { duration: 0.28, ease: [0.32, 0.72, 0, 1] }).then(() => {
          const index = (window.history.state as { idx?: number } | null)?.idx ?? 0
          if (index > 0) navigate(-1)
          else navigate('/', { replace: true })
        })
        return
      }
      void animate(y, 0, { type: 'spring', stiffness: 420, damping: 40 })
    }

    function begin(clientY: number, target: EventTarget | null) {
      if (leaving.current) return false
      state.active = true
      state.mode = 'idle'
      state.startY = clientY
      state.lastY = clientY
      state.lastT = performance.now()
      state.velocity = 0
      state.atTop = sheetNode.scrollTop <= 1
      state.fromHandle = target instanceof Element && Boolean(target.closest('[data-sheet-handle]'))
      state.locked = fineControl(target)
      return true
    }

    function move(clientY: number) {
      if (!state.active || state.locked || leaving.current) return 'ignore' as const
      const now = performance.now()
      const dt = now - state.lastT
      if (dt > 0) state.velocity = ((clientY - state.lastY) / dt) * 1000
      state.lastY = clientY
      state.lastT = now
      const dy = clientY - state.startY
      const pullingDown = dy > 0 && (state.atTop || state.fromHandle)
      if (state.mode === 'idle') {
        if (Math.abs(dy) < 8) return pullingDown ? 'hold' as const : 'ignore' as const
        state.mode = pullingDown ? 'drag' : 'scroll'
      }
      if (state.mode !== 'drag') return 'ignore' as const
      dragged.current = true
      sheetNode.style.touchAction = 'none'
      y.set(Math.max(0, dy))
      return 'drag' as const
    }

    function end() {
      if (!state.active) return
      const offset = y.get()
      const velocity = state.velocity
      const wasDrag = state.mode === 'drag'
      state.active = false
      state.mode = 'idle'
      state.pointer = -1
      sheetNode.style.touchAction = ''
      if (!wasDrag) return
      window.setTimeout(() => {
        dragged.current = false
      }, 400)
      settle(offset, velocity)
    }

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return
      begin(event.touches[0].clientY, event.target)
    }
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1 || !state.active || state.locked || leaving.current) return
      const clientY = event.touches[0].clientY
      const delta = clientY - state.lastY
      const phase = move(clientY)
      const atTop = sheetNode.scrollTop <= 1
      const blockRefresh = phase !== 'ignore' || (atTop && clientY > state.startY) || state.mode === 'scroll'
      if (blockRefresh && event.cancelable) event.preventDefault()
      if (state.mode === 'scroll') sheetNode.scrollTop -= delta
    }
    const onPointerDown = (event: PointerEvent) => {
      if ((event.pointerType !== 'mouse' && event.pointerType !== 'pen') || event.button !== 0) return
      if (!begin(event.clientY, event.target)) return
      state.pointer = event.pointerId
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== state.pointer) return
      if (move(event.clientY) === 'drag') sheetNode.setPointerCapture(event.pointerId)
    }
    const onClick = (event: MouseEvent) => {
      if (!dragged.current) return
      event.preventDefault()
      event.stopPropagation()
    }

    node.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true })
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', end)
    node.addEventListener('pointerdown', onPointerDown)
    node.addEventListener('pointermove', onPointerMove)
    node.addEventListener('pointerup', end)
    node.addEventListener('pointercancel', end)
    node.addEventListener('click', onClick, true)
    return () => {
      node.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchmove', onTouchMove, { capture: true })
      node.removeEventListener('touchend', end)
      node.removeEventListener('touchcancel', end)
      node.removeEventListener('pointerdown', onPointerDown)
      node.removeEventListener('pointermove', onPointerMove)
      node.removeEventListener('pointerup', end)
      node.removeEventListener('pointercancel', end)
      node.removeEventListener('click', onClick, true)
    }
  }, [navigate, y])

  return (
    <motion.div
      ref={sheet}
      style={{ y, borderTopLeftRadius: radius, borderTopRightRadius: radius }}
      className="player-sheet fixed inset-0 z-40 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
    >
      <ArtworkWash src={artwork} />
      <div className="mx-auto flex min-h-full max-w-xl flex-col px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(0.35rem,env(safe-area-inset-top))]">
        {children(close)}
      </div>
    </motion.div>
  )
}

function SheetHandle({ close }: { close: () => void }) {
  return (
    <div data-sheet-handle className="player-header relative mb-1 flex h-12 touch-none">

      <button type="button" className="grid h-11 w-11 place-items-center" aria-label="Close player" onClick={close}>
        <ChevronDown />
      </button>
      <div className="text-center"><p className="text-[10px] tracking-[.15em] text-mist">PLAYING FROM</p><p className="text-xs font-medium">Your music</p></div>
      <Link to="/queue" className="icon-button bg-black/25" aria-label="Open play queue"><ListMusic size={20} /></Link>
    </div>
  )
}

export function NowPlaying() {
  const track = usePlayer((state) => state.queue[state.index] ?? null)
  const playing = usePlayer((state) => state.playing)
  const waiting = usePlayer((state) => state.waiting)
  const currentTime = usePlayer((state) => state.currentTime)
  const duration = usePlayer((state) => state.duration || track?.duration || 0)
  const shuffle = usePlayer((state) => state.shuffle)
  const repeat = usePlayer((state) => state.repeat)
  const pending = usePlayer((state) => state.pending)
  const error = usePlayer((state) => state.error)
  const ranges = usePlayer((state) => state.bufferedRanges)
  const queue = usePlayer((state) => state.queue)
  const index = usePlayer((state) => state.index)
  const order = usePlayer((state) => state.order)
  const [note, setNote] = useState('')
  const [loved, setLoved] = useState(Boolean(track?.favourite))
  const [saving, setSaving] = useState(false)
  const [onDevice, setOnDevice] = useState(Boolean(track?.id && isSavedOnDevice(track.id)))
  const playlistQuery = useCachedQuery<{ playlists: Playlist[] }>('/api/playlists')
  const playlists = playlistQuery.data?.playlists || []
  useEffect(() => {
    setLoved(Boolean(track?.favourite))
    setOnDevice(Boolean(track?.id && isSavedOnDevice(track.id)))
  }, [track?.id, track?.favourite])
  return (
    <PlayerSheet artwork={track?.artworkUrl}>
      {(close) => !track && !pending ? (
        <>
          <SheetHandle close={close} />
          <Empty title="Nothing playing" body="Pick a song from search or your library." />
        </>
      ) : (
        <>
      <SheetHandle close={close} />
      <motion.div className="player-art" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
        <Artwork src={track?.artworkUrl} title={track?.title || 'Reso'} className="expanded-cover" />
      </motion.div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-[21px] font-semibold">{track?.title || pending?.title}</h1>
          <p className="truncate text-sm text-mist">{track?.artist}</p>
        </div>
        {track?.id && (
          <button
            type="button"
            className={`grid h-11 w-11 shrink-0 place-items-center ${loved ? 'text-gold' : 'text-mist'}`}
            aria-label={loved ? 'Remove from favourites' : 'Save to favourites'}
            aria-pressed={loved}
            onClick={() => {
              const next = !loved
              setLoved(next)
              void api<{ favourite: boolean }>(`/api/favourites/${track.id}`, { method: 'POST' })
                .then((result) => {
                  setLoved(result.favourite)
                  const { queue } = usePlayer.getState()
                  usePlayer.setState({ queue: queue.map((item) => item.id === track.id ? { ...item, favourite: result.favourite } : item) })
                  invalidate(['/api/favourites', '/api/home', '/api/tracks', '/api/me'])
                  setNote(result.favourite ? 'Saved to favourites.' : 'Removed from favourites.')
                })
                .catch((reason) => {
                  setLoved(!next)
                  setNote(reason instanceof Error ? reason.message : 'Could not update favourites.')
                })
            }}
          >
            <Heart fill={loved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
      <div className="mt-2">
        <SeekBar currentTime={currentTime} duration={duration} ranges={ranges} />
        <div className="mt-1 flex justify-between text-xs tabular-nums text-mist">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-center gap-1.5 sm:gap-2">
        <Round label="Shuffle" onClick={() => usePlayer.getState().toggleShuffle()}><Shuffle className={shuffle ? 'text-gold' : ''} /></Round>
        <Round label="Previous" onClick={() => usePlayer.getState().previous()}><SkipBack /></Round>
        <button type="button" className="play-primary grid h-[50px] w-[50px] place-items-center rounded-full" aria-label={playing ? 'Pause' : 'Play'} onClick={() => usePlayer.getState().toggle()}>
          {playing && !waiting ? <Pause size={22} /> : <Play size={22} className="translate-x-0.5" />}
        </button>
        <Round label="Next" onClick={() => usePlayer.getState().next()}><SkipForward /></Round>
        <Round label="Repeat" onClick={() => usePlayer.getState().cycleRepeat()}>{repeat === 'one' ? <Repeat1 className="text-gold" /> : <Repeat className={repeat === 'all' ? 'text-gold' : ''} />}</Round>
      </div>
      {(error || pending || (waiting && playing)) && <p className="mt-3 text-center text-sm text-gold">{error || (pending ? `Downloading · ${pending.progress}%` : 'Buffering…')}</p>}
      {note && <p className="mt-2 text-center text-sm text-mist">{note}</p>}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {track?.id && track.status === 'ready' && (
          <button
            type="button"
            className="h-11 rounded-full bg-white/5 px-4 text-sm disabled:opacity-60"
            disabled={saving}
            onClick={() => {
              setSaving(true)
              setNote(onDevice ? 'Saving again…' : 'Saving on this device…')
              void saveOnDevice(track)
                .then(() => {
                  setOnDevice(true)
                  setNote('Saved on this device.')
                })
                .catch((reason) => setNote(reason instanceof Error ? reason.message : 'Could not save.'))
                .finally(() => setSaving(false))
            }}
          >
            {onDevice ? 'Saved on this device' : 'Save on this device'}
          </button>
        )}
        {track?.id && playlists.length > 0 && (
          <label className="text-sm text-mist">
            <span className="sr-only">Add to playlist</span>
            <select
              className="h-11 rounded-full bg-white/5 px-3"
              defaultValue=""
              onChange={(event) => {
                const playlistId = event.target.value
                if (!playlistId || !track.id) return
                void api(`/api/playlists/${playlistId}/tracks`, { method: 'POST', body: JSON.stringify({ trackId: track.id }) }).then(() => {
                  setNote('Added to playlist.')
                  invalidate([`/api/playlists/${playlistId}`, '/api/playlists', '/api/home', '/api/explore'])
                })
                event.target.value = ''
              }}
            >
              <option value="">Add to playlist</option>
              {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {(() => {
        const sequence = shuffle && order.length === queue.length ? order : queue.map((_, item) => item)
        const place = sequence.indexOf(index)
        const manual: number[] = []
        const suggested: number[] = []
        for (const item of place < 0 ? [] : sequence.slice(place + 1)) {
          const row = queue[item]
          if (!row) continue
          if (row.suggested) {
            if (suggested.length < 10) suggested.push(item)
          } else if (manual.length < 10) manual.push(item)
        }
        const upcoming = [...manual, ...suggested]
        if (!upcoming.length) return null
        return (
          <div className="player-up-next mt-6">
            <h2 className="mb-3 text-xl font-bold">Up Next</h2>
            {upcoming.map((item) => {
              const track = queue[item]
              if (!track) return null
              return (
                <button key={`${track.videoId}-${item}`} type="button" className="flex w-full min-h-11 items-center justify-between text-left text-sm" onClick={() => void usePlayer.getState().playTracks(usePlayer.getState().queue, item)}>
                  <span className="truncate">{track.title}</span>
                  <span className="text-mist">{track.artist}</span>
                </button>
              )
            })}
          </div>
        )
      })()}
        </>
      )}
    </PlayerSheet>
  )
}

function Round({ children, label, onClick }: { children: ReactNode; label: string; onClick: () => void }) {
  return <button type="button" className="grid h-11 w-11 place-items-center rounded-full [&>svg]:h-5 [&>svg]:w-5" aria-label={label} onClick={onClick}>{children}</button>
}

export function QueuePage() {
  const queue = usePlayer((state) => state.queue)
  const index = usePlayer((state) => state.index)
  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold">Play queue</h1>
      {queue.length === 0 && <Empty title="Queue is empty" body="Play a song or an album and the upcoming tracks land here." />}
      {queue.map((track, item) => (
        <div key={`${track.videoId}-${item}`}>
          {item === index + 1 && <h2 className="mb-2 mt-6 text-sm uppercase tracking-[0.14em] text-lavender">Up next</h2>}
          <div className={item === index ? 'rounded-2xl bg-white/5' : ''}>
            <TrackRow track={track} tracks={queue} index={item} />
            <div className="flex items-center justify-end gap-3 pr-2">
              {track.suggested && <span className="mb-2 text-xs text-lavender">Suggested</span>}
              <button type="button" className="-mt-10 mb-2 min-h-11 px-3 text-xs text-mist" onClick={() => usePlayer.getState().removeAt(item)}>Remove</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function StatsPage() {
  const { data } = useCachedQuery<{ stats: Stats; history: HistoryEvent[] }>('/api/history')
  const stats = data?.stats ?? null
  const history = data?.history ?? []
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Recently Played</h1>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Plays" value={String(stats?.plays ?? '…')} />
        <Tile label="Likes" value={String(stats?.likes ?? '…')} />
        <Tile label="Songs" value={String(stats?.tracks ?? '…')} />
        <Tile label="Heard" value={stats ? formatHours(stats.listenedSeconds) : '…'} />
      </div>
      <h2 className="text-lg font-semibold">History</h2>
      {history.map((event) => (
        <button key={event.id} type="button" className="flex w-full items-center justify-between rounded-2xl bg-card px-4 py-3 text-left" onClick={() => void usePlayer.getState().playTracks([event.track], 0)}>
          <span>
            <span className="block font-medium">{event.track.title}</span>
            <span className="text-sm text-mist">{event.track.artist}</span>
          </span>
          <span className="text-sm text-mist">{formatTime(event.listenedSeconds)}</span>
        </button>
      ))}
      {history.length === 0 && <p className="text-sm text-mist">Plays you start from now on are listed here.</p>}
    </div>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl bg-card p-4">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-sm text-mist">{label}</div>
    </div>
  )
}

export function SettingsPage() {
  const user = useSession((state) => state.user)
  const settings = useSession((state) => state.settings)
  const setUser = useSession((state) => state.setUser)
  const [name, setName] = useState(user?.displayName || '')
  const [auto, setAuto] = useState(settings?.autoDownload ?? true)
  const settingsQuery = useCachedQuery<{ settings: { autoDownload: boolean }; storage: { musicBytes: number; diskFree: number; diskTotal: number; maxTracks: number }; storedTracks: number; build: string; user?: typeof user }>('/api/settings')
  const info = settingsQuery.data
  const [message, setMessage] = useState('')
  const [updateNote, setUpdateNote] = useState('')
  const [checking, setChecking] = useState(false)
  const running = pageRevision()
  useEffect(() => {
    if (!info) return
    setAuto(info.settings.autoDownload)
    setName((current) => current || user?.displayName || '')
  }, [info, user?.displayName])
  async function save(event: FormEvent) {
    event.preventDefault()
    const data = await api<{ user: typeof user; settings: { autoDownload: boolean; volume: number } }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ displayName: name, autoDownload: auto }),
    })
    if (data.user) {
      setUser(data.user, data.settings)
      if (info) remember(data.user.id, '/api/settings', { ...info, user: data.user, settings: data.settings })
      invalidate(['/api/me', '/api/home'])
    }
    setMessage('Saved.')
  }
  async function checkUpdate() {
    setChecking(true)
    setUpdateNote('')
    try {
      const latest = await api<{ build: string; revision: string }>('/api/version', { cache: 'no-store' })
      if (!running || latest.revision === running) setUpdateNote(`Version ${latest.build} is already the latest.`)
      else setUpdateNote(`Version ${latest.build} is ready. Refresh to install it.`)
    } catch (reason) {
      setUpdateNote(reason instanceof Error ? reason.message : 'Could not check for an update.')
    } finally {
      setChecking(false)
    }
  }
  return (
    <form onSubmit={(event) => void save(event)} className="mx-auto max-w-lg space-y-4">
      <h1 className="text-xl font-bold">Settings and privacy</h1>
      <MembershipInfo />
      <Link to="/account" className="block text-sm text-gold">Account & membership details →</Link>
      <label className="block text-sm text-mist">
        Display name
        <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 h-12 w-full rounded-2xl border border-white/10 bg-card px-4 text-paper outline-none focus:border-accent" />
      </label>
      <label className="flex min-h-14 items-center justify-between rounded-2xl bg-card px-4">
        <span>
          <span className="block font-medium text-paper">Download when you press play</span>
          <span className="text-sm text-mist">Songs already stored play immediately.</span>
        </span>
        <input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} className="h-5 w-5 accent-[#B31072]" />
      </label>
      {info && (
        <div className="rounded-2xl bg-card p-4 text-sm text-mist">
          <p>{formatBytes(info.storage.musicBytes)} of music stored</p>
          <p>{info.storedTracks} / {info.storage.maxTracks} songs</p>
          <p>{formatBytes(info.storage.diskFree)} free of {formatBytes(info.storage.diskTotal)}</p>
        </div>
      )}
      <section className="rounded-2xl bg-card p-4">
        <h2 className="font-medium text-paper">Check for update</h2>
        <p className="mt-2 text-sm text-mist">Version {info?.build || '…'}{running ? ` · ${running}` : ''}</p>
        <p className="mt-1 text-sm text-mist">Refresh loads the newest Reso on this device.</p>
        {updateNote && <p className="mt-2 text-sm text-gold">{updateNote}</p>}
        <div className="mt-3 grid gap-2">
          <button type="button" className="h-12 rounded-2xl bg-white/5 font-medium" disabled={checking} onClick={() => void checkUpdate()}>{checking ? 'Checking…' : 'Check for update'}</button>
          <button type="button" className="h-12 rounded-2xl bg-accent font-semibold text-white" onClick={reloadApp}>Refresh</button>
        </div>
      </section>
      {message && <p className="text-sm text-gold">{message}</p>}
      <button type="submit" className="h-12 w-full rounded-full bg-accent font-semibold text-white">Save</button>
      <Link to="/profile" className="block text-center text-sm text-gold">Profile</Link>
    </form>
  )
}

export function ProfilePage() {
  const user = useSession((state) => state.user)
  const logout = useSession((state) => state.logout)
  const navigate = useNavigate()
  const { data } = useCachedQuery<{ stats: Stats }>('/api/me')
  const stats = data?.stats ?? null
  const [confirm, setConfirm] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [photoMessage, setPhotoMessage] = useState('')
  async function uploadPhoto(file: File) {
    setUploading(true)
    setPhotoMessage('')
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')
      if (!context) {
        bitmap.close()
        throw new Error('Could not prepare your photo.')
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const result = await api<{ user: User }>('/api/account/avatar', {
        method: 'POST',
        body: JSON.stringify({ imageBase64: canvas.toDataURL('image/jpeg', 0.86) }),
      })
      useSession.getState().setUser(result.user)
      invalidate(['/api/me', '/api/settings'])
      setPhotoMessage('Profile photo updated.')
    } catch (reason) {
      setPhotoMessage(reason instanceof Error ? reason.message : 'Could not upload your photo.')
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className="profile-page mx-auto space-y-4">
      <div className="py-2">
        <div className="mb-4 flex items-center gap-4">
          <button
            type="button"
            className="relative"
            disabled={uploading}
            aria-label="Change profile photo"
            onClick={() => photoInput.current?.click()}
          >
            <span className="profile-avatar h-[84px] w-[84px] text-3xl">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt="Profile picture" />
              ) : (
                (user?.displayName || 'R').slice(0, 1).toUpperCase()
              )}
            </span>
            <span className="absolute bottom-0 right-0 grid h-7 w-7 place-items-center rounded-full border border-white/25 bg-card">
              <Camera size={15} />
            </span>
          </button>
          <button
            type="button"
            className="h-[38px] rounded-full bg-white/10 px-4 text-[13px] font-semibold"
            disabled={uploading}
            onClick={() => photoInput.current?.click()}
          >
            {uploading ? 'Uploading…' : 'Edit photo'}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Choose profile photo"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void uploadPhoto(file)
              event.target.value = ''
            }}
          />
        </div>
        {photoMessage && (
          <p role="status" className="text-sm text-gold">
            {photoMessage}
          </p>
        )}
        <h1 className="mt-3 text-xl font-bold">{user?.displayName}</h1>
        <p className="text-mist">@{user?.username}</p>
        <PremiumBadge className="mt-3" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="profile-stat">{stats?.tracks ?? 0} Songs</div>
        <div className="profile-stat">{stats?.likes ?? 0} Likes</div>
        <div className="profile-stat">{stats?.plays ?? 0} Plays</div>
      </div>
      <Link to="/account" className="profile-action">
        Account
        <ChevronRight size={20} />
      </Link>
      <Link to="/settings" className="profile-action">
        Settings and privacy
        <ChevronRight size={20} />
      </Link>
      <Link to="/stats" className="profile-action">
        Listening history
        <ChevronRight size={20} />
      </Link>
      {!confirm ? (
        <button
          type="button"
          className="h-12 w-full rounded-full bg-[#47122D] font-semibold"
          onClick={() => setConfirm(true)}
        >
          Log out
        </button>
      ) : (
        <div className="rounded-3xl bg-side p-4">
          <p>Log out of Reso on this browser?</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="h-11 flex-1 rounded-full bg-white/5"
              onClick={() => setConfirm(false)}
            >
              Stay
            </button>
            <button
              type="button"
              className="h-11 flex-1 rounded-full bg-accent font-semibold text-white"
              onClick={() => void logout().then(() => navigate('/welcome'))}
            >
              Log out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
