import { Download, Heart, Pause, Play } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../api'
import { invalidate } from '../cache'
import { formatTime, swatch } from '../format'
import { usePlayer } from '../player'
import type { SearchHit, Track } from '../types'

export function Mark({ className = 'h-9 w-9' }: { className?: string }) {
  return <img src="/images/reso-mark.png" alt="" className={className} aria-hidden="true" />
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
  useEffect(() => setFailed(false), [src])
  if (!src || failed) {
    return (
      <div
        className={`${className} grid shrink-0 place-items-center rounded-[10px] text-sm font-semibold text-white`}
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
      className={`${className} shrink-0 rounded-[10px] object-cover`}
      onError={() => setFailed(true)}
    />
  )
}

export function ArtworkWash({ src }: { src?: string | null }) {
  if (!src) return null
  return (
    <div className="artwork-wash" aria-hidden="true">
      <img
        key={src}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={(event) => { event.currentTarget.hidden = true }}
      />
    </div>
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const queue = tracks?.length ? tracks : [track]

  return (
    <div
      className={`track-row group flex w-full min-w-0 max-w-full items-center gap-2 px-1 sm:px-2 ${active ? 'bg-white/10' : 'hover:bg-white/5'}`}
    >
      <button
        type="button"
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
        onClick={() => void playTracks(queue, index)}
      >
        <span className="relative shrink-0">
          <Artwork src={track.artworkUrl} title={track.title} className="h-[34px] w-[34px]" />
          <span className="absolute inset-0 grid place-items-center rounded-2xl bg-black/35 opacity-0 transition group-hover:opacity-100">
            {active && playing ? (
              <Pause size={16} />
            ) : (
              <Play size={16} className="translate-x-px" />
            )}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-[15px] font-medium ${active ? 'text-gold' : 'text-paper'}`}
          >
            {track.title}
          </span>
          <span className="block truncate text-[13px] text-mist">
            {track.artist}
            {showAlbum && track.album ? ` · ${track.album}` : ''}
          </span>
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-1 sm:gap-3">
        {pending && pending.title === track.title ? (
          <span className="hidden text-xs text-gold sm:inline">
            {pending.status} {pending.progress}%
          </span>
        ) : (
          <span className={`${showTime ? '' : 'hidden sm:inline'} text-[13px] tabular-nums text-mist`}>
            {track.duration ? formatTime(track.duration) : ''}
          </span>
        )}
        {track.status !== 'ready' && (
          <button
            type="button"
            className="grid h-11 w-11 place-items-center rounded-full text-mist hover:text-gold"
            aria-label={`Download ${track.title}`}
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void ensureTrackId(track)
                .catch((reason) =>
                  setError(reason instanceof Error ? reason.message : 'Could not download.'),
                )
                .finally(() => setBusy(false))
            }}
          >
            <Download size={18} />
          </button>
        )}
        <TrackFavourite track={track} />
        {error && (
          <span role="status" className="max-w-28 text-xs text-gold">
            {error}
          </span>
        )}
      </span>
    </div>
  )
}

async function ensureTrackId(track: Track) {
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

export function TrackFavourite({ track }: { track: Track }) {
  const [loved, setLoved] = useState(Boolean(track.favourite))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => setLoved(Boolean(track.favourite)), [track.id, track.videoId, track.favourite])
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        className={`icon-button ${loved ? 'text-gold' : 'text-mist hover:text-paper'}`}
        disabled={busy}
        aria-label={
          loved ? `Remove ${track.title} from favourites` : `Save ${track.title} to favourites`
        }
        aria-pressed={loved}
        onClick={() => {
          setBusy(true)
          setError('')
          void ensureTrackId(track)
            .then((id) => api<{ favourite: boolean }>(`/api/favourites/${id}`, { method: 'POST' }))
            .then((result) => {
              setLoved(result.favourite)
              invalidate(['/api/favourites', '/api/home', '/api/tracks', '/api/me'])
            })
            .catch((reason) =>
              setError(reason instanceof Error ? reason.message : 'Could not update favorites.'),
            )
            .finally(() => setBusy(false))
        }}
      >
        <Heart size={20} fill={loved ? 'currentColor' : 'none'} />
      </button>
      {error && (
        <span
          role="status"
          className="absolute right-0 top-full z-10 w-48 rounded-xl bg-side p-3 text-xs text-gold shadow-lift"
        >
          {error}
        </span>
      )}
    </span>
  )
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-3xl border border-white/5 bg-card/70 px-6 py-12 text-center">
      <Mark className="mx-auto h-12 w-12" />
      <h2 className="mt-4 text-xl font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-mist">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Pill({
  children,
  onClick,
  active = false,
  className = '',
}: {
  children: ReactNode
  onClick?: () => void
  active?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-9 rounded-full px-4 text-sm font-medium ${active ? 'bg-accent text-white' : 'bg-white/5 text-mist hover:text-paper'} ${className}`}
    >
      {children}
    </button>
  )
}
