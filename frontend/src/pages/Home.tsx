import { Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Artwork, Empty, TrackRow } from '../components/music'
import { formatBytes, formatHours } from '../format'
import { usePlayer } from '../player'
import type { HomePayload } from '../types'
import { useCachedQuery } from '../useCachedQuery'

export function Home() {
  const { data, error } = useCachedQuery<HomePayload>('/api/home')
  if (!data && error) return <p className="text-gold">{error}</p>
  if (!data) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />
  if (!data.hero) {
    return (
      <Empty
        title={`${data.greeting}.`}
        body="Search for a song and Muify will keep it on this server. The next play uses the stored copy."
        action={<Link to="/search" className="inline-flex h-12 items-center rounded-full bg-accent px-6 font-semibold text-black">Search songs</Link>}
      />
    )
  }
  return (
    <div className="min-w-0 max-w-full space-y-6">
      <div className="min-w-0">
        <p className="text-sm text-mist">{data.greeting}</p>
        <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-4xl">{data.name}</h1>
      </div>
      <section className="grid min-w-0 gap-4 xl:grid-cols-[1.3fr_1fr]">
        <article className="relative min-h-[220px] min-w-0 overflow-hidden rounded-[2rem] border border-white/5 bg-hero p-5 shadow-lift sm:min-h-[280px] sm:p-7">
          <p className="text-xs uppercase tracking-[0.18em] text-gold">{data.hero.kicker}</p>
          <h2 className="mt-3 max-w-full break-words text-3xl font-semibold leading-tight sm:max-w-lg sm:text-4xl">{data.hero.title}</h2>
          <p className="mt-2 text-mist">{data.hero.subtitle}</p>
          <button
            type="button"
            className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-black"
            onClick={() => void usePlayer.getState().playTracks(data.hero?.tracks || [], 0)}
          >
            <Play size={18} /> Play
          </button>
          {data.hero.artworkUrl && (
            <img src={data.hero.artworkUrl} alt="" className="pointer-events-none absolute -right-6 bottom-0 hidden h-56 w-56 rounded-3xl object-cover opacity-90 sm:block" />
          )}
        </article>
        <article className="min-w-0 rounded-[2rem] bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">On the shelf</h2>
            <Link to="/library" className="shrink-0 text-sm text-gold">See all</Link>
          </div>
          <div className="mt-3 grid min-w-0 grid-cols-2 gap-3">
            {data.weekly.slice(0, 4).map((card) => (
              <Link key={card.href} to={card.href} className="min-w-0 overflow-hidden rounded-2xl bg-raised">
                <Artwork src={card.artworkUrl} title={card.title} className="h-28 w-full rounded-none" />
                <span className="block px-3 py-2">
                  <span className="block truncate text-sm font-medium">{card.title}</span>
                  <span className="block truncate text-xs text-mist">{card.artist}</span>
                </span>
              </Link>
            ))}
            {data.weekly.length === 0 && <p className="col-span-2 text-sm text-mist">Albums and artists appear as songs get artwork and titles.</p>}
          </div>
        </article>
      </section>
      <section className="grid min-w-0 gap-4 xl:grid-cols-[1.4fr_0.8fr]">
        <div className="min-w-0 max-w-full overflow-x-hidden rounded-[2rem] bg-card/80 p-3 sm:p-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Daily mix</h2>
            <Link to="/library" className="shrink-0 text-sm text-gold">Library</Link>
          </div>
          {data.dailyMix.map((track, index) => (
            <TrackRow key={track.id} track={track} tracks={data.dailyMix} index={index} showAlbum />
          ))}
        </div>
        <div className="space-y-4">
          <article className="min-w-0 rounded-[2rem] bg-card p-5">
            <h2 className="text-lg font-semibold">Your listening</h2>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Stat label="Plays" value={String(data.stats.plays)} />
              <Stat label="Likes" value={String(data.stats.likes)} />
              <Stat label="Songs" value={String(data.stats.tracks)} />
            </div>
            <p className="mt-3 text-sm text-mist">{formatHours(data.stats.listenedSeconds)} heard in this version of Muify.</p>
            <Link to="/stats" className="mt-3 inline-flex text-sm text-gold">Statistics</Link>
          </article>
          <article className="min-w-0 rounded-[2rem] bg-raised p-5">
            <h2 className="text-lg font-semibold">Server queue</h2>
            <p className="mt-2 text-sm text-mist">
              {data.downloads.active} saving · {data.downloads.queued} waiting · {data.downloads.failed} failed
            </p>
            <p className="mt-2 text-sm text-mist">
              Songs already on the server stream when you press play. {formatBytes(data.storage.musicBytes)} stored · {formatBytes(data.storage.diskFree)} free
            </p>
            <Link to="/downloads" className="mt-4 inline-flex h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-black">Open queue</Link>
          </article>
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-raised px-2 py-3 text-center">
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs text-mist">{label}</div>
    </div>
  )
}
