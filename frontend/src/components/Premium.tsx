import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Crown, LogOut, RefreshCw, Check, Music2, Compass, ListMusic, Smartphone, ArrowLeft, History, UserRound, Settings, Palette, X, ChevronRight } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useSession } from '../session'
import { usePlayer } from '../player'
import { Mark } from './music'
import { membershipDate, membershipLabel, musicAccess } from '../premium'
import type { Subscription, User } from '../types'

export function PremiumBadge({ user: _user, className: _className = '' }: { user?: User | null; className?: string }) {
  return null
}

export function MembershipInfo() {
  const user = useSession(s => s.user)
  const sub = user?.subscription
  return <section className="rounded-2xl border border-gold/15 bg-card p-4"><div className="flex items-center justify-between"><h2 className="font-medium text-paper">Your membership</h2><PremiumBadge /></div><dl className="mt-3 space-y-2 text-sm text-mist"><div className="flex justify-between gap-4"><dt>Status</dt><dd>{membershipLabel(sub?.status)}</dd></div><div className="flex justify-between gap-4"><dt>Started</dt><dd>{membershipDate(sub?.starts_at)}</dd></div><div className="flex justify-between gap-4"><dt>Expires</dt><dd>{sub?.starts_at && sub.expires_at == null ? 'Lifetime membership' : membershipDate(sub?.expires_at)}</dd></div></dl>{user?.role !== 'user' && <p className="mt-3 text-xs text-mist">Your administrator access is independent of membership.</p>}</section>
}

type StatusReply = { subscription: Subscription; user: User; notifications: { id: string; message: string; created_at: number }[] }
export function SubscriptionMonitor() {
  const user = useSession(s => s.user)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!user?.id) { usePlayer.getState().stopForAccess(); return }
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let inFlight = false
    let previousAccess = musicAccess(useSession.getState().user)
    const refresh = async () => {
      clearTimeout(timer)
      if (stopped) return
      const latest = useSession.getState().user
      if (latest?.id !== user.id) return
      if (latest?.role === 'user' && latest.subscription?.status === 'active' && latest.subscription.expires_at != null && latest.subscription.expires_at <= Date.now() / 1000) {
        useSession.getState().setUser({ ...latest, subscription: { ...latest.subscription, status: 'expired', access: false, premium: false } })
      }
      if (!musicAccess(latest)) usePlayer.getState().stopForAccess()
      if (!navigator.onLine || document.hidden || inFlight) {
        timer = setTimeout(() => void refresh(), 15000)
        return
      }
      inFlight = true
      try {
        const reply = await api<StatusReply>('/api/subscription/status', { cache: 'no-store' })
        if (stopped || useSession.getState().user?.id !== user.id) return
        const access = musicAccess(reply.user)
        if (!access) usePlayer.getState().stopForAccess()
        useSession.getState().setUser(reply.user)
        if (access && !previousAccess) setMessage('Muify Premium is active. Welcome to your music.')
        previousAccess = access
        failures = 0
      } catch (error) {
        failures++
        if (error instanceof Error && 'status' in error && error.status === 401) void useSession.getState().boot()
      } finally {
        inFlight = false
        if (!stopped) timer = setTimeout(() => void refresh(), Math.min(120000, 15000 * 2 ** Math.min(failures, 3)))
      }
    }
    const denied = () => {
      usePlayer.getState().stopForAccess()
      const current = useSession.getState().user
      if (current?.role === 'user') useSession.getState().setUser({ ...current, subscription: { ...current.subscription!, status: 'revoked', access: false, premium: false } })
      void refresh()
    }
    const foreground = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('online', foreground)
    window.addEventListener('muify-server-reconnected', foreground)
    window.addEventListener('muify-subscription-required', denied)
    window.addEventListener('muify-refresh-subscription', foreground)
    void refresh()
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', foreground); window.removeEventListener('online', foreground); window.removeEventListener('muify-server-reconnected', foreground); window.removeEventListener('muify-subscription-required', denied); window.removeEventListener('muify-refresh-subscription', foreground) }
  }, [user?.id])
  useEffect(() => { if (message) { const id = setTimeout(() => setMessage(''), 7000); return () => clearTimeout(id) } }, [message])
  return message ? <div role="status" className="fixed inset-x-4 top-4 z-[100] mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-gold/30 bg-side p-4 text-sm text-gold shadow-lift"><Crown size={20} />{message}<button aria-label="Dismiss" className="ml-auto p-2" onClick={() => setMessage('')}>×</button></div> : null
}

export function SubscriptionPage() {
  const user = useSession(s => s.user)
  const logout = useSession(s => s.logout)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notices, setNotices] = useState<StatusReply['notifications']>([])
  const sub = user?.subscription
  const refresh = async () => {
    setBusy(true); setError('')
    try { const reply = await api<StatusReply>('/api/subscription/status', { cache: 'no-store' }); useSession.getState().setUser(reply.user); setNotices(reply.notifications) }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to refresh your membership.') }
    finally { setBusy(false) }
  }
  useEffect(() => { void refresh() }, [])
  if (musicAccess(user)) return <Navigate to="/" replace />
  const descriptions = {
    inactive: 'Your account is ready. Request membership to unlock the music, or ask an administrator to grant access directly.',
    pending: 'Your request is with the administrator. This page checks for approval automatically.',
    rejected: 'Your subscription request was not approved. You can request again when the administrator allows it.',
    revoked: 'Your Premium access has been removed. Your account, playlists, favourites, and history are preserved.',
    expired: 'Your membership has ended. Request a renewal or contact the administrator.',
    active: 'Checking your membership…',
  }
  const request = async () => {
    setBusy(true); setError('')
    try { await api('/api/subscription/request', { method: 'POST' }); await refresh(); window.dispatchEvent(new Event('muify-refresh-subscription')) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not submit the request.'); setBusy(false) }
  }
  return <main className="h-full overflow-auto px-5 py-8 sm:py-12"><div className="mx-auto max-w-2xl"><Link to="/subscription" className="flex items-center gap-2 text-xl font-semibold"><Mark className="h-9 w-9" />Muify</Link><section className="mt-8 overflow-hidden rounded-[2rem] border border-gold/15 bg-gradient-to-br from-[#47122D] via-[#1E1122] to-[#0B0810] p-6 shadow-lift sm:p-10"><div className="mb-6 grid h-16 w-16 place-items-center rounded-2xl border border-gold/25 bg-gold/10 text-gold"><Crown size={31} /></div><p className="text-xs uppercase tracking-[.25em] text-gold">YOUR PRIVATE MUSIC MEMBERSHIP</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Unlock Muify Premium</h1><p className="mt-4 leading-relaxed text-mist">{descriptions[sub?.status || 'inactive']}</p><div className="mt-6 grid gap-4 sm:grid-cols-2">{[[Music2, 'Stream your music'], [Compass, 'Discover songs and artists'], [ListMusic, 'Create personal playlists'], [Smartphone, 'Listen across your devices']].map(([Icon, text]) => { const Item = Icon as typeof Music2; return <div key={String(text)} className="flex items-center gap-3 text-sm text-paper"><Item size={18} className="text-gold" /><span>{String(text)}</span></div> })}</div><div className="mt-8 rounded-2xl border border-white/10 bg-black/15 p-4"><div className="flex items-center justify-between gap-3"><span className="text-sm text-mist">Membership status</span><span className="rounded-full border border-gold/20 bg-gold/10 px-3 py-1 text-xs text-gold">{membershipLabel(sub?.status)}</span></div>{sub?.requested_at && <p className="mt-3 text-xs text-mist">Request submitted {membershipDate(sub.requested_at)}</p>}{sub?.rejection_reason && <p className="mt-3 text-sm text-gold">{sub.rejection_reason}</p>}{sub?.retry_at && <p className="mt-3 text-xs text-mist">You can request again after {membershipDate(sub.retry_at)}.</p>}</div>{error && <p role="alert" className="mt-4 text-sm text-gold">{error}</p>}{sub?.status === 'pending' ? <div className="mt-5 rounded-2xl bg-white/5 p-4 text-center text-sm text-gold">Awaiting administrator approval</div> : <button disabled={busy || !sub?.can_request} onClick={() => void request()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 font-semibold text-white disabled:opacity-40"><Crown size={18} />Request Subscription</button>}{!sub?.can_request && sub?.status !== 'pending' && <p className="mt-3 text-center text-xs text-mist">{sub?.request_message}</p>}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><button disabled={busy} onClick={() => void refresh()} className="flex min-h-11 items-center gap-2 text-sm text-gold"><RefreshCw size={15} />{busy ? 'Checking…' : 'Refresh Status'}</button><Link to="/account" className="text-sm text-mist">Account settings</Link><button onClick={() => void logout()} className="flex min-h-11 items-center gap-2 text-sm text-mist"><LogOut size={15} />Logout</button></div></section><p className="mt-5 text-center text-xs text-mist">Memberships are managed by your administrator. No payment details required.</p>{notices.length > 0 && <section className="mt-6 space-y-3"><h2 className="text-sm font-medium text-mist">Membership updates</h2>{notices.map(n => <div key={n.id} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-card p-4 text-sm"><span className="flex-1">{n.message}</span><button aria-label="Mark update as read" className="p-2 text-gold" onClick={() => void api(`/api/subscription/notifications/${n.id}/read`, { method: 'PATCH' }).then(() => setNotices(items => items.filter(x => x.id !== n.id)))}><Check size={17} /></button></div>)}</section>}</div></main>
}

export function AccountPage() {
  const user = useSession((state) => state.user)
  const [name, setName] = useState(user?.displayName || '')
  const [email, setEmail] = useState(user?.email || '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)
  return (
    <div className="account-page mx-auto max-w-lg space-y-5">
      <Link to="/profile" className="icon-button bg-white/5" aria-label="Back to profile">
        <ArrowLeft size={20} />
      </Link>
      <h1 className="text-[30px] font-bold">Your account</h1>
      <form
        className="space-y-4 rounded-[20px] bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault()
          setBusy(true)
          setMessage('')
          void api<{ user: User }>('/api/account', {
            method: 'PATCH',
            body: JSON.stringify({ displayName: name, email }),
          })
            .then((result) => {
              useSession.getState().setUser(result.user)
              setMessage('Account updated.')
            })
            .catch((reason) =>
              setMessage(reason instanceof Error ? reason.message : 'Could not save your account.'),
            )
            .finally(() => setBusy(false))
        }}
      >
        <label className="block text-sm text-mist">
          Display name
          <input
            required
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            className="native-input mt-2"
          />
        </label>
        <label className="block text-sm text-mist">
          Email (optional)
          <input
            type="email"
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            className="native-input mt-2"
          />
        </label>
        <p className="text-[13px] text-mist">
          Your email helps the administrator identify your account.
        </p>
        {message && (
          <p role="status" className="text-sm text-gold">
            {message}
          </p>
        )}
        <button disabled={busy} className="primary-button w-full">
          {busy ? 'Saving…' : 'Save account'}
        </button>
      </form>
      <form
        className="space-y-4 rounded-[20px] bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (newPassword !== confirmPassword) {
            setPasswordMessage('Passwords do not match.')
            return
          }
          setUpdatingPassword(true)
          setPasswordMessage('')
          void api('/api/account/password', {
            method: 'POST',
            body: JSON.stringify({ currentPassword, newPassword }),
          })
            .then(() => {
              setCurrentPassword('')
              setNewPassword('')
              setConfirmPassword('')
              setPasswordMessage('Password updated.')
            })
            .catch((reason) =>
              setPasswordMessage(
                reason instanceof Error ? reason.message : 'Could not update your password.',
              ),
            )
            .finally(() => setUpdatingPassword(false))
        }}
      >
        <h2 className="text-lg font-semibold">Change password</h2>
        <label className="block text-sm text-mist">
          Current password
          <input
            required
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            className="native-input mt-2"
          />
        </label>
        <label className="block text-sm text-mist">
          New password
          <input
            required
            type="password"
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="native-input mt-2"
          />
        </label>
        <label className="block text-sm text-mist">
          Confirm new password
          <input
            required
            type="password"
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className="native-input mt-2"
          />
        </label>
        {passwordMessage && (
          <p role="status" className="text-sm text-gold">
            {passwordMessage}
          </p>
        )}
        <button disabled={updatingPassword} className="primary-button w-full">
          {updatingPassword ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </div>
  )
}

export function ProfileMenu() {
  const user = useSession((state) => state.user)
  const logout = useSession((state) => state.logout)
  const location = useLocation()
  const closeButton = useRef<HTMLButtonElement>(null)
  const themeDialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const [theme, setTheme] = useState(() =>
    typeof document === 'undefined'
      ? 'warm_rose'
      : document.documentElement.dataset.theme || 'warm_rose',
  )
  const [moving, setMoving] = useState(
    () => typeof document === 'undefined' || document.documentElement.dataset.moving !== 'false',
  )
  useEffect(() => {
    setOpen(false)
  }, [location.pathname])
  useEffect(() => {
    if (open) {
      setMounted(true)
      let frame2 = 0
      const frame1 = window.requestAnimationFrame(() => {
        frame2 = window.requestAnimationFrame(() => {
          setVisible(true)
          closeButton.current?.focus({ preventScroll: true })
        })
      })
      return () => {
        window.cancelAnimationFrame(frame1)
        window.cancelAnimationFrame(frame2)
      }
    }
    setVisible(false)
    const timer = window.setTimeout(() => setMounted(false), 360)
    return () => window.clearTimeout(timer)
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  function saveTheme(nextTheme: string, nextMoving: boolean) {
    setTheme(nextTheme)
    setMoving(nextMoving)
    document.documentElement.dataset.theme = nextTheme
    document.documentElement.dataset.moving = String(nextMoving)
    try {
      localStorage.setItem(
        'reso-appearance',
        JSON.stringify({ theme: nextTheme, moving: nextMoving }),
      )
    } catch {}
  }
  const initial = (user?.displayName || 'R').slice(0, 1).toUpperCase()
  const drawerNode = mounted ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Profile menu"
      className={`profile-drawer ${visible ? 'is-open' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      <div className="drawer-panel">
        <div className="flex justify-end">
          <button
            ref={closeButton}
            type="button"
            className="icon-button"
            aria-label="Close profile menu"
            onClick={() => setOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <Link to="/profile" className="drawer-profile" onClick={() => setOpen(false)}>
          <span className="profile-avatar h-12 w-12 text-xl">
            {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initial}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-lg font-bold">{user?.displayName}</span>
            <span className="mt-1 block text-[13px] text-mist">View profile</span>
          </span>
        </Link>
        <nav className="drawer-links">
          <Link to="/stats">
            <History size={22} />
            Recents
          </Link>
          <Link to="/account">
            <UserRound size={22} />
            Account
          </Link>
          <Link to="/settings">
            <Settings size={22} />
            Settings and privacy
          </Link>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              themeDialog.current?.showModal()
            }}
          >
            <Palette size={22} />
            Theme
          </button>
          {user?.role === 'admin' && (
            <Link to="/admin">
              <ChevronRight size={22} />
              Administration
            </Link>
          )}
          <button
            type="button"
            className="drawer-logout"
            onClick={() => {
              setOpen(false)
              void logout()
            }}
          >
            <LogOut size={22} />
            Log out
          </button>
        </nav>
      </div>
    </div>
  ) : null
  return (
    <>
      <button
        type="button"
        className="profile-avatar"
        aria-label="Profile menu"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initial}
      </button>
      {drawerNode && typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode}
      <dialog
        ref={themeDialog}
        className="theme-dialog"
        aria-labelledby="theme-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) themeDialog.current?.close()
        }}
      >
        <div className="native-modal">
          <h2 id="theme-title" className="text-xl font-bold">
            Theme
          </h2>
          {(
            [
              ['warm_rose', 'Warm Black & Rose'],
              ['black_purple', 'Charcoal & Lavender'],
              ['ash_plum', 'Ash & Plum'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="theme-option">
              <span className={`theme-swatch ${value}`} />
              <span className="flex-1">{label}</span>
              <input
                type="radio"
                name="theme"
                checked={theme === value}
                onChange={() => saveTheme(value, moving)}
              />
            </label>
          ))}
          <label className="theme-option border-t border-white/10">
            <span className="flex-1">Animated background</span>
            <input
              type="checkbox"
              role="switch"
              checked={moving}
              onChange={(event) => saveTheme(theme, event.target.checked)}
            />
          </label>
          <button
            type="button"
            className="primary-button mt-4 w-full"
            onClick={() => themeDialog.current?.close()}
          >
            Done
          </button>
        </div>
      </dialog>
    </>
  )
}
