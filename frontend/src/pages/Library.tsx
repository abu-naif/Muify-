import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty, Pill, TrackRow } from '../components/music'
import type { Playlist, Track } from '../types'
import { useCachedQuery } from '../useCachedQuery'

export function LibraryPage() {
  const library = useCachedQuery<{ tracks: Track[]; stored: number; limit: number }>('/api/tracks')
  const playlistQuery = useCachedQuery<{ playlists: Playlist[] }>('/api/playlists')
  const [tab, setTab] = useState('Songs')
  const tracks = library.data?.tracks
  const playlists = playlistQuery.data?.playlists || []
  const stored = library.data?.stored || 0
  const limit = library.data?.limit || 1000
  if (!tracks && library.error) return <p className="text-gold">{library.error}</p>
  if (!tracks) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  const artists = group(tracks, (track) => track.artist || 'Unknown artist')
  const albums = group(tracks.filter((track) => track.album), (track) => track.album)
  return (
    <div className="min-w-0 max-w-full space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Library</h1>
          <p className="text-sm text-mist">{tracks.length} on your shelf · {stored} / {limit} stored on the server</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {['Songs', 'Playlists', 'Artists', 'Albums'].map((item) => (
          <Pill key={item} className="w-full px-1" active={tab === item} onClick={() => setTab(item)}>{item}</Pill>
        ))}
      </div>
      {tab === 'Songs' && (
        tracks.length ? tracks.map((track, index) => <TrackRow key={track.id} track={track} tracks={tracks} index={index} showAlbum />) : (
          <Empty title="No songs yet" body="Search for something and it will be kept here." action={<Link to="/search" className="inline-flex h-12 items-center rounded-full bg-accent px-5 font-semibold text-[#2A1208]">Search</Link>} />
        )
      )}
      {tab === 'Playlists' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Link to="/favourites" className="rounded-3xl bg-card p-4">
            <div className="font-semibold">Favourites</div>
            <div className="text-sm text-mist">Songs you hearted</div>
          </Link>
          {playlists.map((playlist) => (
            <Link key={playlist.id} to={`/playlist/${playlist.id}`} className="rounded-3xl bg-card p-4">
              <div className="font-semibold">{playlist.name}</div>
              <div className="text-sm text-mist">{playlist.count} songs</div>
            </Link>
          ))}
        </div>
      )}
      {tab === 'Artists' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {artists.map(([name, items]) => (
            <Link key={name} to={`/artist/${encodeURIComponent(name)}`} className="rounded-3xl bg-card p-4">
              <div className="font-semibold">{name}</div>
              <div className="text-sm text-mist">{items.length} songs</div>
            </Link>
          ))}
        </div>
      )}
      {tab === 'Albums' && (
        albums.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {albums.map(([name, items]) => (
              <Link key={name} to={`/album/${encodeURIComponent(name)}`} className="rounded-3xl bg-card p-4">
                <div className="font-semibold">{name}</div>
                <div className="text-sm text-mist">{items[0]?.artist}</div>
              </Link>
            ))}
          </div>
        ) : <p className="text-sm text-mist">Album names appear when a download includes them.</p>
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
      <h1 className="mb-4 text-3xl font-semibold">Favourites</h1>
      {tracks.length ? tracks.map((track, index) => <TrackRow key={track.id} track={{ ...track, favourite: true }} tracks={tracks} index={index} />) : (
        <Empty title="Nothing hearted yet" body="Tap the heart on a song to keep it here." />
      )}
    </div>
  )
}
