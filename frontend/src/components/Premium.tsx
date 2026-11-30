import { useEffect, useRef, useState } from 'react'
import { Crown, LogOut, RefreshCw, Check, Music2, Compass, ListMusic, Smartphone, ArrowLeft } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useSession } from '../session'
import { usePlayer } from '../player'
import { Mark } from './music'
import { membershipDate, membershipLabel, musicAccess, placeProfileMenu, premiumMember, type MenuBox } from '../premium'
import type { Subscription, User } from '../types'

export function PremiumBadge({ user, className = '' }: { user?: User | null; className?: string }) {
  const sessionUser = useSession(s => s.user)
  if (!premiumMember(user === undefined ? sessionUser : user)) return null
  return <span className={`inline-flex items-center gap-1 rounded-full border border-[#FFC580]/25 bg-[#FFC580]/10 px-2 py-1 text-[9px] font-semibold tracking-widest text-[#FFC580] ${className}`}><Crown size={11} aria-hidden="true" />PREMIUM</span>
}

export function MembershipInfo() {
  const user = useSession(s => s.user)
  const sub = user?.subscription
  return <section className="rounded-2xl border border-[#FFC580]/15 bg-card p-4"><div className="flex items-center justify-between"><h2 className="font-medium text-paper">Your membership</h2><PremiumBadge /></div><dl className="mt-3 space-y-2 text-sm text-mist"><div className="flex justify-between gap-4"><dt>Status</dt><dd>{membershipLabel(sub?.status)}</dd></div><div className="flex justify-between gap-4"><dt>Started</dt><dd>{membershipDate(sub?.starts_at)}</dd></div><div className="flex justify-between gap-4"><dt>Expires</dt><dd>{sub?.starts_at && sub.expires_at == null ? 'Lifetime membership' : membershipDate(sub?.expires_at)}</dd></div></dl>{user?.role !== 'user' && <p className="mt-3 text-xs text-mist">Your administrator access is independent of membership.</p>}</section>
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
  return <main className="h-full overflow-auto px-5 py-8 sm:py-12"><div className="mx-auto max-w-2xl"><Link to="/subscription" className="flex items-center gap-2 text-xl font-semibold"><Mark className="h-9 w-9" />Muify</Link><section className="mt-8 overflow-hidden rounded-[2rem] border border-gold/15 bg-gradient-to-br from-[#38253E] to-[#210F20] p-6 shadow-lift sm:p-10"><div className="mb-6 grid h-16 w-16 place-items-center rounded-2xl border border-gold/25 bg-gold/10 text-gold"><Crown size={31} /></div><p className="text-xs uppercase tracking-[.25em] text-gold">YOUR PRIVATE MUSIC MEMBERSHIP</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Unlock Muify Premium</h1><p className="mt-4 leading-relaxed text-mist">{descriptions[sub?.status || 'inactive']}</p><div className="mt-6 grid gap-4 sm:grid-cols-2">{[[Music2, 'Stream your music'], [Compass, 'Discover songs and artists'], [ListMusic, 'Create personal playlists'], [Smartphone, 'Listen across your devices']].map(([Icon, text]) => { const Item = Icon as typeof Music2; return <div key={String(text)} className="flex items-center gap-3 text-sm text-paper"><Item size={18} className="text-gold" /><span>{String(text)}</span></div> })}</div><div className="mt-8 rounded-2xl border border-white/10 bg-black/15 p-4"><div className="flex items-center justify-between gap-3"><span className="text-sm text-mist">Membership status</span><span className="rounded-full border border-gold/20 bg-gold/10 px-3 py-1 text-xs text-gold">{membershipLabel(sub?.status)}</span></div>{sub?.requested_at && <p className="mt-3 text-xs text-mist">Request submitted {membershipDate(sub.requested_at)}</p>}{sub?.rejection_reason && <p className="mt-3 text-sm text-gold">{sub.rejection_reason}</p>}{sub?.retry_at && <p className="mt-3 text-xs text-mist">You can request again after {membershipDate(sub.retry_at)}.</p>}</div>{error && <p role="alert" className="mt-4 text-sm text-gold">{error}</p>}{sub?.status === 'pending' ? <div className="mt-5 rounded-2xl bg-white/5 p-4 text-center text-sm text-gold">Awaiting administrator approval</div> : <button disabled={busy || !sub?.can_request} onClick={() => void request()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 font-semibold text-[#2A1208] disabled:opacity-40"><Crown size={18} />Request Subscription</button>}{!sub?.can_request && sub?.status !== 'pending' && <p className="mt-3 text-center text-xs text-mist">{sub?.request_message}</p>}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><button disabled={busy} onClick={() => void refresh()} className="flex min-h-11 items-center gap-2 text-sm text-gold"><RefreshCw size={15} />{busy ? 'Checking…' : 'Refresh Status'}</button><Link to="/account" className="text-sm text-mist">Account settings</Link><button onClick={() => void logout()} className="flex min-h-11 items-center gap-2 text-sm text-mist"><LogOut size={15} />Logout</button></div></section><p className="mt-5 text-center text-xs text-mist">Memberships are managed by your administrator. No payment details required.</p>{notices.length > 0 && <section className="mt-6 space-y-3"><h2 className="text-sm font-medium text-mist">Membership updates</h2>{notices.map(n => <div key={n.id} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-card p-4 text-sm"><span className="flex-1">{n.message}</span><button aria-label="Mark update as read" className="p-2 text-gold" onClick={() => void api(`/api/subscription/notifications/${n.id}/read`, { method: 'PATCH' }).then(() => setNotices(items => items.filter(x => x.id !== n.id)))}><Check size={17} /></button></div>)}</section>}</div></main>
}

export function AccountPage() {
  const user = useSession(s => s.user)
  const [name, setName] = useState(user?.displayName || '')
  const [email, setEmail] = useState(user?.email || '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return <main className="h-full overflow-auto px-5 py-10"><div className="mx-auto max-w-lg space-y-5"><Link to={musicAccess(user) ? '/profile' : '/subscription'} className="flex items-center gap-2 text-sm text-gold"><ArrowLeft size={16} />Back</Link><h1 className="text-3xl font-semibold">Your account</h1><MembershipInfo /><form className="space-y-4 rounded-3xl bg-card p-5" onSubmit={e => { e.preventDefault(); setBusy(true); setMessage(''); void api<{ user: User }>('/api/account', { method: 'PATCH', body: JSON.stringify({ displayName: name, email }) }).then(r => { useSession.getState().setUser(r.user); setMessage('Account updated.') }).catch(e => setMessage(e instanceof Error ? e.message : 'Could not save your account.')).finally(() => setBusy(false)) }}><label className="block text-sm text-mist">Display name<input required maxLength={40} value={name} onChange={e => setName(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-ink px-4 text-paper" /></label><label className="block text-sm text-mist">Email (optional)<input type="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-ink px-4 text-paper" /></label><p className="text-xs text-mist">Your email helps the administrator identify your account. It is not used for payments.</p>{message && <p role="status" className="text-sm text-gold">{message}</p>}<button disabled={busy} className="h-12 w-full rounded-full bg-accent font-semibold text-[#2A1208] disabled:opacity-40">{busy ? 'Saving…' : 'Save account'}</button></form></div></main>
}

function readSafeInsets() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  document.body.appendChild(probe)
  const style = getComputedStyle(probe)
  const px = (value: string) => {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  const insets = {
    top: px(style.paddingTop),
    right: px(style.paddingRight),
    bottom: px(style.paddingBottom),
    left: px(style.paddingLeft),
  }
  probe.remove()
  return insets
}

export function ProfileMenu() {
  const user = useSession(s => s.user)
  const logout = useSession(s => s.logout)
  const location = useLocation()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<MenuBox | null>(null)
  const place = () => {
    const trigger = buttonRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const view = window.visualViewport
    const insets = readSafeInsets()
    setBox(placeProfileMenu({
      triggerTop: rect.top,
      triggerRight: rect.right,
      triggerBottom: rect.bottom,
      viewportWidth: view?.width ?? window.innerWidth,
      viewportHeight: view?.height ?? window.innerHeight,
      offsetLeft: view?.offsetLeft ?? 0,
      offsetTop: view?.offsetTop ?? 0,
      insetTop: insets.top,
      insetRight: insets.right,
      insetBottom: insets.bottom,
      insetLeft: insets.left,
    }))
  }
  useEffect(() => { setOpen(false) }, [location.pathname])
  useEffect(() => {
    if (!open) return
    place()
    const onLayout = () => place()
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', onLayout)
    window.visualViewport?.addEventListener('resize', onLayout)
    window.visualViewport?.addEventListener('scroll', onLayout)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onLayout)
      window.visualViewport?.removeEventListener('resize', onLayout)
      window.visualViewport?.removeEventListener('scroll', onLayout)
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const initial = (user?.displayName || 'M').slice(0, 1).toUpperCase()
  return (
    <div className="flex items-center gap-2">
      <PremiumBadge />
      <button
        ref={buttonRef}
        type="button"
        className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-accent font-semibold text-[#2A1208]"
        aria-label="Profile menu"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initial}
      </button>
      {open && box && (
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-[80] overflow-auto rounded-2xl border border-white/10 bg-side p-4 shadow-lift"
          style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
        >
          <p className="truncate font-medium">{user?.displayName}</p>
          <p className="mt-1 truncate text-xs text-mist">@{user?.username}</p>
          <PremiumBadge className="mt-3" />
          <nav className="mt-3 border-t border-white/10 pt-2">
            <Link to="/profile" role="menuitem" className="block rounded-xl px-2 py-3 text-sm hover:bg-white/5" onClick={() => setOpen(false)}>Profile</Link>
            <Link to="/account" role="menuitem" className="block rounded-xl px-2 py-3 text-sm hover:bg-white/5" onClick={() => setOpen(false)}>Account & membership</Link>
            <Link to="/settings" role="menuitem" className="block rounded-xl px-2 py-3 text-sm hover:bg-white/5" onClick={() => setOpen(false)}>Settings</Link>
            <button type="button" role="menuitem" onClick={() => void logout()} className="block w-full rounded-xl px-2 py-3 text-left text-sm text-gold hover:bg-white/5">Log out</button>
          </nav>
        </div>
      )}
    </div>
  )
}
