import { Album, ArrowLeft, ArrowRight, ChevronRight, ListMusic, Music2, Play, Search, UserRound } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Artwork, TrackFavourite, TrackRow } from '../components/music'
import { usePlayer } from '../player'
import type { HomePayload } from '../types'
import { useCachedQuery } from '../useCachedQuery'

const categories = [
  { label: 'Songs', icon: Music2 },
  { label: 'Albums', icon: Album },
  { label: 'Artists', icon: UserRound },
  { label: 'Playlists', icon: ListMusic },
]

export function Home() {
  const { data, error } = useCachedQuery<HomePayload>('/api/home')
  const carousel = useRef<HTMLDivElement>(null)
  const [slide, setSlide] = useState(0)
  const recommendations = data?.dailyMix.length ? data.dailyMix : data?.hero?.tracks || []
  const heroes = recommendations.slice(0, 8)
  const activeSlide = Math.min(slide, Math.max(0, heroes.length - 1))
  const albums = data?.weekly.filter((card) => card.kind === 'album') || []
  const shelf = albums.length ? albums : data?.weekly || []
  const recent = data?.recent || []

  function showSlide(index: number) {
    const node = carousel.current
    if (!node) return
    node.scrollTo({
      left: node.clientWidth * index,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }

  return (
    <main className="home-page">
      <h1 className="home-title">Listening room</h1>
      {error && <p role={data ? 'status' : 'alert'} className="text-sm text-gold">{error}</p>}
      {!data && !error && <div role="status" className="home-loading animate-pulse"><span className="sr-only">Loading music…</span></div>}
      {heroes.length > 0 && (
        <section className="home-feature" aria-label="Picked for you">
          <div
            ref={carousel}
            className="hero-carousel"
            onScroll={(event) => {
              const node = event.currentTarget
              if (node.clientWidth) setSlide(Math.round(node.scrollLeft / node.clientWidth))
            }}
          >
            {heroes.map((track, index) => (
              <article key={track.id || track.videoId} className="hero-slide" inert={activeSlide !== index}>
                <div className="hero-copy">
                  <p className="hero-label">Picked for you</p>
                  <h2 className="hero-title line-clamp-2">{track.title}</h2>
                  <p className="hero-artist truncate">{track.artist}</p>
                  <div className="hero-actions">
                    <button
                      type="button"
                      className="hero-play"
                      onClick={() => void usePlayer.getState().playTracks(recommendations, index)}
                    >
                      <Play size={16} fill="currentColor" />
                      Play song
                    </button>
                    <TrackFavourite track={track} />
                  </div>
                </div>
                <div className="hero-artwork" aria-hidden="true">
                  <span className="record-grooves" />
                  <Artwork src={track.artworkUrl} title={track.title} className="hero-cover" />
                </div>
              </article>
            ))}
          </div>
          {heroes.length > 1 && (
            <div className="feature-navigation">
              <span aria-live="polite">{activeSlide + 1} / {heroes.length}</span>
              <button type="button" aria-label="Previous recommendation" disabled={activeSlide === 0} onClick={() => showSlide(activeSlide - 1)}><ArrowLeft size={18} /></button>
              <button type="button" aria-label="Next recommendation" disabled={activeSlide === heroes.length - 1} onClick={() => showSlide(activeSlide + 1)}><ArrowRight size={18} /></button>
            </div>
          )}
        </section>
      )}
      {data && !heroes.length && !shelf.length && !recent.length && (
        <section className="home-feature">
          <div className="hero-slide home-empty">
            <div className="hero-copy">
              <h2 className="hero-title">Your music starts here</h2>
              <p className="hero-artist">Find a song to play and start building your library.</p>
              <div className="hero-actions">
                <Link to="/search" className="hero-play"><Search size={17} /> Search songs</Link>
              </div>
            </div>
            <div className="hero-artwork" aria-hidden="true"><span className="record-grooves" /></div>
          </div>
        </section>
      )}
      <nav className="category-scroll" aria-label="Browse your library">
        {categories.map(({ label, icon: Icon }) => (
          <Link key={label} to={`/library?filter=${label}`} className="category-chip">
            <Icon size={18} />
            {label}
          </Link>
        ))}
      </nav>
      {(shelf.length > 0 || recent.length > 0) && (
        <div className={shelf.length && recent.length ? 'home-shelves home-shelves-split' : 'home-shelves'}>
          {shelf.length > 0 && (
            <section>
              <SectionTitle title={albums.length ? 'Albums' : 'From your library'} to={albums.length ? '/library?filter=Albums' : '/library'} />
              <div className="album-carousel" tabIndex={0} role="group" aria-label={albums.length ? 'Albums' : 'Library collections'}>
                {shelf.slice(0, 12).map((card) => (
                  <Link key={card.href} to={card.href} className="album-card">
                    <Artwork src={card.artworkUrl} title={card.title} className="album-art" />
                    <h3 className="mt-2 truncate text-sm font-semibold">{card.title}</h3>
                    <p className="truncate text-xs text-mist">{card.artist}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {recent.length > 0 && (
            <section>
              <SectionTitle title="Recently played" to="/stats" />
              <div className="recent-grid">
                {recent.slice(0, 24).map((track, index) => (
                  <button
                    key={track.id || track.videoId}
                    type="button"
                    className="recent-track"
                    onClick={() => void usePlayer.getState().playTracks(recent, index)}
                  >
                    <Artwork src={track.artworkUrl} title={track.title} className="h-9 w-9" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{track.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-mist">{track.artist}</span>
                    </span>
                    <Play size={15} className="shrink-0 text-mist" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {recommendations.length > 0 && (
        <section>
          <SectionTitle title="Recommended" to="/explore" />
          {recommendations.slice(0, 20).map((track, index) => (
            <TrackRow
              key={track.id || track.videoId}
              track={track}
              tracks={recommendations}
              index={index}
            />
          ))}
        </section>
      )}
    </main>
  )
}

function SectionTitle({ title, to }: { title: string; to: string }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      <Link to={to} aria-label={`View all ${title.toLowerCase()}`}>View all <ChevronRight size={16} /></Link>
    </div>
  )
}
