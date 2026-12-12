import { Download, Heart, Pause, Play } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { invalidate } from '../cache'
import { formatTime, swatch } from '../format'
import { usePlayer } from '../player'
import type { SearchHit, Track } from '../types'

export function Mark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden="true">
      <rect width="512" height="512" rx="116" fill="#B31072" />
      <rect x="134" y="114" width="48" height="284" rx="4" fill="#FFFFFF" />
      <rect x="204" y="114" width="114" height="44" rx="4" fill="#FFFFFF" />
      <rect x="204" y="182" width="144" height="44" rx="4" fill="#F4C7E1" />
      <rect x="204" y="250" width="108" height="44" rx="4" fill="#FFFFFF" />
      <polygon points="212,294 264,294 366,398 312,398" fill="#FFFFFF" />
    </svg>
  )
}

export function Artwork({
  src,
  title,
  className = 'h-12 w-12',
}: {
  src?: string | null
  title: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div
        className={`${className} grid shrink-0 place-items-center rounded-2xl text-sm font-semibold text-white`}
        style={{ background: `linear-gradient(145deg, ${swatch(title)}, #0B0810)` }}
        aria-hidden="true"
      >
        {title.slice(0, 1).toUpperCase()}
      </div>
    )
  }
  return (
    <img
      src={src}
      alt=""
      className={`${className} shrink-0 rounded-2xl object-cover`}
      onError={() => setFailed(true)}
    />
  )
}

export function hitToTrack(hit: SearchHit): Track {
  if (hit.track) return { ...hit.track, artworkUrl: hit.track.artworkUrl || hit.thumbnail || null }
  return {
    id: hit.trackId || '',
    videoId: hit.videoId,
    title: hit.title,
    artist: hit.artist,
    album: hit.album,
    duration: hit.duration,
    artworkUrl: hit.thumbnail || null,
    status: hit.available ? 'ready' : 'missing',
    streamUrl: null,
  }
}

export function TrackRow({
  track,
  tracks,
  index = 0,
  showAlbum = false,
  showTime = false,
}: {
  track: Track
  tracks?: Track[]
  index?: number
  showAlbum?: boolean
  showTime?: boolean
}) {
  const playTracks = usePlayer((state) => state.playTracks)
  const current = usePlayer((state) => state.queue[state.index])
  const playing = usePlayer((state) => state.playing)
  const pending = usePlayer((state) => state.pending)
  const active = current?.videoId === track.videoId && (current?.id === track.id || !track.id)
  const [loved, setLoved] = useState(Boolean(track.favourite))
  const [busy, setBusy] = useState(false)
  const queue = tracks?.length ? tracks : [track]

  async function ensureId() {
    if (track.id) return track.id
    const created = await api<{ track: Track }>('/api/downloads', {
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
    return created.track.id
  }

  return (
    <div className={`group flex w-full min-w-0 max-w-full items-center gap-2 rounded-2xl px-1 py-2 min-h-14 sm:gap-3 sm:px-2 ${active ? 'bg-white/10' : 'hover:bg-white/5'}`}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => void playTracks(queue, index)}>
        <span className="relative shrink-0">
          <Artwork src={track.artworkUrl} title={track.title} />
          <span className="absolute inset-0 grid place-items-center rounded-2xl bg-black/35 opacity-0 transition group-hover:opacity-100">
            {active && playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-medium ${active ? 'text-gold' : 'text-paper'}`}>{track.title}</span>
          <span className="block truncate text-sm text-mist">{track.artist}{showAlbum && track.album ? ` · ${track.album}` : ''}</span>
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-1 sm:gap-3">
        {pending && pending.title === track.title ? (
          <span className="hidden text-xs text-gold sm:inline">{pending.status} {pending.progress}%</span>
        ) : (
          <span className={`${showTime ? '' : 'hidden sm:inline'} text-sm tabular-nums text-mist`}>{track.duration ? formatTime(track.duration) : ''}</span>
        )}
        {track.status !== 'ready' && (
          <button
            type="button"
            className="grid h-11 w-11 place-items-center rounded-full text-mist hover:text-gold"
            aria-label={`Download ${track.title}`}
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void ensureId().finally(() => setBusy(false))
            }}
          >
            <Download size={18} />
          </button>
        )}
        <button
          type="button"
          className={`grid h-11 w-11 place-items-center rounded-full ${loved ? 'text-gold' : 'text-mist hover:text-paper'}`}
          aria-label={loved ? `Remove ${track.title} from favourites` : `Save ${track.title} to favourites`}
          aria-pressed={loved}
          onClick={() => {
            setBusy(true)
            void ensureId()
              .then((id) => api<{ favourite: boolean }>(`/api/favourites/${id}`, { method: 'POST' }))
              .then((result) => {
                setLoved(result.favourite)
                invalidate(['/api/favourites', '/api/home', '/api/tracks', '/api/me'])
              })
              .finally(() => setBusy(false))
          }}
        >
          <Heart size={18} fill={loved ? 'currentColor' : 'none'} />
        </button>
      </span>
    </div>
  )
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-white/5 bg-card/70 px-6 py-12 text-center">
      <Mark className="mx-auto h-12 w-12" />
      <h2 className="mt-4 text-xl font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-mist">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Pill({ children, onClick, active = false, className = '' }: { children: ReactNode; onClick?: () => void; active?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-11 rounded-full px-3 text-sm font-medium ${active ? 'bg-accent text-white' : 'bg-white/5 text-mist hover:text-paper'} ${className}`}
    >
      {children}
    </button>
  )
}
