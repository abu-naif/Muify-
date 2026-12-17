import { Download, Heart, History, ListMusic, Music2, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { invalidate } from '../cache'
import { Artwork, Empty, Pill, TrackRow } from '../components/music'
import type { Playlist, Track } from '../types'
import { useCachedQuery } from '../useCachedQuery'

export function LibraryPage() {
  const library = useCachedQuery<{ tracks: Track[]; stored: number; limit: number }>('/api/tracks')
  const playlistQuery = useCachedQuery<{ playlists: Playlist[] }>('/api/playlists')
  const favourites = useCachedQuery<{ tracks: Track[] }>('/api/favourites')
  const [params, setParams] = useSearchParams()
  const filter = params.get('filter') || ''
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const playlistDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (creating) playlistDialog.current?.showModal()
  }, [creating])
  const tracks = library.data?.tracks
  const playlists = playlistQuery.data?.playlists || []
  if (!tracks && library.error) return <p className="text-gold">{library.error}</p>
  if (!tracks) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  const artists = group(tracks, (track) => track.artist || 'Unknown artist')
  const albums = group(
    tracks.filter((track) => track.album),
    (track) => track.album,
  )
  return (
    <div className="library-page">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Your Library</h1>
        <button
          type="button"
          className="icon-button"
          aria-label="Create playlist"
          onClick={() => setCreating(true)}
        >
          <Plus size={20} />
        </button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {filter && (
          <button
            type="button"
            className="icon-button bg-white/10"
            aria-label="Clear library filter"
            onClick={() => setParams({})}
          >
            <X size={18} />
          </button>
        )}
        {['Songs', 'Playlists', 'Albums', 'Artists']
          .filter((item) => !filter || filter === item)
          .map((item) => (
            <Pill key={item} active={filter === item} onClick={() => setParams({ filter: item })}>
              {item}
            </Pill>
          ))}
      </div>
      {!filter && (
        <div className="mb-4 flex gap-2">
          <Link to="/downloads" className="category-chip">
            <Download size={16} />
            Downloads
          </Link>
          <Link to="/stats" className="category-chip">
            <History size={16} />
            Recents
          </Link>
        </div>
      )}
      {(!filter || filter === 'Playlists') && (
        <>
          <Link to="/favourites" className="collection-row">
            <span className="liked-tile">
              <Heart size={26} fill="currentColor" />
            </span>
            <span>
              <span className="block font-semibold">Liked Songs</span>
              <span className="mt-1 block text-xs text-mist">
                {favourites.data?.tracks.length ?? '…'} songs
              </span>
            </span>
          </Link>
          {playlists.map((playlist) => (
            <Link key={playlist.id} to={`/playlist/${playlist.id}`} className="collection-row">
              <Artwork src={playlist.artworkUrl} title={playlist.name} className="h-10 w-10" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{playlist.name}</span>
                <span className="mt-1 block text-xs text-mist">
                  Playlist · {playlist.count} songs
                </span>
              </span>
            </Link>
          ))}
          {filter === 'Playlists' && !playlists.length && (
            <button
              type="button"
              className="collection-row w-full text-left"
              onClick={() => setCreating(true)}
            >
              <span className="collection-placeholder">
                <ListMusic />
              </span>
              Create playlist
            </button>
          )}
        </>
      )}
      {(!filter || filter === 'Albums') &&
        albums.map(([name, items]) => (
          <Link key={name} to={`/album/${encodeURIComponent(name)}`} className="collection-row">
            <Artwork src={items[0]?.artworkUrl} title={name} className="h-10 w-10" />
            <span className="min-w-0">
              <span className="block truncate font-medium">{name}</span>
              <span className="mt-1 block truncate text-xs text-mist">
                Album · {items[0]?.artist}
              </span>
            </span>
          </Link>
        ))}
      {(!filter || filter === 'Artists') &&
        artists.map(([name, items]) => (
          <Link
            key={name}
            to={`/artist/${encodeURIComponent(name)}`}
            className="collection-row artist-row"
          >
            <Artwork src={items[0]?.artworkUrl} title={name} className="h-10 w-10" />
            <span className="min-w-0">
              <span className="block truncate font-medium">{name}</span>
              <span className="mt-1 block text-xs text-mist">Artist · {items.length} songs</span>
            </span>
          </Link>
        ))}
      {filter === 'Songs' &&
        (tracks.length ? (
          tracks.map((track, index) => (
            <TrackRow key={track.id} track={track} tracks={tracks} index={index} showAlbum />
          ))
        ) : (
          <Empty
            title="No songs yet"
            body="Search for your favorite songs to start your library."
            action={
              <Link to="/search" className="primary-button">
                Search songs
              </Link>
            }
          />
        ))}
      {filter === 'Albums' && !albums.length && (
        <p className="text-sm text-mist">Your saved albums will appear here.</p>
      )}
      {filter === 'Artists' && !artists.length && (
        <p className="text-sm text-mist">Your saved artists will appear here.</p>
      )}
      {creating && (
        <dialog
          ref={playlistDialog}
          className="playlist-dialog"
          aria-labelledby="playlist-title"
          onCancel={() => setCreating(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) setCreating(false)
          }}
        >
          <form
            className="native-modal"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              setBusy(true)
              setError('')
              void api<Playlist>('/api/playlists', {
                method: 'POST',
                body: JSON.stringify({ name }),
              })
                .then((playlist) => {
                  invalidate(['/api/playlists', '/api/home', '/api/explore'])
                  setCreating(false)
                  setName('')
                  navigate(`/playlist/${playlist.id}`)
                })
                .catch((reason) =>
                  setError(reason instanceof Error ? reason.message : 'Could not create playlist.'),
                )
                .finally(() => setBusy(false))
            }}
          >
            <div className="flex items-center justify-between">
              <h2 id="playlist-title" className="text-xl font-bold">
                New playlist
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setCreating(false)}
              >
                <X />
              </button>
            </div>
            <label className="mt-4 block text-sm text-mist">
              Name
              <input
                autoFocus
                required
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="native-input mt-2"
              />
            </label>
            {error && (
              <p role="alert" className="mt-3 text-sm text-gold">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary-button mt-5 w-full">
              <Music2 size={18} />
              {busy ? 'Creating…' : 'Create playlist'}
            </button>
          </form>
        </dialog>
      )}
    </div>
  )
}

function group(tracks: Track[], key: (track: Track) => string) {
  const map = new Map<string, Track[]>()
  for (const track of tracks) {
    const name = key(track)
    map.set(name, [...(map.get(name) || []), track])
  }
  return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
}

export function FavouritesPage() {
  const { data, error } = useCachedQuery<{ tracks: Track[] }>('/api/favourites')
  const tracks = data?.tracks
  if (!tracks && error) return <p className="text-gold">{error}</p>
  if (!tracks) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  return (
    <div>
      <div className="collection-banner">
        <span className="liked-tile h-28 w-28">
          <Heart size={46} fill="currentColor" />
        </span>
        <h1 className="mt-4 text-xl font-bold">Liked Songs</h1>
        <p className="mt-2 text-sm text-mist">{tracks.length} songs</p>
      </div>
      {tracks.length ? (
        tracks.map((track, index) => (
          <TrackRow
            key={track.id}
            track={{ ...track, favourite: true }}
            tracks={tracks}
            index={index}
          />
        ))
      ) : (
        <Empty title="Your favorites, together" body="Tap the heart on a song to save it here." />
      )}
    </div>
  )
}
