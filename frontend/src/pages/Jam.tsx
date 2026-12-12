import { Check, Copy, Crown, Link2, Lock, LogOut, Plus, Radio, Search, Smartphone, Trash2, Unlock, Users, Globe } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Artwork } from '../components/music'
import { formatTime } from '../format'
import { useJam } from '../jam'
import type { SearchHit, Track } from '../types'

export function JamPage() {
  const { code: routeCode } = useParams<{ code?: string }>()
  const navigate = useNavigate()
  const room = useJam((s) => s.room)
  const connected = useJam((s) => s.connected)
  const busy = useJam((s) => s.busy)
  const error = useJam((s) => s.error)
  const notice = useJam((s) => s.notice)
  const startJam = useJam((s) => s.startJam)
  const joinJam = useJam((s) => s.joinJam)
  const leaveJam = useJam((s) => s.leaveJam)
  const endJam = useJam((s) => s.endJam)
  const addTrack = useJam((s) => s.addTrack)
  const removeTrack = useJam((s) => s.removeTrack)
  const selectTrack = useJam((s) => s.selectTrack)
  const toggleGuestControl = useJam((s) => s.toggleGuestControl)

  const [joinInput, setJoinInput] = useState(routeCode?.toUpperCase() || '')
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<Track[]>([])
  const autoJoinedCode = useRef<string | null>(null)

  useEffect(() => {
    const normalizedRoute = routeCode ? routeCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : ''
    if (!normalizedRoute) {
      autoJoinedCode.current = null
      return
    }
    if (room?.code === normalizedRoute) {
      autoJoinedCode.current = normalizedRoute
      return
    }
    if (autoJoinedCode.current !== normalizedRoute) {
      autoJoinedCode.current = normalizedRoute
      void joinJam(normalizedRoute)
      return
    }
    if (!busy && !room) {
      navigate('/jam', { replace: true })
    }
  }, [routeCode, room, busy, joinJam, navigate])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setResults([])
      return
    }
    const timer = setTimeout(() => {
      setSearching(true)
      void api<{ local?: Track[]; youtube?: SearchHit[] }>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((data) => {
          const local = data.local || []
          const seen = new Set(local.map((t) => t.videoId).filter(Boolean))
          const remote: Track[] = (data.youtube || [])
            .filter((h) => h.videoId && !seen.has(h.videoId))
            .slice(0, 8)
            .map((h) => ({
              id: h.trackId || '',
              videoId: h.videoId,
              title: h.title,
              artist: h.artist,
              album: h.album,
              duration: h.duration,
              artworkUrl: h.thumbnail || null,
              status: h.status || 'external',
            }))
          setResults([...local.slice(0, 8), ...remote])
        })
        .catch(() => setResults([]))
        .finally(() => setSearching(false))
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  function copyValue(kind: 'code' | 'link', text: string) {
    void navigator.clipboard?.writeText(text)
    setCopied(kind)
    setTimeout(() => setCopied(null), 2000)
  }

  async function handleStart() {
    const created = await startJam()
    if (created) navigate(`/jam/${created.code}`, { replace: true })
  }

  async function handleJoin(event: React.FormEvent) {
    event.preventDefault()
    const joined = await joinJam(joinInput)
    if (joined) navigate(`/jam/${joined.code}`, { replace: true })
  }

  async function handleLeave() {
    navigate('/jam', { replace: true })
    await leaveJam()
  }

  async function handleEnd() {
    navigate('/jam', { replace: true })
    await endJam()
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-gold">Live Listening</p>
          <h1 className="mt-1 flex items-center gap-3 text-3xl font-bold text-paper">
            <Radio className="text-accent" size={28} />
            Jam Session
          </h1>
          <p className="mt-1 text-sm text-mist">Listen in real-time sync with friends across Web and Android.</p>
        </div>
        {room && (
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${connected ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-amber-400/30 bg-amber-400/10 text-amber-200'}`}>
              <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              {connected ? 'Synced Live' : 'Reconnecting…'}
            </span>
          </div>
        )}
      </div>

      {error && <div role="alert" className="rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-gold">{error}</div>}
      {notice && !error && <div role="status" className="rounded-2xl border border-white/10 bg-card px-4 py-3 text-sm text-paper">{notice}</div>}

      {!room ? (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-3xl border border-white/10 bg-card p-6">
            <h2 className="text-xl font-semibold text-paper">Start a Jam</h2>
            <p className="mt-2 text-sm text-mist">
              Creates a 6-character code using your current queue so friends on Web or Android can join and listen together.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStart()}
              className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 font-semibold text-[#2A1208] disabled:opacity-50"
            >
              <Radio size={18} />
              {busy ? 'Starting…' : 'Start a Jam'}
            </button>
          </section>

          <section className="rounded-3xl border border-white/10 bg-card p-6">
            <h2 className="text-xl font-semibold text-paper">Join with Code</h2>
            <p className="mt-2 text-sm text-mist">
              Enter a 6-character Jam code shared by a friend to sync immediately.
            </p>
            <form onSubmit={(e) => void handleJoin(e)} className="mt-5 flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="ABC123"
                className="h-12 flex-1 rounded-2xl border border-white/15 bg-black/30 px-4 font-mono text-lg tracking-[0.25em] text-paper uppercase placeholder:text-mist/50 focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || joinInput.length !== 6}
                className="h-12 rounded-2xl bg-white/10 px-5 font-semibold text-paper hover:bg-white/15 disabled:opacity-40"
              >
                Join
              </button>
            </form>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-3xl border border-white/10 bg-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-mist">Invite Code</p>
                <p className="mt-1 font-mono text-3xl font-bold tracking-[0.22em] text-paper">{room.code}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyValue('code', room.code)}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-sm text-paper hover:bg-white/10"
                >
                  {copied === 'code' ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                  {copied === 'code' ? 'Copied' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  onClick={() => copyValue('link', `${window.location.origin}/jam/${room.code}`)}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-sm text-paper hover:bg-white/10"
                >
                  {copied === 'link' ? <Check size={16} className="text-emerald-400" /> : <Link2 size={16} />}
                  {copied === 'link' ? 'Link Copied' : 'Copy Link'}
                </button>
                {room.isHost ? (
                  <button
                    type="button"
                    onClick={() => void handleEnd()}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-accent/20 px-4 text-sm font-medium text-gold hover:bg-accent/30"
                  >
                    <LogOut size={16} /> End Jam
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleLeave()}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-medium text-paper hover:bg-white/15"
                  >
                    <LogOut size={16} /> Leave Jam
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-mist">
                  <Users size={14} /> {room.participantCount} listening:
                </span>
                {room.participants.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-paper">
                    {p.isHost && <Crown size={12} className="text-gold" />}
                    {p.displayName}
                    {p.client === 'android' ? <Smartphone size={11} className="text-mist" /> : <Globe size={11} className="text-mist" />}
                  </span>
                ))}
              </div>
              {room.isHost ? (
                <button
                  type="button"
                  onClick={toggleGuestControl}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-paper hover:bg-white/10"
                >
                  {room.guestsCanControl ? <Unlock size={14} className="text-emerald-400" /> : <Lock size={14} className="text-gold" />}
                  {room.guestsCanControl ? 'Guests can control playback' : 'Host-only playback controls'}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-mist">
                  {room.canControl ? <Unlock size={13} className="text-emerald-400" /> : <Lock size={13} className="text-gold" />}
                  {room.canControl ? 'You can control playback & queue' : 'You can add songs to queue'}
                </span>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-white/10 bg-card p-6">
            <h2 className="text-lg font-semibold text-paper">Add to Jam Queue</h2>
            <div className="relative mt-3">
              <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-mist" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search songs to add to this Jam…"
                className="h-11 w-full rounded-2xl border border-white/15 bg-black/30 pl-10 pr-4 text-sm text-paper placeholder:text-mist focus:border-accent focus:outline-none"
              />
            </div>
            {searching && <p className="mt-3 text-xs text-mist">Searching…</p>}
            {results.length > 0 && (
              <div className="mt-3 max-h-64 space-y-1 overflow-y-auto scroll-thin">
                {results.map((track) => (
                  <div key={`${track.id}-${track.videoId}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5">
                    <Artwork src={track.artworkUrl} title={track.title} className="h-10 w-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-paper">{track.title}</p>
                      <p className="truncate text-xs text-mist">{track.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        addTrack(track)
                        setQuery('')
                        setResults([])
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-accent/20 px-3 text-xs font-medium text-gold hover:bg-accent/30"
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-white/10 bg-card p-6">
            <h2 className="text-lg font-semibold text-paper">Shared Queue ({room.queue.length})</h2>
            {room.queue.length === 0 ? (
              <p className="mt-3 text-sm text-mist">No songs in this Jam yet. Search above to add the first track.</p>
            ) : (
              <div className="mt-3 space-y-1">
                {room.queue.map((track, idx) => {
                  const active = idx === room.index
                  return (
                    <div
                      key={`${track.id || track.videoId}-${idx}`}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2 ${active ? 'bg-accent/15 border border-accent/30' : 'hover:bg-white/5'}`}
                    >
                      <button
                        type="button"
                        disabled={!room.canControl}
                        onClick={() => selectTrack(idx)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                      >
                        <Artwork src={track.artworkUrl} title={track.title} className="h-11 w-11 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className={`truncate text-sm font-medium ${active ? 'text-gold' : 'text-paper'}`}>{track.title}</p>
                          <p className="truncate text-xs text-mist">
                            {track.artist}
                            {track.duration > 0 ? ` · ${formatTime(track.duration)}` : ''}
                            {track.addedBy ? ` · Added by ${track.addedBy}` : ''}
                          </p>
                        </div>
                      </button>
                      {room.canControl && (
                        <button
                          type="button"
                          aria-label={`Remove ${track.title}`}
                          onClick={() => removeTrack(idx)}
                          className="grid h-8 w-8 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-paper"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
