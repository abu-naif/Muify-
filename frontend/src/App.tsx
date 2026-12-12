import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { Shell } from './components/Shell'
import { UpdateBar } from './components/UpdateBar'
import { Mark } from './components/music'
import { Auth, Welcome } from './pages/Auth'
import { Home } from './pages/Home'
import { AccountPage, SubscriptionPage, SubscriptionMonitor } from './components/Premium'
import { musicAccess } from './premium'

// AdminPage: frontend state, API, or UI behavior for this part of Muify.
const AdminPage = lazy(() => import('./pages/Admin').then(module => ({ default: module.AdminPage })))
// DownloadsPage: frontend state, API, or UI behavior for this part of Muify.
const DownloadsPage = lazy(() => import('./pages/Downloads').then((module) => ({ default: module.DownloadsPage })))
// JamPage: live collaborative listening session page.
const JamPage = lazy(() => import('./pages/Jam').then((module) => ({ default: module.JamPage })))
// LibraryPage: frontend state, API, or UI behavior for this part of Muify.
const LibraryPage = lazy(() => import('./pages/Library').then((module) => ({ default: module.LibraryPage })))
// FavouritesPage: frontend state, API, or UI behavior for this part of Muify.
const FavouritesPage = lazy(() => import('./pages/Library').then((module) => ({ default: module.FavouritesPage })))
// AlbumPage: frontend state, API, or UI behavior for this part of Muify.
const AlbumPage = lazy(() => import('./pages/More').then((module) => ({ default: module.AlbumPage })))
// ArtistPage: frontend state, API, or UI behavior for this part of Muify.
const ArtistPage = lazy(() => import('./pages/More').then((module) => ({ default: module.ArtistPage })))
// NowPlaying: frontend state, API, or UI behavior for this part of Muify.
const NowPlaying = lazy(() => import('./pages/More').then((module) => ({ default: module.NowPlaying })))
// PlaylistPage: frontend state, API, or UI behavior for this part of Muify.
const PlaylistPage = lazy(() => import('./pages/More').then((module) => ({ default: module.PlaylistPage })))
// ProfilePage: frontend state, API, or UI behavior for this part of Muify.
const ProfilePage = lazy(() => import('./pages/More').then((module) => ({ default: module.ProfilePage })))
// QueuePage: frontend state, API, or UI behavior for this part of Muify.
const QueuePage = lazy(() => import('./pages/More').then((module) => ({ default: module.QueuePage })))
// SettingsPage: frontend state, API, or UI behavior for this part of Muify.
const SettingsPage = lazy(() => import('./pages/More').then((module) => ({ default: module.SettingsPage })))
// StatsPage: frontend state, API, or UI behavior for this part of Muify.
const StatsPage = lazy(() => import('./pages/More').then((module) => ({ default: module.StatsPage })))
// Explore: frontend state, API, or UI behavior for this part of Muify.
const Explore = lazy(() => import('./pages/Search').then((module) => ({ default: module.Explore })))
// SearchPage: frontend state, API, or UI behavior for this part of Muify.
const SearchPage = lazy(() => import('./pages/Search').then((module) => ({ default: module.SearchPage })))
import { restorePlaybackPosition, setPlaybackAccount, usePlayer } from './player'
import { useSession } from './session'

// App: frontend state, API, or UI behavior for this part of Muify.
export function App() {
  // booted: frontend state, API, or UI behavior for this part of Muify.
  const booted = useSession((state) => state.booted)
  // boot: frontend state, API, or UI behavior for this part of Muify.
  const boot = useSession((state) => state.boot)
  useEffect(() => {
    void boot()
  }, [boot])
  if (!booted) {
    return (
      <div className="grid h-full place-items-center">
        <div className="text-center">
          <Mark className="mx-auto h-14 w-14" />
          <p className="mt-3 text-mist">Opening Muify…</p>
        </div>
      </div>
    )
  }
  return <Routed />
}

// Routed: frontend state, API, or UI behavior for this part of Muify.
function Routed() {
  const location = useLocation()
  // user: frontend state, API, or UI behavior for this part of Muify.
  const user = useSession((state) => state.user)
  // background: frontend state, API, or UI behavior for this part of Muify.
  const background = (location.state as { background?: Location } | null)?.background
  const playerOverPage = location.pathname === '/now' && background != null && musicAccess(user)
  return (
    <>
      <AudioEngine />
      <SubscriptionMonitor />
      <UpdateBar />
      <Routes location={playerOverPage ? background : location}>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/login" element={<Auth mode="login" />} />
        <Route path="/signup" element={<Auth mode="signup" />} />
        <Route element={<RequireAuth />}>
          <Route path="admin/:section?" element={<Suspense fallback={<div className="p-8 text-mist">Opening administration…</div>}><AdminPage /></Suspense>} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route element={<RequirePremium />}>
          <Route element={<Shell />}>
            <Route index element={<Home />} />
            <Route path="explore" element={<Explore />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="downloads" element={<DownloadsPage />} />
            <Route path="jam" element={<JamPage />} />
            <Route path="jam/:code" element={<JamPage />} />
            <Route path="favourites" element={<FavouritesPage />} />
            <Route path="queue" element={<QueuePage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="playlist/:id" element={<PlaylistPage />} />
            <Route path="album/:name" element={<AlbumPage />} />
            <Route path="artist/:name" element={<ArtistPage />} />
            <Route path="now" element={<NowPlaying />} />
          </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {playerOverPage && (
        <Suspense fallback={null}>
          <NowPlaying />
        </Suspense>
      )}
    </>
  )
}

// RequireAuth: frontend state, API, or UI behavior for this part of Muify.
function RequireAuth() {
  // user: frontend state, API, or UI behavior for this part of Muify.
  const user = useSession((state) => state.user)
  if (!user) return <Navigate to="/welcome" replace />
  return <Outlet />
}

// RequirePremium: frontend state, API, or UI behavior for this part of Muify.
function RequirePremium() {
  // user: frontend state, API, or UI behavior for this part of Muify.
  const user = useSession(s => s.user)
  if (!musicAccess(user)) return <Navigate to="/subscription" replace />
  return <Outlet />
}

// persistentAudio: frontend state, API, or UI behavior for this part of Muify.
function persistentAudio() {
  const existing = document.getElementById('muify-audio')
  if (existing instanceof HTMLAudioElement) return existing
  const element = document.createElement('audio')
  element.id = 'muify-audio'
  element.preload = 'auto'
  element.setAttribute('playsinline', 'true')
  element.setAttribute('webkit-playsinline', 'true')
  element.setAttribute('aria-hidden', 'true')
  // Zero size, not display:none. iOS will not play a display:none element, and a
  // transformed wrapper blurs the rest of the standalone layout.
  element.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none'
  document.body.appendChild(element)
  return element
}

// AudioEngine: frontend state, API, or UI behavior for this part of Muify.
function AudioEngine() {
  // bind: frontend state, API, or UI behavior for this part of Muify.
  const bind = usePlayer((state) => state.bind)
  const user = useSession((state) => state.user)
  const accountId = user?.id || ''
  const access = musicAccess(user)
  useEffect(() => {
    bind(persistentAudio())
  }, [bind])
  useLayoutEffect(() => setPlaybackAccount(accountId), [accountId])
  useEffect(() => {
    if (!accountId || !access) return
    const restore = () => {
      if (!document.hidden) void restorePlaybackPosition(accountId)
    }
    restore()
    window.addEventListener('focus', restore)
    window.addEventListener('pageshow', restore)
    window.addEventListener('online', restore)
    window.addEventListener('muify-server-reconnected', restore)
    document.addEventListener('visibilitychange', restore)
    return () => {
      window.removeEventListener('focus', restore)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('online', restore)
      window.removeEventListener('muify-server-reconnected', restore)
      document.removeEventListener('visibilitychange', restore)
    }
  }, [accountId, access])
  return null
}
