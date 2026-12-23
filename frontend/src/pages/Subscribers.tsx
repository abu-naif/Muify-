import { useCallback, useEffect, useState } from 'react'
import { Check, Crown, Search, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, api } from '../api'
import { membershipDate } from '../premium'

type Member = { account_status: string; user_id: string; username: string; email: string; avatar_url: string; display_name: string; registered_at: number; status: string; activation_method: string | null; requested_at: number | null; starts_at: number | null; expires_at: number | null; last_active_at: number; admin_note: string; rejection_reason: string; version: number }
type Page = { items: Member[]; total: number; counts: Record<string, number> }
type Context = { run: (task: () => Promise<unknown>) => Promise<void>; revision: number }
type Action = 'grant' | 'approve' | 'reject' | 'revoke' | 'restore' | 'extend' | 'expiration' | 'note'
const states = ['all', 'active', 'pending', 'inactive', 'rejected', 'revoked', 'expired']
const actionNames: Record<Action, string> = { grant: 'Grant Premium', approve: 'Approve request', reject: 'Reject request', revoke: 'Revoke Premium', restore: 'Restore Premium', extend: 'Extend membership', expiration: 'Change expiration', note: 'Private administrative notes' }
function title(s: string) { return s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) }
function useRemote<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(n => n + 1), [])
  useEffect(() => {
    let alive = true
    const fetchData = () => { if (!document.hidden && navigator.onLine) void api<T>(path).then(d => { if (alive) { setData(d); setError('') } }).catch(e => { if (alive) setError(e instanceof ApiError && e.status === 404 ? 'The running server has not loaded subscription management yet. Activate the Premium server update, then refresh this page.' : e instanceof Error ? e.message : 'Unable to load data.') }) }
    fetchData()
    const interval = setInterval(fetchData, 15000)
    document.addEventListener('visibilitychange', fetchData)
    window.addEventListener('online', fetchData)
    return () => { alive = false; clearInterval(interval); document.removeEventListener('visibilitychange', fetchData); window.removeEventListener('online', fetchData) }
  }, [path, revision])
  return { data, error, refresh }
}
function Avatar({ member }: { member: Pick<Member, 'username' | 'avatar_url'> }) { return member.avatar_url ? <img src={member.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" /> : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-gold/20 bg-gold/10 text-gold">{member.username.slice(0, 1).toUpperCase()}</span> }

export function Subscribers({ run, revision }: Context) {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('user') || '')
  const [search, setSearch] = useState(query)
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('registered')
  const [direction, setDirection] = useState('desc')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<Record<string, Member>>({})
  const [modal, setModal] = useState<{ action: Action; users: Member[] }>()
  const [historyUser, setHistoryUser] = useState<Member>()
  const [duration, setDuration] = useState('default')
  const [custom, setCustom] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { data, error, refresh } = useRemote<Page>(`/api/admin/subscribers?q=${encodeURIComponent(search)}&status=${filter === 'all' ? '' : filter}&sort=${sort}&direction=${direction}&offset=${offset}`)
  useEffect(() => { const id = setTimeout(() => { setSearch(query); setOffset(0) }, 300); return () => clearTimeout(id) }, [query])
  useEffect(() => { setSelected({}); refresh(); window.dispatchEvent(new Event('muify-admin-notifications')) }, [revision, refresh])
  useEffect(() => { const q = params.get('user'); if (q) setQuery(q) }, [params])
  const open = (action: Action, users: Member[]) => { setModal({ action, users }); setDuration('default'); setCustom(''); setNote(users.length === 1 ? users[0].admin_note || '' : ''); setReason('') }
  const submit = async () => {
    if (!modal) return
    setSubmitting(true)
    try {
      await run(async () => {
        const { action, users } = modal
        const body: Record<string, unknown> = users.length === 1 || note.trim() ? { admin_note: note } : {}
        if (action === 'reject') body.rejection_reason = reason
        if (['grant', 'approve', 'restore', 'extend', 'expiration'].includes(action)) {
          if (duration === 'custom') {
            if (!custom || !Number.isFinite(new Date(custom).getTime())) throw new Error('Choose a valid expiration date.')
            body.expires_at = new Date(custom).getTime() / 1000
          } else if (duration === 'lifetime') body.duration_days = 0
          else if (duration !== 'default') body.duration_days = Number(duration)
          else if (action === 'expiration') throw new Error('Choose a duration, lifetime, or a custom expiration date.')
        }
        if (users.length > 1) {
          await api(`/api/admin/subscribers/bulk-${action}`, { method: 'POST', body: JSON.stringify({ ...body, user_ids: users.map(u => u.user_id), confirm: 'CONFIRM', expected_versions: Object.fromEntries(users.map(u => [u.user_id, u.version])) }) })
        } else {
          const user = users[0]
          const patch = action === 'expiration' || action === 'note'
          await api(`/api/admin/subscribers/${user.user_id}${patch ? '' : `/${action}`}`, { method: patch ? 'PATCH' : 'POST', body: JSON.stringify({ ...body, expected_version: user.version }) })
        }
        setModal(undefined); setSelected({}); refresh()
        window.dispatchEvent(new Event('muify-admin-notifications'))
      })
    } finally { setSubmitting(false) }
  }
  const users = Object.values(selected)
  return <>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">{['total_users', 'active', 'pending', 'inactive', 'rejected', 'revoked', 'expired'].map(key => <button key={key} className="!block !min-h-24 !rounded-xl !border-white/10 !bg-card !p-4 !text-left" onClick={() => { setFilter(key === 'total_users' ? 'all' : key); setOffset(0); setSelected({}) }}><span className="block text-[10px] text-mist">{key === 'total_users' ? 'Registered regular users' : key === 'pending' ? 'Pending requests' : title(key)}</span><strong className="mt-3 block text-2xl font-medium text-paper">{data?.counts[key] ?? '…'}</strong></button>)}</div>
    <div className="admin-toolbar"><label className="admin-search"><Search size={16} /><input aria-label="Search subscribers" placeholder="Search username or email" value={query} onChange={e => { setQuery(e.target.value); if (params.has('user')) setParams({}) }} /></label><select aria-label="Sort subscribers" value={sort} onChange={e => { setSort(e.target.value); setOffset(0) }}>{['username', 'email', 'registered', 'status', 'expires', 'last_active'].map(v => <option key={v} value={v}>{title(v)}</option>)}</select><button onClick={() => setDirection(d => d === 'asc' ? 'desc' : 'asc')}>{direction === 'asc' ? 'Ascending ↑' : 'Descending ↓'}</button><button onClick={refresh}>Refresh</button></div>
    <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Subscription filters">{states.map(s => <button key={s} className={s === filter ? 'primary' : ''} onClick={() => { setFilter(s); setOffset(0); setSelected({}) }}>{s === 'all' ? 'All users' : s === 'pending' ? 'Pending requests' : title(s)}</button>)}</div>
    <div className="admin-notice">Grant Premium works for every regular account, including users who have never requested membership. Administrator privileges are managed separately.</div>
    {users.length > 0 && <div className="admin-toolbar"><span className="admin-muted">{users.length} selected</span><button className="primary" onClick={() => open('grant', users)}><Crown size={14} />Grant Premium</button><button className="danger" onClick={() => open('revoke', users)}>Revoke Premium</button><button onClick={() => setSelected({})}>Clear selection</button></div>}
    {error && <p role="alert" className="admin-error">{error}</p>}
    <section className="admin-panel"><div className="admin-panel-head"><h2>{filter === 'all' ? 'All registered regular users' : title(filter)}</h2><span className="admin-muted">{data?.total ?? '…'} accounts</span></div>{!data ? error ? <div className="admin-empty" role="status">Memberships could not be loaded. Your accounts have not been removed. <button onClick={refresh}>Try again</button></div> : <div className="admin-skeleton">Loading memberships…</div> : <><div className="admin-table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Select this page" checked={data.items.length > 0 && data.items.every(u => Boolean(selected[u.user_id]))} onChange={e => setSelected(current => { const next = { ...current }; for (const user of data.items) { if (e.target.checked) next[user.user_id] = user; else delete next[user.user_id] } return next })} /></th><th>Account</th><th>Registered</th><th>Status</th><th>Activation</th><th>Requested</th><th>Started</th><th>Expires</th><th>Last active</th><th>Controls</th></tr></thead><tbody>{data.items.map(user => <tr key={user.user_id}><td><input type="checkbox" aria-label={`Select ${user.username}`} checked={Boolean(selected[user.user_id])} onChange={e => setSelected(current => { const next = { ...current }; if (e.target.checked) next[user.user_id] = user; else delete next[user.user_id]; return next })} /></td><td><div className="flex items-center gap-3"><Avatar member={user} /><div><b>{user.username}</b><small>{user.email || 'Email not provided'}</small><small>{user.account_status !== 'active' ? `Account ${user.account_status}` : user.display_name}</small></div></div></td><td>{membershipDate(user.registered_at)}</td><td><span className="admin-status">{title(user.status)}</span></td><td>{user.activation_method ? title(user.activation_method) : '—'}</td><td>{membershipDate(user.requested_at)}</td><td>{membershipDate(user.starts_at)}</td><td>{user.starts_at && user.expires_at == null ? 'Lifetime' : membershipDate(user.expires_at)}</td><td>{membershipDate(user.last_active_at)}</td><td><div className="admin-row-actions"><button onClick={() => open('grant', [user])}>Grant Premium</button>{user.status === 'pending' && <><button onClick={() => open('approve', [user])}>Approve</button><button onClick={() => open('reject', [user])}>Reject</button></>}{['active', 'expired'].includes(user.status) && <><button onClick={() => open('extend', [user])}>Extend</button><button onClick={() => open('expiration', [user])}>Expiration</button><button onClick={() => open('revoke', [user])}>Revoke</button></>}{['revoked', 'expired'].includes(user.status) && <button onClick={() => open('restore', [user])}>Restore</button>}<button onClick={() => open('note', [user])}>Notes</button><button onClick={() => setHistoryUser(user)}>History</button></div></td></tr>)}</tbody></table>{!data.items.length && <p className="admin-empty">No accounts match this view.</p>}</div><div className="admin-pager"><span>{data.total ? `${offset + 1}–${Math.min(offset + 50, data.total)} of ${data.total}` : 'No accounts'}</span><button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 50))}>Previous</button><button disabled={offset + 50 >= data.total} onClick={() => setOffset(n => n + 50)}>Next</button></div></>}</section>
    {modal && <div className="admin-modal-wrap"><form className="admin-modal admin-form" role="dialog" aria-modal="true" aria-labelledby="membership-action-title" onSubmit={e => { e.preventDefault(); void submit() }}><div className="flex items-center justify-between"><Crown className="text-gold" size={25} /><button type="button" aria-label="Close" disabled={submitting} onClick={() => setModal(undefined)}><X size={17} /></button></div><h2 id="membership-action-title">{actionNames[modal.action]}</h2><p className="!m-0 !text-sm">{modal.users.length > 1 ? `Confirm this change for ${modal.users.length} selected accounts.` : `Account: @${modal.users[0].username}`}</p>{modal.users.length > 1 && <div className="max-h-28 overflow-auto rounded-xl bg-black/10 p-3 text-xs text-mist">{modal.users.map(u => `@${u.username}`).join(', ')}</div>}{['grant', 'approve', 'restore', 'extend', 'expiration'].includes(modal.action) && <><label>Membership duration<select value={duration} onChange={e => setDuration(e.target.value)}><option value="default">Server default</option>{[7, 30, 90, 365].map(d => <option key={d} value={d}>{d} days</option>)}<option value="lifetime">Lifetime</option><option value="custom">Custom expiration date</option></select></label>{duration === 'custom' && <label>Expiration (your local timezone)<input required type="datetime-local" value={custom} onChange={e => setCustom(e.target.value)} /></label>}<p className="admin-muted">Dates are stored in UTC. Extensions add time after the current expiration, or from today if already expired.</p></>}{modal.action === 'reject' && <label>Reason shown to the user (optional)<textarea maxLength={500} rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label>}<label>Private administrator notes<textarea maxLength={2000} rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>{modal.action === 'revoke' && <p className="!m-0 !text-sm text-gold">Protected music access stops immediately. Account data and personal playlists are preserved.</p>}<div className="admin-actions"><button type="button" disabled={submitting} onClick={() => setModal(undefined)}>Cancel</button><button className={modal.action === 'revoke' || modal.action === 'reject' ? 'danger' : 'primary'} disabled={submitting}>{submitting ? 'Applying…' : `Confirm ${modal.action === 'note' ? 'save notes' : actionNames[modal.action].toLowerCase()}`}</button></div></form></div>}
    {historyUser && <MembershipHistory user={historyUser} close={() => setHistoryUser(undefined)} />}
  </>
}
function MembershipHistory({ user, close }: { user: Member; close: () => void }) {
  const [offset, setOffset] = useState(0)
  const { data, error } = useRemote<{ items: { id: string; action: string; timestamp: number; expires_at: number | null; status: string; private_note: string; reason: string; actor_name: string; actor_id: string | null }[]; total: number }>(`/api/admin/subscribers/${user.user_id}/history?offset=${offset}`)
  return <div className="admin-modal-wrap"><section className="admin-modal" role="dialog" aria-modal="true" aria-label="Membership history"><div className="flex items-center justify-between"><h2>@{user.username} · History</h2><button aria-label="Close history" onClick={close}><X size={18} /></button></div>{error && <p className="admin-error">{error}</p>}{data?.items.map(row => <article key={row.id} className="border-b border-white/10 py-4 text-sm"><div className="flex justify-between gap-3"><b>{title(row.action)}</b><span className="text-xs text-mist">{membershipDate(row.timestamp)}</span></div><p className="mt-2 text-xs text-mist">{title(row.status)} · By {row.actor_name} · {row.expires_at ? `Expires ${membershipDate(row.expires_at)}` : 'No expiration'}</p>{row.reason && <p className="mt-2 text-xs">Reason: {row.reason}</p>}{row.private_note && <p className="mt-2 text-xs text-gold">Private note: {row.private_note}</p>}</article>)}<div className="admin-pager"><span>{data?.total ?? '…'} events</span><button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 30))}>Previous</button><button disabled={!data || offset + 30 >= data.total} onClick={() => setOffset(n => n + 30)}>Next</button></div></section></div>
}

type Setting = { key: string; help: string; value: boolean | number; type: string; minimum: number; maximum: number; default: boolean | number }
export function SubscriptionSettings({ run, revision }: Context) {
  const { data, error, refresh } = useRemote<{ settings: Setting[] }>('/api/admin/subscription-settings')
  const [changes, setChanges] = useState<Record<string, number | boolean>>({})
  useEffect(() => refresh(), [revision, refresh])
  return <section className="admin-panel"><div className="admin-panel-head"><h2>Subscription Settings</h2></div><p className="admin-panel-note">Manual grants remain available when requests are closed. The subscriber cap is enforced only when explicitly enabled. Registration uses the same setting as Limits & Quotas.</p>{error && <p className="admin-error">{error}</p>}<form onSubmit={e => { e.preventDefault(); void run(async () => { await api('/api/admin/subscription-settings', { method: 'PATCH', body: JSON.stringify(changes) }); setChanges({}); refresh() }) }}><div className="admin-setting-list">{data?.settings.map(s => <div key={s.key} className="admin-setting"><label htmlFor={s.key}><b>{title(s.key.replace(/^subscription_/, ''))}</b><small>{s.help}</small></label><div>{s.type === 'bool' ? <input id={s.key} type="checkbox" role="switch" checked={Boolean(changes[s.key] ?? s.value)} onChange={e => setChanges({ ...changes, [s.key]: e.target.checked })} /> : <input id={s.key} type="number" required min={s.minimum} max={s.maximum} value={String(changes[s.key] ?? s.value)} onChange={e => setChanges({ ...changes, [s.key]: Number(e.target.value) })} />}<button type="button" onClick={() => setChanges({ ...changes, [s.key]: s.default })}>Reset</button></div></div>)}</div><div className="admin-save"><span>{Object.keys(changes).length} unsaved changes</span><button className="primary" disabled={!Object.keys(changes).length}>Save settings</button></div></form></section>
}

export function SubscriptionNotifications({ run, revision }: Context) {
  const [offset, setOffset] = useState(0)
  type Notice = { id: string; key?: string; message: string; level: string; state: string; timestamp: number; user_id: string | null; username?: string; email?: string; avatar_url?: string; request_actionable: boolean; approval_actionable?: boolean; request_submitted_at?: number }
  const { data, error, refresh } = useRemote<{ items: Notice[]; total: number }>(`/api/admin/notifications?offset=${offset}`)
  const [decision, setDecision] = useState<{ notice: Notice; action: 'approve' | 'reject' }>()
  const [reason, setReason] = useState('')
  useEffect(() => refresh(), [revision, refresh])
  const act = (path: string, method: string, body?: object) => run(async () => { await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); refresh(); window.dispatchEvent(new Event('muify-admin-notifications')) })
  return <section className="admin-panel"><div className="admin-panel-head"><h2>Administrative notifications</h2><button onClick={refresh}>Refresh</button></div>{error && <p role="alert" className="admin-error">{error}</p>}<div className="space-y-3 p-4">{data?.items.map(n => <article key={n.id} className="rounded-2xl border border-white/10 bg-black/10 p-4"><div className="flex items-start gap-3">{n.username && <Avatar member={{ username: n.username, avatar_url: n.avatar_url || '' }} />}<div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><b className="text-sm">{n.message}</b><span className="admin-status">{n.state} · {n.level}</span></div>{n.username && <p className="mt-1 text-xs text-mist">@{n.username} · {n.email || 'Email not provided'}</p>}<p className="mt-2 text-xs text-mist">{membershipDate(n.request_submitted_at || n.timestamp)}</p><div className="admin-actions mt-3">{n.approval_actionable && n.user_id && <><button className="primary" onClick={() => void act(`/api/admin/users/${n.user_id}/approve`, 'POST')}>Approve access</button><button className="danger" onClick={() => void act(`/api/admin/users/${n.user_id}/reject`, 'POST')}>Reject</button></>}{n.request_actionable && <><button className="primary" onClick={() => { setReason(''); setDecision({ notice: n, action: 'approve' }) }}>Approve</button><button className="danger" onClick={() => { setReason(''); setDecision({ notice: n, action: 'reject' }) }}>Reject</button></>}{n.username && <Link to="/admin/users">View users</Link>}{n.state === 'unread' && <button onClick={() => void act(`/api/admin/notifications/${n.id}/read`, 'PATCH')}>Mark as read</button>}{!n.request_actionable && !n.approval_actionable && n.state !== 'resolved' && <button onClick={() => void act(`/api/admin/notifications/${n.id}`, 'PATCH', { state: 'resolved' })}>Resolve</button>}</div></div></div></article>)}{data && !data.items.length && <p className="admin-empty">You’re all caught up.</p>}</div><div className="admin-pager"><span>{data?.total ?? '…'} notifications</span><button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 50))}>Previous</button><button disabled={!data || offset + 50 >= data.total} onClick={() => setOffset(n => n + 50)}>Next</button></div>{decision && <div className="admin-modal-wrap"><form className="admin-modal admin-form" role="dialog" aria-modal="true" aria-label="Confirm subscription decision" onSubmit={e => { e.preventDefault(); void run(async () => { await api(`/api/admin/subscribers/${decision.notice.user_id}/${decision.action}`, { method: 'POST', body: JSON.stringify(decision.action === 'reject' ? { rejection_reason: reason } : {}) }); setDecision(undefined); refresh(); window.dispatchEvent(new Event('muify-admin-notifications')) }) }}><h2>{title(decision.action)} @{decision.notice.username}?</h2>{decision.action === 'approve' ? <p className="admin-muted">Uses the default membership duration. You can choose a different duration in Subscribers.</p> : <label>Reason shown to the user (optional)<textarea value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></label>}<div className="admin-actions"><button type="button" onClick={() => setDecision(undefined)}>Cancel</button><button className={decision.action === 'reject' ? 'danger' : 'primary'}>Confirm {decision.action}</button></div></form></div>}</section>
}

export function useAdminNotificationCounts() {
  const { data, refresh } = useRemote<{ unread: number; pending_users?: number; pending_requests: number }>('/api/admin/notifications/summary')
  useEffect(() => { window.addEventListener('muify-admin-notifications', refresh); return () => window.removeEventListener('muify-admin-notifications', refresh) }, [refresh])
  return data
}
