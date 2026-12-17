import { Heart, ListMusic, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { invalidate } from '../cache'
import { Link, useLocation } from 'react-router-dom'
import { formatTime } from '../format'
import { useJam } from '../jam'
import { usePlayer, type BufferRange } from '../player'
import { Artwork, ArtworkWash } from './music'

export function SeekBar({ currentTime, duration, ranges }: { currentTime: number; duration: number; ranges: BufferRange[] }) {
  const ratio = (value: number) => (duration > 0 ? Math.min(100, Math.max(0, (value / duration) * 100)) : 0)
  return (
    <div className="seek">
      <div className="seek-track" aria-hidden>
        {ranges.map(([start, end], index) => (
          <span key={`${index}-${start}-${end}`} className="seek-buffer" style={{ left: `${ratio(start)}%`, width: `${Math.max(0, ratio(end) - ratio(start))}%` }} />
        ))}
      </div>
      <input
        className="range seek-input"
        style={{ ['--progress' as string]: `${ratio(currentTime)}%` }}
        type="range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={duration ? Math.min(currentTime, duration) : 0}
        aria-label="Seek"
        aria-valuetext={formatTime(currentTime)}
        onChange={(event) => usePlayer.getState().seek(Number(event.target.value))}
      />
    </div>
  )
}

function useUpNext() {
  const queue = usePlayer((state) => state.queue)
  const index = usePlayer((state) => state.index)
  const order = usePlayer((state) => state.order)
  const shuffle = usePlayer((state) => state.shuffle)
  const sequence = shuffle && order.length === queue.length ? order : queue.map((_, item) => item)
  const place = sequence.indexOf(index)
  const next = place < 0 ? undefined : queue[sequence[place + 1]]
  return next ?? null
}

export function PlayerBar() {
  const track = usePlayer((state) => state.queue[state.index] ?? null)
  const upNext = useUpNext()
  const playing = usePlayer((state) => state.playing)
  const waiting = usePlayer((state) => state.waiting)
  const currentTime = usePlayer((state) => state.currentTime)
  const duration = usePlayer((state) => state.duration || track?.duration || 0)
  const volume = usePlayer((state) => state.volume)
  const shuffle = usePlayer((state) => state.shuffle)
  const repeat = usePlayer((state) => state.repeat)
  const pending = usePlayer((state) => state.pending)
  const error = usePlayer((state) => state.error)
  const ranges = usePlayer((state) => state.bufferedRanges)
  const jamRoom = useJam((state) => state.room)
  const here = useLocation()
  if (!track && !pending) return null
  return (
    <footer className="playback-dock hidden min-h-[68px] shrink-0 items-center gap-3 border-t border-white/10 px-3 py-1 lg:flex">
      <ArtworkWash src={track?.artworkUrl} />
      <Link to="/now" state={{ background: here }} className="flex min-w-0 w-52 items-center gap-2">
        <Artwork src={track?.artworkUrl} title={track?.title || pending?.title || 'Reso'} className="h-[38px] w-[38px]" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">{track?.title || pending?.title}</span>
          <span className="block truncate text-[13px] text-mist">{track?.artist || pending?.status}</span>
          {upNext && <span className="block truncate text-xs text-lavender">Up next · {upNext.title}</span>}
        </span>
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-center gap-1">
          <IconButton label={shuffle ? 'Shuffle on' : 'Shuffle off'} pressed={shuffle} onClick={() => usePlayer.getState().toggleShuffle()}>
            <Shuffle size={18} className={shuffle ? 'text-gold' : ''} />
          </IconButton>
          <IconButton label="Previous" onClick={() => usePlayer.getState().previous()}><SkipBack size={20} /></IconButton>
          <button type="button" className="play-primary grid h-[38px] w-[38px] place-items-center rounded-full" aria-label={playing ? 'Pause' : 'Play'} onClick={() => usePlayer.getState().toggle()}>
            {playing && !waiting ? <Pause size={22} /> : <Play size={22} className="translate-x-px" />}
          </button>
          <IconButton label="Next" onClick={() => usePlayer.getState().next()}><SkipForward size={20} /></IconButton>
          <IconButton label={`Repeat ${repeat}`} pressed={repeat !== 'off'} onClick={() => usePlayer.getState().cycleRepeat()}>
            {repeat === 'one' ? <Repeat1 size={18} className="text-gold" /> : <Repeat size={18} className={repeat === 'all' ? 'text-gold' : ''} />}
          </IconButton>
        </div>
        <div className="mx-auto mt-1 flex max-w-xl items-center gap-3 text-xs tabular-nums text-mist">
          <span className="w-10 text-right">{formatTime(currentTime)}</span>
          <SeekBar currentTime={currentTime} duration={duration} ranges={ranges} />
          <span className="w-10">{formatTime(duration)}</span>
        </div>
        {(error || pending || (waiting && playing)) && <p className="truncate text-center text-xs text-gold">{error || (pending ? `${pending.status} · ${pending.progress}%` : 'Buffering…')}</p>}
      </div>
      <div className="flex w-52 items-center gap-1">
        <Link to={jamRoom ? `/jam/${jamRoom.code}` : '/jam'} className={`grid h-11 w-11 place-items-center rounded-full hover:text-paper ${jamRoom ? 'text-accent' : 'text-mist'}`} aria-label="Jam session"><Radio size={18} /></Link>
        <Link to="/queue" className="grid h-11 w-11 place-items-center rounded-full text-mist hover:text-paper" aria-label="Play queue"><ListMusic size={18} /></Link>
        <button type="button" className="grid h-11 w-11 place-items-center text-mist" aria-label={volume === 0 ? 'Unmute' : 'Mute'} onClick={() => usePlayer.getState().setVolume(volume === 0 ? 0.8 : 0)}>
          {volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <input className="range" style={{ ['--progress' as string]: `${volume * 100}%` }} type="range" min={0} max={1} step={0.01} value={volume} aria-label="Volume" onChange={(event) => usePlayer.getState().setVolume(Number(event.target.value))} />
      </div>
    </footer>
  )
}

export function MiniPlayer({ count = 0, docked = false }: { count?: number; docked?: boolean }) {
  const track = usePlayer((state) => state.queue[state.index] ?? null)
  const playing = usePlayer((state) => state.playing)
  const pending = usePlayer((state) => state.pending)
  const error = usePlayer((state) => state.error)
  const waiting = usePlayer((state) => state.waiting)
  const currentTime = usePlayer((state) => state.currentTime)
  const duration = usePlayer((state) => state.duration || track?.duration || 0)
  const ranges = usePlayer((state) => state.bufferedRanges)
  const here = useLocation()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!track && !pending) return null
  return (
    <div
      className={
        docked
          ? 'apk-mini-player shrink-0 relative lg:hidden'
          : 'apk-mini-player fixed inset-x-2 bottom-[4rem] z-30 lg:hidden'
      }
      style={docked ? undefined : { marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-center gap-1.5 px-2">
        <Link
          to="/now"
          state={{ background: here }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2"
        >
          <Artwork src={track?.artworkUrl} title={track?.title || 'Reso'} className="mini-art" />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium">
              {track?.title || pending?.title}
            </span>
            <span className="block truncate text-[13px] text-paper/90">
              {note ||
                error ||
                (pending
                  ? `${pending.status} ${pending.progress}%`
                  : waiting && playing
                    ? 'Buffering…'
                    : track?.artist)}
            </span>
          </span>
        </Link>
        {count > 0 && (
          <Link to="/downloads" className="text-xs text-gold">
            {count}
          </Link>
        )}
        {track?.id && (
          <button
            type="button"
            className="icon-button text-paper"
            aria-label={track.favourite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void api<{ favourite: boolean }>(`/api/favourites/${track.id}`, { method: 'POST' })
                .then((result) => {
                  usePlayer.setState((state) => ({
                    queue: state.queue.map((item) =>
                      item.id === track.id ? { ...item, favourite: result.favourite } : item,
                    ),
                  }))
                  invalidate(['/api/favourites', '/api/home', '/api/tracks', '/api/me'])
                  setNote('')
                })
                .catch((reason) =>
                  setNote(reason instanceof Error ? reason.message : 'Could not save.'),
                )
                .finally(() => setBusy(false))
            }}
          >
            <Heart
              size={18}
              className={track.favourite ? 'text-gold' : ''}
              fill={track.favourite ? 'currentColor' : 'none'}
            />
          </button>
        )}
        <button
          type="button"
          className="icon-button mini-play-toggle text-white"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => usePlayer.getState().toggle()}
        >
          {playing ? (
            <Pause size={21} fill="currentColor" />
          ) : (
            <Play size={21} fill="currentColor" />
          )}
        </button>
      </div>
      <div className="px-2.5">
        <SeekBar
          currentTime={currentTime}
          duration={duration || pending?.progress || 0}
          ranges={ranges}
        />
      </div>
    </div>
  )
}

function IconButton({ children, label, onClick, pressed = false }: { children: ReactNode; label: string; onClick: () => void; pressed?: boolean }) {
  return (
    <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-paper hover:bg-white/5" aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  )
}
