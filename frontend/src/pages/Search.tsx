import { ChevronLeft } from 'lucide-react'
import { FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { fetchQuery, peek } from '../cache'
import { hitToTrack, Pill, TrackRow } from '../components/music'
import { usePlayer } from '../player'
import { useSession } from '../session'
import type { SearchHit } from '../types'
import { useCachedQuery } from '../useCachedQuery'

type Payload = {
  query: string
  local: SearchHit['track'][]
  songs: SearchHit[]
  artists: SearchHit[]
  albums: SearchHit[]
  error: string | null
}

function looksLikeVideoLink(value: string) {
  return /youtu\.be\/|youtube\.com\/|music\.youtube\.com\//i.test(value.trim())
}

export function SearchPage({ onClose, active = true }: { onClose?: () => void; active?: boolean }) {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const onSearch = location.pathname === '/search'
  const initial = onSearch ? params.get('q') || '' : ''
  const [text, setText] = useState(initial)
  const field = useRef<HTMLInputElement>(null)
  const [addingLink, setAddingLink] = useState(false)
  const [results, setResults] = useState<{
    key: string
    local: Payload['local']
    catalogue?: Payload
  } | null>(null)
  const [details, setDetails] = useState<{ key: string; payload: Payload } | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('All')
  const userId = useSession((state) => state.user?.id || '')

  const queryText = text.trim().replace(/\s+/g, ' ')
  const searchKey = JSON.stringify([userId, queryText])
  const searchPath = `/api/search?q=${encodeURIComponent(queryText)}`
  const searchable = Boolean(userId && queryText && !looksLikeVideoLink(queryText))
  const updateParams = useRef(setParams)

  useEffect(() => {
    updateParams.current = setParams
  }, [setParams])


  useEffect(() => {
    if (onSearch && initial) setText(initial)
  }, [initial, onSearch])

  useEffect(() => {
    if (active) field.current?.focus()
    else field.current?.blur()
  }, [active])

  useEffect(() => {
    setError('')
    setDetails(null)
    if (!active || !onSearch || !searchable) {
      setResults(null)
      return
    }

    const controller = new AbortController()
    const { signal } = controller
    const localPath = `${searchPath}&scope=local`
    const cachedLocal = peek<Payload>(userId, localPath)
    setResults({ key: searchKey, local: cachedLocal?.local || [] })

    const localRequest = fetchQuery<Payload>(userId, localPath, signal, 0)
      .then((payload) => {
        if (!signal.aborted) setResults({ key: searchKey, local: payload.local })
        return payload.local
      })
      .catch(() => cachedLocal?.local || [])

    const timer = window.setTimeout(async () => {
      const current = new URLSearchParams(window.location.search).get('q') || ''
      if (current !== queryText) updateParams.current({ q: queryText }, { replace: true })

      const catalogueRequest = fetchQuery<Payload>(userId, `${searchPath}&scope=songs`, signal)
        .catch((): Payload => ({
          query: queryText, local: [], songs: [], artists: [], albums: [],
          error: 'Music search is unavailable right now. Songs already stored are still listed.',
        }))
      const [local, catalogue] = await Promise.all([localRequest, catalogueRequest])
      if (!signal.aborted) setResults({ key: searchKey, local, catalogue })
    }, 350)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, onSearch, queryText, searchable, searchKey, searchPath, userId])

  const current = results?.key === searchKey ? results : null
  const songsReady = Boolean(current?.catalogue)

  useEffect(() => {
    if (!active || !onSearch || !songsReady) return
    const controller = new AbortController()
    const { signal } = controller
    void fetchQuery<Payload>(userId, `${searchPath}&scope=details`, signal)
      .then((payload) => {
        if (!signal.aborted) setDetails({ key: searchKey, payload })
      })
      .catch(() => {
        if (!signal.aborted) setError('Could not load artists and albums.')
      })
    return () => controller.abort()
  }, [active, onSearch, songsReady, searchKey, searchPath, userId])

  async function playLink(event: FormEvent) {
    event.preventDefault()
    const url = text.trim()
    if (!looksLikeVideoLink(url) || addingLink) return
    setError('')
    setAddingLink(true)
    try {
      const result = await api<{ track: NonNullable<SearchHit['track']> }>('/api/downloads', {
        method: 'POST',
        body: JSON.stringify({ url }),
      })
      await usePlayer.getState().playTracks([result.track], 0)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add that link.')
    } finally {
      setAddingLink(false)
    }
  }

  const songs = current?.catalogue?.songs || []
  const local = (current?.local || []).filter((track): track is NonNullable<typeof track> => Boolean(track))
  const data = details?.key === searchKey ? details.payload : null

  const close = () => {
    if (onClose) onClose()
    else navigate(-1)
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[#170d19]">
      <div className="app-header flex items-center gap-2">
        <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/5 text-paper" aria-label="Close search" onClick={close}>
          <ChevronLeft size={22} />
        </button>
        <form className="min-w-0 flex-1" onSubmit={(event) => void playLink(event)}>
          <label className="block min-w-0">
            <span className="sr-only">Search</span>
            <input
              ref={field}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Songs, artists, albums"
              className="h-12 w-full min-w-0 rounded-full border border-white/10 bg-card px-4 text-base outline-none focus:border-accent"
              enterKeyHint="search"
              autoComplete="off"
            />
          </label>
        </form>
      </div>
      <div className="page-scroll scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto">
      <div className="grid grid-cols-4 gap-2">
        {['All', 'Songs', 'Artists', 'Albums'].map((item) => (
          <Pill key={item} className="w-full px-1" active={tab === item} onClick={() => setTab(item)}>{item}</Pill>
        ))}
      </div>
      {error && <p className="text-sm text-gold">{error}</p>}
      {current?.catalogue?.error && <p className="text-sm text-gold">{current.catalogue.error}</p>}
      {data?.error && <p className="text-sm text-gold">{data.error}</p>}
      {!text.trim() && <p className="text-mist">Saved songs are listed first, then results from YouTube Music.</p>}
      {searchable && !songsReady && <p className="text-sm text-mist">Looking for songs…</p>}
      {(tab === 'All' || tab === 'Songs') && local.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">In your library</h2>
          {local.map((track, index) => <TrackRow key={track.id} track={track} tracks={local} index={index} showAlbum showTime />)}
        </section>
      )}
      {(tab === 'All' || tab === 'Songs') && songs.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Songs</h2>
          {songs.map((hit, index) => (
            <TrackRow key={`${hit.videoId}-${index}`} track={hitToTrack(hit)} tracks={songs.map(hitToTrack)} index={index} showAlbum showTime />
          ))}
        </section>
      )}
      {(tab === 'All' || tab === 'Artists') && (data?.artists.length || 0) > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Artists</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data?.artists.map((artist) => (
              <Link key={artist.artistId || artist.title} to={`/artist/${encodeURIComponent(artist.title)}`} className="rounded-3xl bg-card p-4">
                <div className="text-lg font-semibold">{artist.title}</div>
                <div className="text-sm text-mist">Artist</div>
              </Link>
            ))}
          </div>
        </section>
      )}
      {(tab === 'All' || tab === 'Albums') && (data?.albums.length || 0) > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Albums</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data?.albums.map((album) => (
              <Link key={album.albumId || album.title} to={`/album/${encodeURIComponent(album.title)}`} className="rounded-3xl bg-card p-4">
                <div className="font-semibold">{album.title}</div>
                <div className="text-sm text-mist">{album.artist}</div>
              </Link>
            ))}
          </div>
        </section>
      )}
      </div>
    </div>
  )
}

export function Explore() {
  const { data } = useCachedQuery<{ trending: NonNullable<SearchHit['track']>[]; artists: Array<{ name: string; count: number }>; playlists: Array<{ id: string; name: string; count: number }> }>('/api/explore')
  const genres = ['Lo-fi', 'Jazz', 'Piano', 'Ambient', 'Soul', 'Focus']
  return (
    <div className="min-w-0 max-w-full space-y-6">
      <h1 className="text-3xl font-semibold">Explore</h1>
      <div className="flex flex-wrap gap-2">
        {genres.map((genre) => (
          <Link key={genre} to={`/search?q=${encodeURIComponent(genre)}`} className="inline-flex min-h-11 items-center rounded-full bg-white/5 px-4 text-sm text-mist hover:text-paper">{genre}</Link>
        ))}
      </div>
      <section>
        <h2 className="mb-2 text-lg font-semibold">Most played on this server</h2>
        {data?.trending.length ? data.trending.map((track, index) => (
          <TrackRow key={track.id} track={track} tracks={data.trending} index={index} />
        )) : <p className="text-sm text-mist">Songs show up here after they have been stored.</p>}
      </section>
      <section>
        <h2 className="mb-2 text-lg font-semibold">Artists in the library</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {data?.artists.map((artist) => (
            <Link key={artist.name} to={`/artist/${encodeURIComponent(artist.name)}`} className="rounded-3xl bg-card p-4">
              <div className="font-semibold">{artist.name}</div>
              <div className="text-sm text-mist">{artist.count} songs</div>
            </Link>
          ))}
        </div>
      </section>
      {(data?.playlists.length || 0) > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Your playlists</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data?.playlists.map((playlist) => (
              <Link key={playlist.id} to={`/playlist/${playlist.id}`} className="rounded-3xl bg-card p-4">
                <div className="font-semibold">{playlist.name}</div>
                <div className="text-sm text-mist">{playlist.count} songs</div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
