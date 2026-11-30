import { AlertCircle, Clock, Download, List, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '../api'
import { removeFromDevice, savedTracks, type SavedTrack } from '../offline'
import { usePlayer } from '../player'
import type { Job } from '../types'

const tabs = [
  { id: 'All', label: 'All', icon: List },
  { id: 'Queued', label: 'Queued', icon: Clock },
  { id: 'Downloading', label: 'Downloading', icon: Download },
  { id: 'Failed', label: 'Failed', icon: AlertCircle },
  { id: 'On this device', label: 'On device', icon: Smartphone },
]

export function DownloadsPage() {
  const visible = useLocation().pathname === '/downloads'
  const [jobs, setJobs] = useState<Job[]>([])
  const [tab, setTab] = useState('All')
  const [device, setDevice] = useState<SavedTrack[]>(savedTracks())
  const [error, setError] = useState('')
  const [workerMessage, setWorkerMessage] = useState('')
  const [ready, setReady] = useState(false)

  async function refresh() {
    const data = await api<{ jobs: Job[]; worker?: { state: string; message: string } }>('/api/downloads')
    setJobs(data.jobs.filter((job) => job.status !== 'ready'))
    setDevice(savedTracks())
    setWorkerMessage(data.worker?.message || '')
    setError('')
    setReady(true)
  }

  useEffect(() => {
    if (!visible) return
    let cancel = false
    void refresh().catch((reason) => {
      if (cancel) return
      setReady(true)
      setError(reason instanceof Error ? reason.message : 'Could not load downloads.')
    })
    const timer = window.setInterval(() => {
      if (document.hidden) return
      void refresh().catch(() => undefined)
    }, 2000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [visible])

  const filtered = jobs.filter((job) => {
    if (tab === 'Queued') return job.status === 'queued'
    if (tab === 'Downloading') return job.status === 'downloading' || job.status === 'processing'
    if (tab === 'Failed') return job.status === 'failed' || job.status === 'cancelled'
    return true
  })

  if (!ready && !error) return <div className="h-64 animate-pulse rounded-3xl bg-card/70" />

  return (
    <div className="min-w-0 max-w-full space-y-4">
      <div>
        <h1 className="text-3xl font-semibold">Downloads</h1>
        <p className="text-sm text-mist">Songs already on the server play from there and buffer as they stream. This list is only what the server is still fetching.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tabs.map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-3 text-sm font-medium ${active ? 'bg-accent text-[#2A1208]' : 'bg-white/5 text-mist'}`}
              onClick={() => setTab(item.id)}
            >
              <Icon size={16} className="shrink-0" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
      {workerMessage && jobs.some(job => ['queued', 'downloading', 'processing'].includes(job.status)) && <p role="status" className="rounded-2xl border border-gold/20 bg-card p-4 text-sm text-gold">{workerMessage}</p>}
      {error && <p className="text-sm text-gold">{error}</p>}
      {tab === 'On this device' ? (
        device.length ? device.map((track) => (
          <div key={track.id} className="flex items-center gap-3 rounded-2xl bg-card px-3 py-3">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void usePlayer.getState().playTracks([track], 0)}>
              <span className="block truncate font-medium">{track.title}</span>
              <span className="block truncate text-sm text-mist">{track.artist}</span>
            </button>
            <button type="button" className="min-h-11 shrink-0 rounded-full px-3 text-sm text-mist" onClick={() => void removeFromDevice(track.id).then(() => setDevice(savedTracks()))}>Remove</button>
          </div>
        )) : <p className="text-sm text-mist">This phone only keeps a song if you choose Save on this device in the player.</p>
      ) : (
        filtered.map((job) => (
          <article key={job.id} className="rounded-2xl bg-card px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-medium">{job.title}</h2>
                <p className="truncate text-sm text-mist">{job.artist} · {label(job.status)}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                {(job.status === 'queued' || job.status === 'downloading' || job.status === 'processing') && (
                  <button type="button" className="min-h-11 rounded-full bg-white/5 px-3 text-sm" onClick={() => void api(`/api/downloads/${job.id}`, { method: 'DELETE' }).then(refresh)}>Cancel</button>
                )}
                {(job.status === 'failed' || job.status === 'cancelled') && (
                  <button type="button" className="min-h-11 rounded-full bg-accent px-3 text-sm font-semibold text-[#2A1208]" onClick={() => void api(`/api/downloads/${job.id}/retry`, { method: 'POST' }).then(refresh)}>Retry</button>
                )}
              </div>
            </div>
            {job.status !== 'failed' && job.status !== 'cancelled' && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-lavender/40">
                <div className="h-full bg-accent" style={{ width: `${job.progress}%` }} />
              </div>
            )}
            {job.error && <p className="mt-2 text-sm text-gold">{job.error}</p>}
          </article>
        ))
      )}
      {tab !== 'On this device' && filtered.length === 0 && <p className="text-sm text-mist">Nothing is waiting. Press play and the song streams from the server.</p>}
    </div>
  )
}

function label(status: string) {
  if (status === 'downloading' || status === 'processing') return 'Saving on the server'
  if (status === 'queued') return 'Waiting'
  if (status === 'failed') return 'Failed'
  if (status === 'cancelled') return 'Cancelled'
  return status.slice(0, 1).toUpperCase() + status.slice(1)
}
