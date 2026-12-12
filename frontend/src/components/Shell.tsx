import { ProfileMenu } from './Premium'
import {
  Compass,
  Download,
  Heart,
  Home,
  Library,
  ListMusic,
  Plus,
  Radio,
  Search,
  X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, type Location } from 'react-router-dom'
import { api } from '../api'
import { invalidate, prefetch, query as revalidate } from '../cache'
import { isKeptPath, keyboardOpen, pageQueries, searchHref } from '../nav'
import { useJam } from '../jam'
import { usePlayer } from '../player'
import { Home as HomePage } from '../pages/Home'
import { useSession } from '../session'
import type { HistoryEvent, Playlist } from '../types'
import { useCachedQuery } from '../useCachedQuery'
import { Mark } from './music'
import { MiniPlayer, PlayerBar } from './PlayerBar'

const LibraryPage = lazy(() => import('../pages/Library').then((module) => ({ default: module.LibraryPage })))
const DownloadsPage = lazy(() => import('../pages/Downloads').then((module) => ({ default: module.DownloadsPage })))
const ExplorePage = lazy(() => import('../pages/Search').then((module) => ({ default: module.Explore })))
const SearchPage = lazy(() => import('../pages/Search').then((module) => ({ default: module.SearchPage })))

const links = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/explore', label: 'Explore', icon: Compass, end: false },
  { to: '/library', label: 'Library', icon: Library, end: false },
  { to: '/downloads', label: 'Downloads', icon: Download, end: false },
]

export function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const user = useSession((state) => state.user)
  const jamRoom = useJam((state) => state.room)
  const playlistQuery = useCachedQuery<{ playlists: Playlist[] }>(user ? '/api/playlists' : null)
  const policyQuery = useCachedQuery<{ announcement: string }>(user ? '/api/playback-settings' : null)
  const historyQuery = useCachedQuery<{ history: HistoryEvent[] }>(user ? '/api/history' : null)
  const playlists = playlistQuery.data?.playlists || []
  const recent = (historyQuery.data?.history || []).slice(0, 6)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [activeDownloads, setActiveDownloads] = useState(0)
  const background = (location.state as { background?: Location } | null)?.background
  const fullPlayer = location.pathname === '/now' && background == null
  const searching = location.pathname === '/search'
  const kept = isKeptPath(location.pathname)
  const visited = useRef(new Set<string>())
  const searchSeen = useRef(false)
  const outletScroll = useRef<HTMLDivElement>(null)
  const scrollMemory = useRef(new Map<string, number>())
  const returnTo = useRef<Location | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const restHeight = useRef(0)
  const [keyboard, setKeyboard] = useState(false)
  if (kept) visited.current.add(location.pathname)
  if (searching) searchSeen.current = true
  const outletKey = `${location.pathname}${location.search}`
  const hideNav = searching && keyboard

  function openSearch(value = '') {
    if (searching) return
    returnTo.current = location
    navigate(searchHref(value), { state: { background: location } })
  }

  function closeSearch() {
    const back = returnTo.current || background || null
    returnTo.current = null
    if (back && back.pathname !== '/search') navigate(back, { replace: true })
    else navigate('/', { replace: true })
  }

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      if (event.code === 'Space') {
        event.preventDefault()
        usePlayer.getState().toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    let cancel = false
    const refresh = () => {
      void api<{ summary: { active: number; queued: number } }>('/api/downloads')
        .then((data) => {
          if (!cancel) setActiveDownloads(data.summary.active + data.summary.queued)
        })
        .catch(() => undefined)
    }
    refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, 8000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [])

  useLayoutEffect(() => {
    const node = frame.current
    const viewport = window.visualViewport
    const sync = () => {
      const height = viewport?.height ?? window.innerHeight
      const width = viewport?.width ?? window.innerWidth
      const top = viewport?.offsetTop ?? 0
      const left = viewport?.offsetLeft ?? 0
      if (node) {
        node.style.top = `${top}px`
        node.style.left = `${left}px`
        node.style.height = `${height}px`
        node.style.width = `${width}px`
      }
      const target = document.activeElement
      const focused = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      if (!focused && (restHeight.current === 0 || height >= restHeight.current - 40)) restHeight.current = height
      else if (!restHeight.current) restHeight.current = Math.max(height, window.innerHeight)
      setKeyboard(keyboardOpen(height, restHeight.current, focused))
    }
    sync()
    viewport?.addEventListener('resize', sync)
    viewport?.addEventListener('scroll', sync)
    window.addEventListener('resize', sync)
    window.addEventListener('focusin', sync)
    window.addEventListener('focusout', sync)
    const onTurn = () => {
      restHeight.current = 0
      sync()
    }
    window.addEventListener('orientationchange', onTurn)
    return () => {
      viewport?.removeEventListener('resize', sync)
      viewport?.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('focusin', sync)
      window.removeEventListener('focusout', sync)
      window.removeEventListener('orientationchange', onTurn)
    }
  }, [])

  useLayoutEffect(() => {
    if (kept || searching) return
    const node = outletScroll.current
    if (!node) return
    const key = outletKey
    node.scrollTop = scrollMemory.current.get(key) || 0
    const onScroll = () => scrollMemory.current.set(key, node.scrollTop)
    node.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scrollMemory.current.set(key, node.scrollTop)
      node.removeEventListener('scroll', onScroll)
    }
  }, [outletKey, kept, searching])

  useEffect(() => {
    if (!user?.id || !kept) return
    for (const path of pageQueries(location.pathname)) revalidate(user.id, path)
  }, [user?.id, kept, location.pathname])

  useEffect(() => {
    if (!user?.id) return
    const warm = () => {
      prefetch(user.id, ['/api/home', '/api/tracks', '/api/playlists', '/api/explore', '/api/favourites', '/api/history', '/api/settings'])
      void import('../pages/Library')
      void import('../pages/Search')
      void import('../pages/Downloads')
      void import('../pages/More')
    }
    const idle = window.requestIdleCallback?.(warm, { timeout: 1200 })
    if (idle == null) {
      const timer = window.setTimeout(warm, 400)
      return () => window.clearTimeout(timer)
    }
    return () => window.cancelIdleCallback(idle)
  }, [user?.id])

  return (
    <div ref={frame} className="flex min-h-0 w-full max-w-full flex-col overflow-hidden" style={{ position: 'fixed', inset: 0 }}>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 flex-col bg-side lg:flex">
          <Link to="/" className="flex items-center gap-2 px-5 pb-2 pt-5 text-xl font-semibold tracking-tight">
            <Mark />
            Muify
          </Link>
          <nav className="mt-4 space-y-1 px-3">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${isActive ? 'bg-accent font-semibold text-[#2A1208]' : 'text-mist hover:bg-white/5 hover:text-paper'}`}
              >
                <link.icon size={18} />
                {link.label}
                {link.to === '/downloads' && activeDownloads > 0 && (
                  <span className="ml-auto rounded-full bg-black/20 px-2 text-xs">{activeDownloads}</span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="mt-6 px-5 text-xs uppercase tracking-[0.16em] text-lavender">My playlist</div>
          <div className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-3 scroll-thin">
            <NavLink to="/favourites" className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${isActive ? 'text-gold' : 'text-mist hover:text-paper'}`}>
              <Heart size={16} /> Favourites
            </NavLink>
            <NavLink to={jamRoom ? `/jam/${jamRoom.code}` : '/jam'} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${isActive || jamRoom ? 'text-gold' : 'text-mist hover:text-paper'}`}>
              <Radio size={16} className={jamRoom ? 'text-accent' : ''} />
              <span>{jamRoom ? `Jam · ${jamRoom.code}` : 'Start a Jam'}</span>
              {jamRoom && <span className="ml-auto rounded-full bg-accent/20 px-2 text-xs text-gold">{jamRoom.participantCount}</span>}
            </NavLink>
            {playlists.map((playlist) => (
              <NavLink key={playlist.id} to={`/playlist/${playlist.id}`} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${isActive ? 'text-gold' : 'text-mist hover:text-paper'}`}>
                <ListMusic size={16} />
                <span className="truncate">{playlist.name}</span>
              </NavLink>
            ))}
            <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-mist hover:text-paper" onClick={() => setCreating(true)}>
              <Plus size={16} /> Create playlist
            </button>
            {recent.length > 0 && <div className="px-3 pt-4 text-xs uppercase tracking-[0.16em] text-lavender">Recent plays</div>}
            {recent.map((event) => (
              <button
                key={event.id}
                type="button"
                className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm text-mist hover:bg-white/5 hover:text-paper"
                onClick={() => void usePlayer.getState().playTracks([event.track], 0)}
              >
                <span className="truncate">{event.track.title}</span>
              </button>
            ))}
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {!searching && (
            <>
              <header className="app-header flex min-w-0 items-center gap-2">
                <Link to="/" className="flex min-w-0 items-center gap-2 font-semibold lg:hidden">
                  <Mark className="h-8 w-8 shrink-0" /> <span className="truncate">Muify</span>
                </Link>
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <Link to={jamRoom ? `/jam/${jamRoom.code}` : '/jam'} className={`inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${jamRoom ? 'bg-accent/20 text-gold' : 'bg-white/5 text-mist hover:text-paper'}`} aria-label="Jam session">
                    <Radio size={16} className={jamRoom ? 'text-accent' : ''} />
                    <span className="hidden sm:inline">{jamRoom ? `Jam (${jamRoom.participantCount})` : 'Jam'}</span>
                  </Link>
                  <button type="button" className="grid h-11 w-11 place-items-center rounded-full bg-white/5 text-mist hover:text-paper" aria-label="Search" onClick={() => openSearch()}>
                    <Search size={18} />
                  </button>
                  <ProfileMenu />
                </div>
              </header>
              {(user?.role === 'admin' || user?.role === 'superadmin') && <Link to="/admin" className="mx-4 mb-2 rounded-xl border border-accent/20 px-4 py-2 text-xs text-gold lg:mx-8">Open administration →</Link>}
              {policyQuery.data?.announcement && <div role="status" className="mx-4 mb-2 rounded-xl border border-accent/20 px-4 py-3 text-sm text-gold lg:mx-8">{policyQuery.data.announcement}</div>}
              {!online && (
                <div className="mx-4 mb-2 rounded-2xl bg-card px-4 py-3 text-sm text-gold lg:mx-8">
                  You are offline. Saved songs on this device can still play. New search and downloads need a connection.
                </div>
              )}
            </>
          )}
          <div className="relative min-h-0 flex-1">
            {visited.current.has('/') && (
              <div className={location.pathname === '/' && !searching ? 'page-scroll scroll-thin absolute inset-0 overflow-x-hidden overflow-y-auto' : 'hidden'}>
                <HomePage />
              </div>
            )}
            {visited.current.has('/explore') && (
              <div className={location.pathname === '/explore' && !searching ? 'page-scroll scroll-thin absolute inset-0 overflow-x-hidden overflow-y-auto' : 'hidden'}>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-card/70" />}><ExplorePage /></Suspense>
              </div>
            )}
            {visited.current.has('/library') && (
              <div className={location.pathname === '/library' && !searching ? 'page-scroll scroll-thin absolute inset-0 overflow-x-hidden overflow-y-auto' : 'hidden'}>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-card/70" />}><LibraryPage /></Suspense>
              </div>
            )}
            {visited.current.has('/downloads') && (
              <div className={location.pathname === '/downloads' && !searching ? 'page-scroll scroll-thin absolute inset-0 overflow-x-hidden overflow-y-auto' : 'hidden'}>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-card/70" />}><DownloadsPage /></Suspense>
              </div>
            )}
            {!kept && !searching && (
              <div ref={outletScroll} className="page-scroll scroll-thin absolute inset-0 overflow-x-hidden overflow-y-auto">
                <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-card/70" />}>
                  <Outlet />
                </Suspense>
              </div>
            )}
            {searchSeen.current && (
              <div className={searching ? 'absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden bg-[#170d19]' : 'hidden'}>
                <Suspense fallback={<div className="h-64 animate-pulse rounded-3xl bg-card/70" />}>
                  <SearchPage active={searching} onClose={closeSearch} />
                </Suspense>
              </div>
            )}
          </div>
        </div>
      </div>
      <PlayerBar />
      {!fullPlayer && (
        <div className={`shrink-0 lg:hidden ${hideNav ? 'pb-1' : ''}`}>
          <MiniPlayer count={activeDownloads} docked />
          {!hideNav && <BottomNav count={activeDownloads} />}
        </div>
      )}
      {creating && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <form
            className="w-full max-w-md rounded-3xl bg-side p-5 shadow-lift"
            onSubmit={(event) => {
              event.preventDefault()
              void api<Playlist>('/api/playlists', { method: 'POST', body: JSON.stringify({ name }) })
                .then((playlist) => {
                  invalidate(['/api/playlists', '/api/home', '/api/explore'])
                  setCreating(false)
                  setName('')
                  navigate(`/playlist/${playlist.id}`)
                })
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">New playlist</h2>
              <button type="button" className="grid h-11 w-11 place-items-center" aria-label="Close" onClick={() => setCreating(false)}><X /></button>
            </div>
            <label className="mt-4 block text-sm text-mist">
              Name
              <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} className="mt-2 h-12 w-full rounded-2xl border border-white/10 bg-black/20 px-4 outline-none focus:border-accent" />
            </label>
            <button type="submit" className="mt-4 h-12 w-full rounded-full bg-accent font-semibold text-[#2A1208]">Create</button>
          </form>
        </div>
      )}
    </div>
  )
}

function BottomNav({ count }: { count: number }) {
  const mobile = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/search', label: 'Search', icon: Search, end: false },
    { to: '/library', label: 'Library', icon: Library, end: false },
    { to: '/downloads', label: 'Downloads', icon: Download, end: false },
  ]
  return (
    <nav className="safe-bottom relative z-10 grid shrink-0 grid-cols-4 border-t border-white/10 bg-side lg:hidden">
      {mobile.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          className={({ isActive }) => `relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] ${isActive ? 'text-accent' : 'text-mist'}`}
        >
          <link.icon size={20} />
          {link.label}
          {link.to === '/downloads' && count > 0 && (
            <span className="absolute right-[22%] top-2 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-[#2A1208]">{count}</span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
