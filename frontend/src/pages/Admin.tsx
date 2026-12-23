import { SubscriptionNotifications, useAdminNotificationCounts } from './Subscribers'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import { Activity, ArrowLeft, Bell, Check, ChevronLeft, ChevronRight, Download, Menu, Music2, RefreshCw, Search, Settings2, Shield, X } from 'lucide-react'
import { api } from '../api'
import { formatBytes } from '../format'
import { useSession } from '../session'
import { PlayerBar, MiniPlayer } from '../components/PlayerBar'
import { usePlayer } from '../player'
import type { Track } from '../types'
import '../admin.css'

type Row = Record<string, unknown>
type Page = { items: Row[]; total: number }
type Setting = { key: string; group: string; help: string; type: string; default: unknown; value: unknown; minimum: number; maximum: number; choices: (number | string)[] }
const sections = ['Overview', 'Music Library', 'Import Songs', 'Download Queue', 'Artists & Albums', 'Playlists', 'Users', 'Analytics', 'Limits & Quotas', 'Streaming Settings', 'Server Health', 'Storage Management', 'Backups', 'Security', 'Activity Logs', 'Notifications', 'Maintenance', 'General Settings']
const slugs = ['overview', 'music', 'import', 'queue', 'catalog', 'playlists', 'users', 'analytics', 'limits', 'streaming', 'health', 'storage', 'backups', 'security', 'logs', 'notifications', 'maintenance', 'general']
const settingsGroups: Record<string, string> = { limits: 'Limits & Quotas', streaming: 'Streaming Settings', health: 'Server Health', backups: 'Backups', security: 'Security', maintenance: 'Maintenance' }
const str = (v: unknown) => v == null ? 'Unavailable' : String(v)
const date = (v: unknown) => typeof v === 'number' && v > 0 ? new Date(v * 1000).toLocaleString() : '—'
const GIB = 1024 ** 3
const MAX_GB = 200
const gbSettings = new Set(['storage_bytes', 'reserve_bytes', 'song_bytes', 'temporary_bytes', 'download_rate', 'daily_stream_bytes', 'monthly_stream_bytes'])
const byteSetting = (key: string) => !gbSettings.has(key) && (key.includes('bytes') || key.endsWith('_bytes'))
const settingLabels: Record<string, string> = {
  max_tracks: 'Limit songs numbers',
  storage_bytes: 'Music storage limit',
  reserve_bytes: 'Free disk reserve',
  song_bytes: 'Max size per song',
  temporary_bytes: 'Temporary download storage',
  storage_warning: 'Storage warning threshold',
  storage_critical: 'Storage critical threshold',
  cleanup_enabled: 'Auto-clean temporary files',
  download_rate: 'Download speed limit',
  duration_seconds: 'Max song duration',
  daily_imports: 'Daily imports per user',
  daily_stream_bytes: 'Daily streaming quota',
  monthly_stream_bytes: 'Monthly streaming quota',
  require_admin_approval: 'Require admin approval',
}
const label = (key: string) => settingLabels[key] || key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
const settingUnit = (key: string) => {
  if (key === 'download_rate') return 'GB/s'
  if (gbSettings.has(key)) return 'GB'
  if (['max_tracks', 'daily_imports', 'max_playlist_songs', 'max_favourites'].includes(key)) return 'songs'
  if (key.endsWith('_warning') || key.endsWith('_critical')) return key.startsWith('temperature_') ? '°C' : '%'
  if (key.endsWith('_seconds') || key.endsWith('_timeout')) return 'sec'
  if (['max_users', 'listeners'].includes(key)) return 'users'
  if (key === 'max_playlists') return 'playlists'
  if (['queue_limit', 'download_concurrency', 'conversion_concurrency'].includes(key)) return 'jobs'
  if (key === 'aggregate_stream_mbps') return 'Mbps'
  if (key === 'user_stream_kbps') return 'kbps'
  return ''
}
const bytesToGb = (value: unknown) => {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return '0'
  const gb = num / GIB
  if (gb >= 1) return String(Number(gb.toFixed(2)))
  return String(Number(gb.toFixed(3)))
}
const gbToBytes = (gb: number, minimum: number, maximum: number) => {
  const clamped = Math.min(MAX_GB, Math.max(0, gb))
  const raw = Math.round(clamped * GIB)
  if (clamped === 0) return Math.max(minimum, 0)
  return Math.min(maximum, Math.max(minimum, raw))
}
const limitSections: { title: string; subtitle: string; keys: string[] }[] = [
  {
    title: 'Songs & Storage (GB)',
    subtitle: 'Control how many songs and how much disk space (up to 200 GB) Reso can use.',
    keys: ['max_tracks', 'storage_bytes', 'reserve_bytes', 'temporary_bytes', 'song_bytes', 'storage_warning', 'storage_critical', 'cleanup_enabled'],
  },
  {
    title: 'Downloads & Queue',
    subtitle: 'Manage concurrent imports, queue capacity, song duration, and download speed.',
    keys: ['daily_imports', 'download_concurrency', 'conversion_concurrency', 'queue_limit', 'duration_seconds', 'download_retries', 'download_timeout', 'download_rate'],
  },
  {
    title: 'Accounts & User Quotas',
    subtitle: 'Set account registration rules, admin approval gating, and per-user limits.',
    keys: ['max_users', 'registration_enabled', 'require_admin_approval', 'invitation_only', 'user_imports', 'max_playlists', 'max_playlist_songs', 'max_favourites'],
  },
]

function useLive<T>(path: string, seconds = 15) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [updated, setUpdated] = useState<Date>()
  const refresh = useCallback(async () => {
    setBusy(true)
    try { setData(await api<T>(path)); setError(''); setUpdated(new Date()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Request failed.') }
    finally { setBusy(false) }
  }, [path])
  useEffect(() => { setData(undefined); void refresh(); const id = window.setInterval(() => { if (!document.hidden) void refresh() }, seconds * 1000); return () => clearInterval(id) }, [refresh, seconds])
  return { data, error, busy, updated, refresh }
}

export function AdminPage() {
  const user = useSession(s => s.user)
  const notificationCounts = useAdminNotificationCounts()
  const section = useParams().section || 'overview'
  const [drawer, setDrawer] = useState(false)
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [confirmation, setConfirmation] = useState<{ text: string; run: () => Promise<unknown> }>()
  const [revision, setRevision] = useState(0)
  const run = async (task: () => Promise<unknown>) => {
    setWorking(true)
    try { await task(); setMessage('Changes applied.'); setRevision(v => v + 1) }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Request failed.') }
    finally { setWorking(false) }
  }
  const confirm = (text: string, task: () => Promise<unknown>) => setConfirmation({ text, run: task })
  useEffect(() => { if (message) { const id = setTimeout(() => setMessage(''), 7000); return () => clearTimeout(id) } }, [message])
  if (user?.role !== 'admin') return <Navigate to="/" replace />
  const title = sections[slugs.indexOf(section)] || 'Overview'
  const ctx = { run, confirm, revision, superUser: user.role === 'admin' }
  return <div className="admin-root">
    <div className="admin-workspace">
      {drawer && <button className="admin-scrim" aria-label="Close navigation" onClick={() => setDrawer(false)} />}
      <aside className={`admin-sidebar ${drawer ? 'open' : ''}`}>
        <Link to="/" className="admin-brand"><span><Music2 size={22} /></span>Reso <small>CONTROL CENTRE</small></Link>
        <div className="admin-nav-label">WORKSPACE <button aria-label="Close navigation" onClick={() => setDrawer(false)}><X size={17} /></button></div>
        <nav>{sections.map((name, i) => <NavLink key={name} to={`/admin/${slugs[i]}`} onClick={() => setDrawer(false)} className={({ isActive }) => isActive || (section === 'overview' && i === 0) ? 'active' : ''}><span className="admin-nav-number">{String(i + 1).padStart(2, '0')}</span><span className="flex-1 truncate">{name}</span>{slugs[i] === 'users' && Boolean(notificationCounts?.pending_users) && <span className="admin-nav-pill">{notificationCounts?.pending_users}</span>}</NavLink>)}</nav>
        <Link className="admin-return" to="/"><ArrowLeft size={16} /> Back to music</Link>
        <div className="admin-account"><Shield size={18} /><div>{user.displayName}<small>Administrator</small></div></div>
      </aside>
      <main className="admin-main">
        <header className="admin-top"><button className="admin-menu" aria-label="Open navigation" onClick={() => setDrawer(true)}><Menu /></button><span>Workspace <ChevronRight size={13} /> <strong>{title}</strong></span><Link to="/admin/notifications" aria-label="Notifications"><span className="relative inline-flex"><Bell size={18} />{Boolean(notificationCounts?.unread) && <span className="absolute -right-3 -top-3 rounded-full bg-accent px-1.5 text-[9px] font-semibold text-white">{notificationCounts?.unread}</span>}</span></Link><span className="admin-avatar">{user.displayName.slice(0, 1)}</span></header>
        <div className="admin-content"><div className="admin-heading"><div><p className="admin-eyebrow">RESO ADMINISTRATION</p><h1>{title}</h1><p>Keep your music and your server in tune.</p></div><span className="admin-badge"><i /> Connected to your server</span></div>
          {working && <div className="admin-notice" role="status">Applying changes…</div>}
          {(section === 'overview' || section === 'health') && <Overview healthOnly={section === 'health'} />}
          {(section === 'analytics' || section === 'overview') && <Analytics compact={section === 'overview'} />}
          {section === 'music' && <Library {...ctx} />}
          {section === 'import' && <Imports {...ctx} />}
          {['queue', 'users', 'playlists', 'logs', 'backups'].includes(section) && <Records section={section} {...ctx} />}
          {section === 'notifications' && <SubscriptionNotifications {...ctx} />}
          {section === 'catalog' && <Catalog {...ctx} />}
          {section === 'storage' && <Storage {...ctx} />}
          {(settingsGroups[section] || section === 'general') && <Settings group={settingsGroups[section]} diagnostics={section === 'general'} {...ctx} />}
          {section === 'maintenance' && <StorageActions {...ctx} />}
          {section === 'security' && <TwoFactor {...ctx} />}
        </div>
        <footer className="admin-footer">Reso control centre <span>Private music. Your server.</span></footer>
      </main>
    </div>
    <PlayerBar /><div className="admin-mobile-player"><MiniPlayer /></div>
    {message && <div className="admin-toast" role="status">{message}<button aria-label="Dismiss" onClick={() => setMessage('')}><X size={16} /></button></div>}
    {confirmation && <div className="admin-modal-wrap"><div className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><Shield size={26} /><h2 id="confirm-title">Confirm this action</h2><p>{confirmation.text}</p><div className="admin-actions"><button autoFocus onClick={() => setConfirmation(undefined)}>Cancel</button><button className="danger" disabled={working} onClick={() => { const task = confirmation.run; setConfirmation(undefined); void run(task) }}>Confirm</button></div></div></div>}
  </div>
}

type Context = { run: (fn: () => Promise<unknown>) => Promise<void>; confirm: (text: string, fn: () => Promise<unknown>) => void; revision: number; superUser: boolean }
function ErrorState({ error }: { error: string }) { return error ? <div role="alert" className="admin-error">{error}</div> : null }
function Loading() { return <div className="admin-skeleton" role="status">Loading server data…</div> }
function Panel({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) { return <section className="admin-panel"><div className="admin-panel-head"><h2>{title}</h2>{aside}</div>{children}</section> }
function Overview({ healthOnly }: { healthOnly: boolean }) {
  const { data, error, busy, updated, refresh } = useLive<{ stats: Row; health: Row; announcement: string }>('/api/admin/overview')
  const featured = ['songs', 'users', 'streamsToday', 'musicBytes']
  return <><div className="admin-toolbar"><span className="admin-muted">{updated ? `Updated ${updated.toLocaleTimeString()}` : 'Connecting…'} · refreshes every 15 seconds</span><button onClick={() => void refresh()} disabled={busy}><RefreshCw size={14} /> Refresh</button></div><ErrorState error={error} />{!data ? <Loading /> : <>
    {data.announcement && <div className="admin-notice">{data.announcement}</div>}
    {!healthOnly && <div className="admin-stat-grid">{featured.map((key, i) => <div className="admin-stat" key={key}><span className="admin-stat-icon">{i === 0 ? <Music2 size={19} /> : i === 1 ? <Shield size={19} /> : i === 2 ? <Activity size={19} /> : <Download size={19} />}</span><p>{label(key)}</p><strong>{key.includes('Bytes') ? formatBytes(data.stats[key]) : str(data.stats[key])}</strong><small>{['Across the entire library', 'Registered accounts', 'Since midnight UTC', 'Audio stored on disk'][i]}</small></div>)}</div>}
    <div className="admin-two"><Panel title="Server pulse" aside={<span className="admin-muted">LIVE</span>}><div className="admin-gauges">{[['cpuPercent', 'CPU utilization'], ['ramPercent', 'RAM utilization']].map(([key, title]) => <div key={key}><span>{title}<strong>{data.health[key] == null ? 'Sampling…' : `${data.health[key]}%`}</strong></span><progress max={100} value={typeof data.health[key] === 'number' ? data.health[key] : 0} /></div>)}<div><span>Storage used<strong>{formatBytes(data.health.diskUsed)} / {formatBytes(data.health.diskTotal)}</strong></span><progress max={Number(data.health.diskTotal) || 0} value={Number(data.health.diskUsed) || 0} /></div></div><div className="admin-health-line"><span>CPU temperature <b>{data.health.temperatureC == null ? 'Sensor unavailable' : `${data.health.temperatureC}°C`}</b></span><span>Download protection <b>{data.health.resourcePaused ? 'Jobs paused' : 'Normal'}</b></span></div></Panel>
    <Panel title="Service status"><div className="admin-services">{[['Backend', data.stats.backend], ['Database', data.stats.database], ['Download worker', data.stats.worker]].map(([key, val]) => <div key={str(key)}><span><i />{str(key)}</span><b>{str(val)}</b></div>)}</div><div className="admin-health-line"><span>Server uptime <b>{Math.floor(Number(data.health.serverUptime) / 3600)} hours</b></span><span>App uptime <b>{Math.floor(Number(data.health.processUptime) / 60)} minutes</b></span></div></Panel></div>
    <Panel title={healthOnly ? 'Resource measurements' : 'Platform at a glance'}><dl className="admin-metrics">{Object.entries(healthOnly ? { ...data.health, musicBytes: data.stats.musicBytes, temporaryBytes: data.stats.temporaryBytes, cacheBytes: data.stats.cacheBytes, activeDownloads: data.stats.activeDownloads, activeConversions: data.stats.activeConversions } : data.stats).filter(([key]) => healthOnly || !featured.includes(key)).map(([key, val]) => <div key={key}><dt>{label(key)}</dt><dd>{key.includes('Bytes') || ['ramTotal', 'ramAvailable', 'swapTotal', 'swapUsed', 'diskTotal', 'diskFree', 'diskUsed'].includes(key) ? formatBytes(val) : key.startsWith('network') ? `${formatBytes(val)}/s` : str(val)}</dd></div>)}</dl></Panel>
  </>}</>
}
function Chart({ values, labels, suffix = '' }: { values: number[]; labels: string[]; suffix?: string }) {
  const maximum = Math.max(...values, 1)
  if (!values.length) return <p className="admin-empty">No activity recorded in this period.</p>
  return <div className="admin-chart" aria-label={`Activity chart, ${values.length} points`} role="img">{values.map((v, i) => <div key={i} className="admin-chart-column"><div className="admin-bar" style={{ height: `${Math.max(2, v / maximum * 100)}%` }} tabIndex={0}><span>{labels[i]}: {v.toLocaleString()}{suffix}</span></div>{(values.length <= 10 || i % Math.ceil(values.length / 7) === 0) && <small>{labels[i].slice(-5)}</small>}</div>)}</div>
}
function Analytics({ compact }: { compact: boolean }) {
  const [days, setDays] = useState(30)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const custom = start && end ? `&start=${new Date(start).getTime() / 1000}&end=${new Date(end).getTime() / 1000 + 86399}` : ''
  const { data, error } = useLive<{ daily: { day: string; streams: number; users: number; seconds: number }[]; songs: { name: string; plays: number }[]; artists: { name: string; plays: number }[]; albums: { name: string; plays: number }[]; bandwidth: { day: string; bytes: number }[]; storage: { timestamp: number; musicBytes: number }[]; jobs: Record<string, number>; hours: { hour: string; streams: number }[]; totalStreams: number; uniqueListeners: number }>(`/api/admin/analytics?days=${days}${custom}`, 60)
  return <><div className="admin-toolbar"><h2>Listening activity</h2><div className="admin-actions"><select aria-label="Analytics period" value={days} onChange={e => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map(d => <option key={d} value={d}>{d === 1 ? 'Today' : `Last ${d} days`}</option>)}</select>{!compact && <><input aria-label="Start date" type="date" value={start} onChange={e => setStart(e.target.value)} /><input aria-label="End date" type="date" value={end} onChange={e => setEnd(e.target.value)} /></>}</div></div><ErrorState error={error} />{!data ? <Loading /> : <>
    <div className="admin-two"><Panel title="Streams" aside={<span className="admin-muted">{data.totalStreams} plays · {data.uniqueListeners} listeners</span>}><Chart values={data.daily.map(d => d.streams)} labels={data.daily.map(d => d.day)} /></Panel><Panel title="Most played songs"><div className="admin-ranking">{data.songs.length ? data.songs.slice(0, 5).map((s, i) => <div key={s.name}><span>{String(i + 1).padStart(2, '0')}</span><b>{s.name}</b><small>{s.plays} plays</small></div>) : <p className="admin-empty">Listening history will appear here.</p>}</div></Panel></div>
    {!compact && <><div className="admin-two"><Panel title="Active listeners"><Chart values={data.daily.map(d => d.users)} labels={data.daily.map(d => d.day)} /></Panel><Panel title="Bandwidth reserved (MB)"><Chart values={data.bandwidth.map(d => Math.round(d.bytes / 1024 ** 2))} labels={data.bandwidth.map(d => d.day)} suffix=" MB" /></Panel></div><div className="admin-two"><Panel title="Storage growth (MB)"><Chart values={data.storage.map(d => Math.round(d.musicBytes / 1024 ** 2))} labels={data.storage.map(d => new Date(d.timestamp * 1000).toISOString().slice(0, 10))} suffix=" MB" /></Panel><Panel title="Download outcomes"><Chart values={Object.values(data.jobs)} labels={Object.keys(data.jobs)} /></Panel></div><div className="admin-two">{(['artists', 'albums'] as const).map(key => <Panel key={key} title={`Most played ${key}`}><div className="admin-ranking">{data[key].map(s => <div key={s.name}><b>{s.name || 'Unspecified'}</b><small>{s.plays} plays</small></div>)}</div></Panel>)}</div><Panel title="Peak listening hours (UTC)"><Chart values={data.hours.map(d => d.streams)} labels={data.hours.map(d => `${d.hour}:00`)} /></Panel></>}
  </>}</>
}
function Settings({ group, diagnostics, run, confirm, revision, superUser }: Context & { group?: string; diagnostics?: boolean }) {
  const { data, error, refresh } = useLive<{ settings: Setting[]; diagnostics: string[] }>('/api/admin/settings', 60)
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [gbInputs, setGbInputs] = useState<Record<string, string>>({})
  useEffect(() => { void refresh() }, [revision, refresh])
  useEffect(() => { setDraft({}); setGbInputs({}) }, [group])

  const formatMeta = (s: Setting) => {
    const unit = settingUnit(s.key)
    if (gbSettings.has(s.key)) {
      const defGb = bytesToGb(s.default)
      const defLabel = defGb === '0' ? 'Unlimited (0)' : `${defGb} ${unit}`
      return `Default: ${defLabel} · Max: ${MAX_GB} ${unit}${s.minimum === 0 ? ' · 0 = unlimited' : ''}`
    }
    if (s.type === 'bool') return `Default: ${s.default ? 'On' : 'Off'}`
    const defVal = typeof s.default === 'number' ? s.default.toLocaleString() : str(s.default)
    const zeroHint = s.minimum === 0 && ['max_tracks', 'daily_imports', 'max_users', 'max_playlists', 'max_playlist_songs', 'max_favourites', 'aggregate_stream_mbps', 'user_stream_kbps'].includes(s.key) ? ' · 0 = unlimited' : ''
    return `Default: ${defVal}${unit ? ` ${unit}` : ''}${zeroHint}`
  }

  const renderSetting = (s: Setting) => {
    const isGb = gbSettings.has(s.key)
    const unit = settingUnit(s.key)
    const currentVal = draft[s.key] ?? s.value
    const gbDisplay = gbInputs[s.key] ?? bytesToGb(currentVal)
    return <div className="admin-setting" key={s.key}>
      <label htmlFor={s.key}>
        <b>{label(s.key)}</b>
        <small>{s.help}</small>
        <span className="admin-setting-meta">{formatMeta(s)}</span>
      </label>
      <div className="admin-setting-controls">
        {s.type === 'bool' ? (
          <input id={s.key} type="checkbox" role="switch" disabled={!superUser} checked={Boolean(currentVal)} onChange={e => setDraft({ ...draft, [s.key]: e.target.checked })} />
        ) : s.choices.length ? (
          <select id={s.key} disabled={!superUser} value={str(currentVal)} onChange={e => setDraft({ ...draft, [s.key]: s.type === 'int' ? Number(e.target.value) : e.target.value })}>
            {s.choices.map(c => <option key={c} value={c}>{c}{s.key === 'audio_bitrate' ? ' kbps' : ''}</option>)}
          </select>
        ) : isGb ? (
          <div className="admin-unit-field">
            <input
              id={s.key}
              disabled={!superUser}
              type="number"
              inputMode="decimal"
              min={s.minimum === 0 ? 0 : 0.001}
              max={MAX_GB}
              step="any"
              value={gbDisplay}
              onChange={e => {
                const raw = e.target.value
                setGbInputs({ ...gbInputs, [s.key]: raw })
                const parsed = Number(raw)
                if (raw !== '' && Number.isFinite(parsed) && parsed >= 0) {
                  setDraft({ ...draft, [s.key]: gbToBytes(parsed, s.minimum, s.maximum) })
                }
              }}
            />
            <span className="admin-unit-tag">{unit}</span>
          </div>
        ) : (
          <div className={unit ? 'admin-unit-field' : 'admin-plain-field'}>
            <input
              id={s.key}
              disabled={!superUser}
              type={s.type === 'int' ? 'number' : 'text'}
              inputMode={s.type === 'int' ? 'numeric' : undefined}
              min={s.minimum}
              max={s.maximum}
              value={str(currentVal)}
              onChange={e => setDraft({ ...draft, [s.key]: s.type === 'int' ? Number(e.target.value) : e.target.value })}
            />
            {unit && <span className="admin-unit-tag">{unit}</span>}
          </div>
        )}
        {byteSetting(s.key) && <small className="admin-setting-badge">{formatBytes(currentVal)}</small>}
        <button
          type="button"
          className="admin-reset-btn"
          disabled={!superUser}
          title={`Reset to default`}
          onClick={() => {
            setDraft({ ...draft, [s.key]: s.default })
            if (isGb) setGbInputs({ ...gbInputs, [s.key]: bytesToGb(s.default) })
          }}
        >Reset</button>
      </div>
    </div>
  }

  const groupSettings = data ? data.settings.filter(s => s.group === group) : []
  const byKey = new Map(groupSettings.map(s => [s.key, s]))
  const groupedBlocks = group === 'Limits & Quotas'
    ? limitSections
        .map(sec => ({ ...sec, items: sec.keys.map(k => byKey.get(k)).filter((x): x is Setting => Boolean(x)) }))
        .filter(sec => sec.items.length > 0)
    : null

  return <><ErrorState error={error} />{!data ? <Loading /> : diagnostics ? <Panel title="Architecture & runtime capabilities"><ul className="admin-diagnostics">{data.diagnostics.map(s => <li key={s}><Check size={16} />{s}</li>)}</ul><p className="admin-empty">Settings are grouped under Limits & Quotas, Streaming Settings, Server Health, Backups, Security, and Maintenance.</p></Panel> : <Panel title={`${group} configuration`} aside={<Settings2 size={17} />}><p className="admin-panel-note">Changes apply immediately without restarting the server. Storage limits use GB (maximum 200 GB). Only validated values are saved.</p><form onSubmit={e => { e.preventDefault(); const task = async () => { await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(draft) }); setDraft({}); setGbInputs({}); await refresh() }; if (group === 'Maintenance') confirm('Apply these maintenance controls? New playback or import requests may be interrupted.', task); else void run(task) }}>{groupedBlocks ? groupedBlocks.map(sec => <div className="admin-setting-section" key={sec.title}><div className="admin-setting-section-head"><h3>{sec.title}</h3><p>{sec.subtitle}</p></div><div className="admin-setting-list">{sec.items.map(renderSetting)}</div></div>) : <div className="admin-setting-list">{groupSettings.map(renderSetting)}</div>}<div className="admin-save"><span>{Object.keys(draft).length} unsaved {Object.keys(draft).length === 1 ? 'change' : 'changes'}</span><button className="primary" disabled={!superUser || !Object.keys(draft).length}>Save changes</button></div></form></Panel>}</>
}
function Imports({ run }: Context) {
  const [urls, setUrls] = useState('')
  return <Panel title="Bring music into your library"><form className="admin-form" onSubmit={e => { e.preventDefault(); void run(async () => { await api('/api/admin/imports', { method: 'POST', body: JSON.stringify({ urls: urls.split(/\s+/).filter(Boolean) }) }); setUrls('') }) }}><label>YouTube video URLs<textarea required rows={7} placeholder="https://www.youtube.com/watch?v=…\nOne URL per line" value={urls} onChange={e => setUrls(e.target.value)} /></label><p className="admin-muted">Up to 50 individual video links. Existing videos are detected before downloading. Jobs run in the background using your configured quotas.</p><div className="admin-actions"><button className="primary"><Download size={16} /> Queue imports</button><Link to="/admin/queue">View download queue →</Link></div></form></Panel>
}
function Pager({ offset, total, setOffset }: { offset: number; total: number; setOffset: (v: number) => void }) { return <div className="admin-pager"><span>{total ? `${offset + 1}–${Math.min(offset + 50, total)} of ${total}` : 'No records'}</span><button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))} aria-label="Previous page"><ChevronLeft size={16} /></button><button disabled={offset + 50 >= total} onClick={() => setOffset(offset + 50)} aria-label="Next page"><ChevronRight size={16} /></button></div> }
function Library({ run, confirm, revision }: Context) {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<Row>()
  useEffect(() => { const id = setTimeout(() => { setSearch(q); setOffset(0) }, 300); return () => clearTimeout(id) }, [q])
  const { data, error, refresh } = useLive<Page>(`/api/admin/tracks?q=${encodeURIComponent(search)}&status=${status}&offset=${offset}`)
  useEffect(() => { void refresh(); setSelected([]) }, [revision, refresh])
  const remove = (ids: string[]) => confirm(`Permanently delete ${ids.length} song(s), their files, and their references in playlists and favourites?`, () => api('/api/admin/tracks/delete', { method: 'POST', body: JSON.stringify({ ids, confirm: 'DELETE' }) }))
  return <><div className="admin-toolbar"><label className="admin-search"><Search size={16} /><input placeholder="Search title, artist, album, genre" value={q} onChange={e => setQ(e.target.value)} /></label><select aria-label="Availability" value={status} onChange={e => { setStatus(e.target.value); setOffset(0) }}><option value="">All statuses</option>{['ready', 'pending', 'failed', 'missing'].map(s => <option key={s}>{s}</option>)}</select><Link className="admin-link-button primary" to="/admin/import">+ Import songs</Link>{selected.length > 0 && <button className="danger" onClick={() => remove(selected)}>Delete {selected.length}</button>}</div><ErrorState error={error} /><Panel title="Music library" aside={<span className="admin-muted">{data?.total ?? '…'} songs</span>}>{!data ? <Loading /> : <><div className="admin-table-wrap"><table><thead><tr><th><input aria-label="Select page" type="checkbox" checked={data.items.length > 0 && data.items.every(r => selected.includes(str(r.id)))} onChange={e => setSelected(e.target.checked ? data.items.map(r => str(r.id)) : [])} /></th><th>Song</th><th>Album / genre</th><th>Audio</th><th>Imported / source</th><th>Plays</th><th>Status</th><th>Actions</th></tr></thead><tbody>{data.items.map(r => <tr key={str(r.id)}><td><input aria-label={`Select ${r.title}`} type="checkbox" checked={selected.includes(str(r.id))} onChange={e => setSelected(e.target.checked ? [...selected, str(r.id)] : selected.filter(id => id !== r.id))} /></td><td><div className="admin-song">{r.artwork_url ? <img src={str(r.artwork_url)} alt="" loading="lazy" /> : <span><Music2 size={18} /></span>}<div><b>{str(r.title)}</b><small>{str(r.artist)}</small></div></div></td><td>{str(r.album) || '—'}<small>{str(r.genre) || 'No genre'}</small></td><td>{formatBytes(r.size)}<small>{Math.round(Number(r.duration))}s · {str(r.format)} · ~{str(r.estimated_bitrate)} kbps</small></td><td>{date(r.created_at)}<small><a href={str(r.source_url)} target="_blank" rel="noreferrer">YouTube ↗</a></small></td><td>{str(r.plays)}</td><td><span className="admin-status">{r.hidden ? 'Hidden' : str(r.status)}</span>{Boolean(r.featured) && <small>Featured</small>}</td><td><div className="admin-row-actions"><button onClick={() => void run(async () => { const { track } = await api<{ track: Track }>(`/api/tracks/${r.id}`); await usePlayer.getState().playTracks([track]) })}>Play</button><button onClick={() => setEditing({ ...r })}>Edit</button><button onClick={() => confirm("Reimport this song? Playback may be unavailable until it finishes.", () => api(`/api/admin/tracks/${r.id}/reimport`, { method: 'POST', body: JSON.stringify({}) }))}>Reimport</button><button onClick={() => remove([str(r.id)])}>Delete</button></div></td></tr>)}</tbody></table>{!data.items.length && <p className="admin-empty">No songs match these filters.</p>}</div><Pager offset={offset} total={data.total} setOffset={setOffset} /></>}</Panel>
    {editing && <div className="admin-modal-wrap"><form className="admin-modal admin-form" onSubmit={e => { e.preventDefault(); const row = editing; void run(async () => { await api(`/api/admin/tracks/${row.id}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(['title', 'artist', 'album', 'genre', 'thumbnail_url', 'hidden', 'featured'].map(k => [k, k === 'hidden' || k === 'featured' ? Boolean(row[k]) : row[k]]))) }); setEditing(undefined) }) }}><h2>Edit song</h2>{['title', 'artist', 'album', 'genre', 'thumbnail_url'].map(k => <label key={k}>{label(k)}<input value={str(editing[k])} maxLength={500} onChange={e => setEditing({ ...editing, [k]: e.target.value })} /></label>)}{['hidden', 'featured'].map(k => <label className="admin-checkbox" key={k}><input type="checkbox" checked={Boolean(editing[k])} onChange={e => setEditing({ ...editing, [k]: e.target.checked })} />{label(k)}</label>)}<div className="admin-actions"><button type="button" onClick={() => setEditing(undefined)}>Cancel</button><button className="primary">Save metadata</button></div></form></div>}</>
}
function Records({ section, run, confirm, revision, superUser }: Context & { section: string }) {
  const [q, setQ] = useState('')
  const [userStatus, setUserStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [editor, setEditor] = useState<Row>()
  const [sessionData, setSessionData] = useState<{ user: Row; data: { items: Row[]; usage: Row[] } }>()
  const [newUser, setNewUser] = useState(false)
  const [invite, setInvite] = useState('')
  const endpoint = ({ queue: 'jobs', users: 'users', playlists: 'playlists', logs: 'logs', notifications: 'notifications', backups: 'backups' } as Record<string, string>)[section]
  const statusParam = section === 'users' && userStatus ? `&status=${encodeURIComponent(userStatus)}` : ''
  const { data, error, refresh } = useLive<Page & { pendingCount?: number }>(`/api/admin/${endpoint}?offset=${offset}&q=${encodeURIComponent(q)}${statusParam}`)
  useEffect(() => { void refresh() }, [revision, refresh])
  const post = (path: string) => api(path, { method: 'POST' })
  const decideUser = (userId: string, action: 'approve' | 'reject') =>
    void run(async () => {
      await post(`/api/admin/users/${userId}/${action}`)
      window.dispatchEvent(new Event('muify-admin-notifications'))
      await refresh()
    })
  const columns: Record<string, string[]> = { queue: ['title', 'artist', 'status', 'progress', 'download_speed', 'eta_seconds', 'attempts', 'error', 'created_at'], users: ['username', 'display_name', 'email', 'role', 'account_status', 'created_at', 'last_activity'], playlists: ['name', 'description', 'user_id', 'created_at'], logs: ['timestamp', 'actor', 'action', 'resource', 'result', 'details'], notifications: ['timestamp', 'level', 'message', 'state'], backups: ['created_at', 'size', 'status', 'sha256', 'error'] }
  const actions = (row: Row) => <div className="admin-row-actions">
    {section === 'queue' && <><progress value={Number(row.progress)} max={100} />{['queued', 'downloading', 'processing'].includes(str(row.status)) && <button onClick={() => confirm('Cancel this background download?', () => post(`/api/admin/jobs/${row.id}/cancel`))}>Cancel</button>}{['failed', 'cancelled'].includes(str(row.status)) && <button onClick={() => void run(() => post(`/api/admin/jobs/${row.id}/retry`))}>Retry</button>}{row.status === 'queued' && <button onClick={() => void run(() => post(`/api/admin/jobs/${row.id}/prioritize`))}>Prioritize</button>}</>}
    {section === 'users' && <>
      {(row.account_status === 'pending' || row.account_status === 'rejected') && (
        <button className="primary" disabled={!superUser} onClick={() => decideUser(str(row.id), 'approve')}>Approve</button>
      )}
      {row.account_status === 'pending' && (
        <button className="danger" disabled={!superUser} onClick={() => confirm(`Reject registration for @${row.username}? They will stay blocked from listening until approved.`, async () => { await post(`/api/admin/users/${row.id}/reject`); window.dispatchEvent(new Event('muify-admin-notifications')) })}>Reject</button>
      )}
      <button disabled={!superUser} onClick={() => setEditor({ ...row, quotas: str(row.quotas) })}>Edit</button>
      <button onClick={() => void run(async () => { const data = await api<{ items: Row[]; usage: Row[] }>(`/api/admin/users/${row.id}/sessions`); setSessionData({ user: row, data }) })}>Sessions & usage</button>
      <button disabled={!superUser} onClick={() => confirm(`Delete ${row.username} and all of their playlists, favourites, and account records? Music files remain stored.`, () => api(`/api/admin/users/${row.id}?confirm=${encodeURIComponent(str(row.username))}`, { method: 'DELETE' }))}>Delete</button>
    </>}
    {section === 'playlists' && <button onClick={() => confirm(`Delete playlist “${row.name}”?`, () => api(`/api/admin/playlists/${row.id}?confirm=DELETE`, { method: 'DELETE' }))}>Delete</button>}
    {section === 'notifications' && ['read', 'resolved'].filter(s => row.state !== s).map(state => <button key={state} onClick={() => void run(() => api(`/api/admin/notifications/${row.id}`, { method: 'PATCH', body: JSON.stringify({ state }) }))}>Mark {state}</button>)}
    {section === 'backups' && row.status === 'ready' && <><a href={`/api/admin/backups/${row.id}/download`}>Download</a><button disabled={!superUser} onClick={() => void run(async () => { const r = await post(`/api/admin/backups/${row.id}/verify`) as { valid: boolean }; if (!r.valid) throw new Error('Backup integrity verification failed.') })}>Verify integrity</button></>}
  </div>
  return <><div className="admin-toolbar">{['users', 'logs'].includes(section) && <label className="admin-search"><Search size={16} /><input value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} placeholder={`Search ${section}`} /></label>}{section === 'users' && <><button className="primary" disabled={!superUser} onClick={() => setNewUser(true)}>Create account</button><button disabled={!superUser} onClick={() => void run(async () => { const r = await post('/api/admin/invitations') as { code: string }; setInvite(r.code) })}>Generate invitation</button></>}{section === 'backups' && <button className="primary" disabled={!superUser} onClick={() => void run(() => post('/api/admin/backups'))}>Create database backup</button>}<button onClick={() => void refresh()}><RefreshCw size={14} /> Refresh</button></div><ErrorState error={error} />{invite && <div className="admin-notice">Single-use invitation, valid 7 days: <code>{invite}</code><button onClick={() => setInvite('')}>Dismiss</button></div>}
    {section === 'users' && <PendingApprovals run={run} confirm={confirm} revision={revision} superUser={superUser} />}
    {section === 'users' && <SignupControls run={run} confirm={confirm} revision={revision} superUser={superUser} />}
    {section === 'users' && <div className="admin-filter-bar" role="group" aria-label="Filter accounts by status">{[['', 'All'], ['pending', `Pending${data?.pendingCount ? ` (${data.pendingCount})` : ''}`], ['active', 'Active'], ['rejected', 'Rejected'], ['disabled', 'Disabled']].map(([val, text]) => <button key={val || 'all'} type="button" className={userStatus === val ? 'primary' : ''} onClick={() => { setUserStatus(val); setOffset(0) }}>{text}</button>)}</div>}
    <Panel title={sections[slugs.indexOf(section)]}>{!data ? <Loading /> : <><div className="admin-table-wrap"><table><thead><tr>{columns[section].map(c => <th key={c}>{label(c)}</th>)}{section !== 'logs' && <th>Actions</th>}</tr></thead><tbody>{data.items.map(row => <tr key={str(row.id)}>{columns[section].map(c => <td key={c}>{c === 'account_status' ? <span className={`admin-status admin-status-${str(row[c])}`}>{str(row[c])}</span> : c === 'email' ? (str(row[c]) || '—') : c.endsWith('_at') || ['timestamp', 'last_activity'].includes(c) ? date(row[c]) : c === 'size' ? formatBytes(row[c]) : c === 'progress' ? `${row[c]}%` : c === 'download_speed' ? `${formatBytes(row[c])}/s` : c === 'eta_seconds' ? (Number(row[c]) > 0 ? `${Math.ceil(Number(row[c]))}s` : '—') : str(row[c])}</td>)}{section !== 'logs' && <td>{actions(row)}</td>}</tr>)}</tbody></table>{!data.items.length && <p className="admin-empty">No records yet.</p>}</div><Pager offset={offset} total={data.total} setOffset={setOffset} /></>}</Panel>
    {section === 'users' && <Invitations run={run} confirm={confirm} revision={revision} superUser={superUser} onCreated={setInvite} />}
    {newUser && <div className="admin-modal-wrap"><form className="admin-modal admin-form" onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); void run(async () => { await api('/api/admin/users', { method: 'POST', body: JSON.stringify(Object.fromEntries(form)) }); setNewUser(false) }) }}><h2>Create account</h2><label>Username<input name="username" pattern="[a-z0-9_]{3,24}" required /></label><label>Password<input name="password" type="password" minLength={12} maxLength={200} required autoComplete="new-password" /></label><div className="admin-actions"><button type="button" onClick={() => setNewUser(false)}>Cancel</button><button className="primary">Create account</button></div></form></div>}
    {editor && <div className="admin-modal-wrap"><form className="admin-modal admin-form" onSubmit={e => { e.preventDefault(); void run(async () => { await api(`/api/admin/users/${editor.id}`, { method: 'PATCH', body: JSON.stringify({ role: editor.role, account_status: editor.account_status, suspended_until: Number(editor.suspended_until), quotas: JSON.parse(str(editor.quotas)) }) }); window.dispatchEvent(new Event('muify-admin-notifications')); setEditor(undefined) }) }}><h2>Manage {str(editor.username)}</h2><label>Role<select value={str(editor.role)} onChange={e => setEditor({ ...editor, role: e.target.value })}>{['user', 'admin'].map(v => <option key={v}>{v}</option>)}</select></label><label>Account status<select value={str(editor.account_status)} onChange={e => setEditor({ ...editor, account_status: e.target.value })}>{['active', 'pending', 'rejected', 'disabled', 'suspended', 'banned'].map(v => <option key={v}>{v}</option>)}</select></label><label>Suspension ends (UTC)<input type="datetime-local" value={Number(editor.suspended_until) > 0 ? new Date(Number(editor.suspended_until) * 1000).toISOString().slice(0, 16) : ''} onChange={e => setEditor({ ...editor, suspended_until: e.target.value ? new Date(e.target.value + 'Z').getTime() / 1000 : 0 })} /></label><label>Individual quotas (JSON)<textarea rows={5} value={str(editor.quotas)} onChange={e => setEditor({ ...editor, quotas: e.target.value })} /></label><p className="admin-muted">Supported keys: daily_imports, daily_stream_bytes, monthly_stream_bytes, streams_per_user, max_playlists, max_playlist_songs, max_favourites. Omit a key to inherit the platform value; zero means unlimited except streams_per_user.</p><p className="admin-muted">Approving a pending account keeps their session active; disabling or role changes revoke all sessions.</p><div className="admin-actions"><button type="button" onClick={() => setEditor(undefined)}>Cancel</button><button className="primary">Save account</button></div></form></div>}
    {sessionData && <div className="admin-modal-wrap"><div className="admin-modal"><h2>{str(sessionData.user.username)} · Sessions & usage</h2><div className="admin-actions"><button onClick={() => setSessionData(undefined)}>Close</button><button disabled={!superUser} onClick={() => confirm('Force this account to sign in again on every device?', async () => { await api(`/api/admin/users/${sessionData.user.id}/sessions`, { method: 'DELETE' }); setSessionData(undefined) })}>Force logout all devices</button></div>{sessionData.data.items.map(row => <div className="admin-session" key={str(row.id)}><span>Created {date(row.created_at)}<small>Expires {date(row.expires_at)}</small></span><button disabled={!superUser} onClick={() => void run(async () => { await api(`/api/admin/users/${sessionData.user.id}/sessions?session_id=${row.id}`, { method: 'DELETE' }); setSessionData({ ...sessionData, data: { ...sessionData.data, items: sessionData.data.items.filter(r => r.id !== row.id) } }) })}>Revoke</button></div>)}<h3>Bandwidth reservations · last 31 days</h3>{sessionData.data.usage.map(row => <div className="admin-session" key={str(row.day)}>{str(row.day)}<span>{formatBytes(row.bytes_sent)}</span></div>)}</div></div>}
  </>
}
function PendingApprovals({ run, confirm, revision, superUser }: Context) {
  const { data, refresh } = useLive<Page>('/api/admin/users?status=pending&limit=50', 15)
  useEffect(() => { void refresh() }, [revision, refresh])
  if (!data || !data.items.length) return null
  const approve = (row: Row) => void run(async () => {
    await api(`/api/admin/users/${row.id}/approve`, { method: 'POST' })
    window.dispatchEvent(new Event('muify-admin-notifications'))
    await refresh()
  })
  const reject = (row: Row) => confirm(
    `Reject @${row.username}'s registration? They will remain blocked until approved.`,
    async () => {
      await api(`/api/admin/users/${row.id}/reject`, { method: 'POST' })
      window.dispatchEvent(new Event('muify-admin-notifications'))
      await refresh()
    },
  )
  return <Panel title="Pending approval requests" aside={<span className="admin-status admin-status-pending">{data.total} awaiting review</span>}>
    <div className="admin-approval-list">
      {data.items.map(row => (
        <div className="admin-approval-row" key={str(row.id)}>
          <div className="min-w-0 flex-1">
            <b>{str(row.display_name)} <span className="admin-muted">@{str(row.username)}</span></b>
            <small>{str(row.email) || 'No email provided'} · Requested {date(row.created_at)}</small>
          </div>
          <div className="admin-row-actions">
            <button className="primary" disabled={!superUser} onClick={() => approve(row)}>Approve</button>
            <button className="danger" disabled={!superUser} onClick={() => reject(row)}>Reject</button>
          </div>
        </div>
      ))}
    </div>
  </Panel>
}
function SignupControls({ run, revision, superUser }: Context) {
  const { data, refresh } = useLive<{ settings: Setting[] }>('/api/admin/settings', 60)
  useEffect(() => { void refresh() }, [revision, refresh])
  const reg = data?.settings.find(s => s.key === 'registration_enabled')
  const approval = data?.settings.find(s => s.key === 'require_admin_approval')
  const inv = data?.settings.find(s => s.key === 'invitation_only')
  const toggle = (key: string, next: boolean) => void run(async () => {
    await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ [key]: next }) })
    await refresh()
  })
  return <Panel title="Sign-up & approval access">
    <div className="admin-setting-list">
      <div className="admin-setting">
        <label><b>Require administrator approval for new users</b><small>Every new account stays on the Awaiting Admin Approval page until you approve it here.</small></label>
        <div className="admin-setting-controls">
          <input type="checkbox" role="switch" disabled={!superUser || !approval} checked={Boolean(approval?.value ?? true)} onChange={e => toggle('require_admin_approval', e.target.checked)} />
        </div>
      </div>
      <div className="admin-setting">
        <label><b>Allow new sign-ups</b><small>When turned off, new users cannot create accounts on web or Android.</small></label>
        <div className="admin-setting-controls">
          <input type="checkbox" role="switch" disabled={!superUser || !reg} checked={Boolean(reg?.value ?? true)} onChange={e => toggle('registration_enabled', e.target.checked)} />
        </div>
      </div>
      <div className="admin-setting">
        <label><b>Require invitation code</b><small>When enabled, the invitation code box appears on the sign-up screen and a valid code is required.</small></label>
        <div className="admin-setting-controls">
          <input type="checkbox" role="switch" disabled={!superUser || !inv} checked={Boolean(inv?.value ?? false)} onChange={e => toggle('invitation_only', e.target.checked)} />
        </div>
      </div>
    </div>
  </Panel>
}
function Invitations({ run, confirm, revision, superUser, onCreated }: Context & { onCreated: (code: string) => void }) {
  const { data, refresh } = useLive<Page>('/api/admin/invitations', 60)
  const [customCode, setCustomCode] = useState('')
  useEffect(() => { void refresh() }, [revision, refresh])
  return <Panel title="Invitation codes">
    <form className="admin-toolbar" style={{ padding: '0 20px' }} onSubmit={e => {
      e.preventDefault()
      const code = customCode.trim()
      void run(async () => {
        const r = await api<{ code: string }>('/api/admin/invitations', { method: 'POST', body: JSON.stringify(code ? { code } : {}) })
        setCustomCode('')
        onCreated(r.code)
        await refresh()
      })
    }}>
      <input value={customCode} onChange={e => setCustomCode(e.target.value)} placeholder="Custom code (optional, 4–64 chars)" maxLength={64} style={{ flex: '1 1 220px' }} />
      <button className="primary" type="submit" disabled={!superUser}>{customCode.trim() ? 'Add invitation code' : 'Generate random code'}</button>
    </form>
    <div className="admin-ranking">{data?.items.length ? data.items.map(row => <div key={str(row.digest)}><span>Created {date(row.created_at)}</span><b>{row.revoked ? 'Revoked' : row.used_at ? 'Used' : Number(row.expires_at) < Date.now() / 1000 ? 'Expired' : 'Available'}</b><button disabled={!superUser || Boolean(row.revoked) || Boolean(row.used_at)} onClick={() => confirm('Revoke this invitation?', () => api(`/api/admin/invitations/${row.digest}`, { method: 'DELETE' }))}>Revoke</button></div>) : <p className="admin-empty">No invitation codes created yet.</p>}</div>
  </Panel>
}
function Catalog({ run, revision }: Context) {
  const { data, error, refresh } = useLive<{ artists: Row[]; albums: Row[] }>('/api/admin/catalog', 60)
  const [editing, setEditing] = useState<{ kind: string; old: string; name: string }>()
  useEffect(() => { void refresh() }, [revision, refresh])
  return <><ErrorState error={error} />{!data ? <Loading /> : <div className="admin-two">{(['artists', 'albums'] as const).map(key => <Panel key={key} title={label(key)}><div className="admin-ranking">{data[key].map(row => <div key={str(row.name)}><b>{str(row.name)}</b><small>{str(row.songs)} songs</small><button onClick={() => setEditing({ kind: key === 'artists' ? 'artist' : 'album', old: str(row.name), name: str(row.name) })}>Rename</button></div>)}</div></Panel>)}</div>}{editing && <div className="admin-modal-wrap"><form className="admin-modal admin-form" onSubmit={e => { e.preventDefault(); void run(async () => { await api('/api/admin/catalog/rename', { method: 'POST', body: JSON.stringify(editing) }); setEditing(undefined) }) }}><h2>Rename {editing.kind}</h2><label>Name<input required maxLength={300} value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></label><p>This updates the metadata of every matching song.</p><div className="admin-actions"><button type="button" onClick={() => setEditing(undefined)}>Cancel</button><button className="primary">Save name</button></div></form></div>}</>
}
function StorageActions({ run, confirm }: Context) {
  const [result, setResult] = useState('')
  return <Panel title="Storage & database tools"><div className="admin-tool-grid">{[['integrity', 'Check database integrity'], ['optimize', 'Optimize query planner'], ['cleanup-temporary', 'Clear expired temporary files'], ['cleanup-cache', 'Clear expired metadata cache']].map(([key, title]) => <button key={key} onClick={() => confirm(`${title}? Only expired, inactive temporary files and caches are eligible for cleanup.`, async () => { const r = await api<{ result: unknown }>(`/api/admin/storage/${key}`, { method: 'POST', body: JSON.stringify({ confirm: 'CONFIRM' }) }); setResult(`${title}: ${JSON.stringify(r.result)}`) })}>{title}<ChevronRight size={15} /></button>)}</div>{result && <p className="admin-notice" role="status">{result}</p>}</Panel>
}
function Storage(ctx: Context) {
  const { data, error } = useLive<{ musicBytes: number; temporaryBytes: number; artworkBytes: number; missing: Row[]; orphans: Row[]; duplicates: Row[]; note: string }>('/api/admin/storage', 60)
  return <><ErrorState error={error} />{!data ? <Loading /> : <><div className="admin-stat-grid">{['musicBytes', 'temporaryBytes', 'artworkBytes'].map(k => <div className="admin-stat" key={k}><p>{label(k)}</p><strong>{formatBytes(data[k as keyof typeof data])}</strong></div>)}</div>{(['missing', 'orphans', 'duplicates'] as const).map(k => <Panel key={k} title={label(k)}><div className="admin-ranking">{data[k].length ? data[k].map((r, i) => <div key={i}><b>{str(r.title || r.name)}</b><small>{r.artist ? str(r.artist) : r.bytes ? formatBytes(r.bytes) : r.id ? str(r.id) : ''}{r.count ? ` · ${r.count} copies` : ''}</small></div>) : <p className="admin-empty">No {k} found.</p>}</div></Panel>)}<p className="admin-muted">{data.note}</p></>}<AudioScan {...ctx} /><StorageActions {...ctx} /></>
}

function TwoFactor({ run, revision }: Context) {
  const { data, refresh } = useLive<{ enabled: boolean }>('/api/admin/security/totp', 60)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [secret, setSecret] = useState('')
  useEffect(() => { void refresh() }, [revision, refresh])
  const action = async (name: string) => {
    const result = await api<{ secret?: string }>(`/api/admin/security/totp/${name}`, { method: 'POST', body: JSON.stringify({ password, code }) })
    if (result.secret) setSecret(result.secret)
    else { setSecret(''); setCode(''); setPassword(''); await refresh() }
  }
  return <Panel title="Your two-factor authentication"><div className="admin-form"><p className="admin-muted">Status: {data?.enabled ? 'Enabled' : 'Not enabled'}. Use a TOTP authenticator app. If your authenticator is lost, recovery requires the local administrator command.</p><label>Current password<input type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)} /></label>{secret && <div className="admin-notice">Enter this setup key in your authenticator under Reso. This enrollment expires in 10 minutes.<br /><code>{secret}</code></div>}{(secret || data?.enabled) && <label>Authenticator code<input value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} onChange={e => setCode(e.target.value)} /></label>}<div className="admin-actions">{data?.enabled ? <button onClick={() => void run(() => action('disable'))}>Disable two-factor authentication</button> : secret ? <button className="primary" onClick={() => void run(() => action('enable'))}>Verify & enable</button> : <button className="primary" onClick={() => void run(() => action('setup'))}>Set up two-factor authentication</button>}</div></div></Panel>
}

function AudioScan({ run, revision }: Context) {
  const { data, refresh, error } = useLive<Page>('/api/admin/storage-scans', 15)
  useEffect(() => { void refresh() }, [refresh, revision])
  return <Panel title="Audio file checks" aside={<button onClick={() => void run(() => api('/api/admin/storage-scans', { method: 'POST' }))}>Scan audio files</button>}><p className="admin-panel-note">Runs serially in the background. Checks missing and empty files and validates audio containers using ffprobe. This is not a complete decode of every audio frame.</p><ErrorState error={error} /><div className="admin-ranking">{data?.items.map(row => <div key={str(row.id)} style={{ alignItems: 'flex-start', flexDirection: 'column' }}><b>{date(row.created_at)} · {str(row.status)} · {str(row.checked)}/{str(row.total)} files</b><progress max={Number(row.total) || 1} value={Number(row.checked)} />{(JSON.parse(str(row.output)) as Row[]).map(issue => <span key={str(issue.id)}>{str(issue.title)}: {str(issue.issue)}</span>)}</div>)}</div></Panel>
}
