import { useEffect, useState } from 'react'
import { api, noteServerAvailable, noteServerUnavailable } from '../api'
import { musicAccess } from '../premium'
import { useSession } from '../session'
import { shouldAskForUpdateNotices } from '../notifyChoice'
import { pageRevision, reloadApp } from '../version'

const NOTICE = 'muify-notify-choice'
const SEEN = 'muify-update-notified'

function launchUrl() {
  const url = new URL('/', window.location.origin)
  url.searchParams.set('app', 'muify')
  return url.href
}

async function showNotice(revision: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  if (localStorage.getItem(SEEN) === revision) return
  localStorage.setItem(SEEN, revision)
  const registration = await navigator.serviceWorker?.ready
  if (!registration) return
  await registration.showNotification('Reso updated', {
    body: 'Tap to open the latest version.',
    tag: 'muify-update',
    icon: '/icons/icon-192.png',
    data: { app: 'muify', url: launchUrl() },
  })
}

function keyBytes(value: string) {
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

async function subscribe() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  const { publicKey } = await api<{ publicKey: string }>('/api/push/key')
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  })
  await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(subscription.toJSON()) })
}

export function UpdateBar() {
  const user = useSession((state) => state.user)
  const [ready, setReady] = useState(false)
  const [ask, setAsk] = useState(false)

  useEffect(() => {
    const mine = pageRevision()
    let announced = false
    const accept = (revision: string) => {
      if (!mine || !revision || revision === mine || announced) return
      announced = true
      setReady(true)
      if (document.hidden) void showNotice(revision)
    }
    let source: EventSource | null = null
    let timer = 0
    const connect = () => {
      source = new EventSource('/api/updates')
      source.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as { revision?: string }
          if (payload.revision) {
            noteServerAvailable()
            accept(payload.revision)
          }
        } catch {
          /* Ignore a malformed update frame. */
        }
      }
      source.onerror = () => {
        noteServerUnavailable()
        source?.close()
        timer = window.setTimeout(connect, 3000)
      }
    }
    connect()
    const poll = window.setInterval(() => {
      void api<{ revision?: string }>('/api/version', { cache: 'no-store' })
        .then((payload) => {
          if (payload.revision) {
            noteServerAvailable()
            accept(payload.revision)
          }
        })
        .catch(() => undefined)
    }, 8000)
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'muify-update') window.location.reload()
      if (event.data?.type === 'muify-revision') accept(String(event.data.revision || ''))
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      source?.close()
      window.clearTimeout(timer)
      window.clearInterval(poll)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [])

  useEffect(() => {
    if (!user || !musicAccess(user) || !('Notification' in window)) {
      setAsk(false)
      return
    }
    const choice = localStorage.getItem(NOTICE)
    if (Notification.permission === 'granted') {
      localStorage.setItem(NOTICE, 'granted')
      setAsk(false)
      void subscribe().catch(() => undefined)
      return
    }
    setAsk(shouldAskForUpdateNotices(Notification.permission, choice))
  }, [user])

  async function allow() {
    const permission = await Notification.requestPermission()
    localStorage.setItem(NOTICE, permission === 'granted' ? 'granted' : 'later')
    setAsk(false)
    if (permission === 'granted') await subscribe().catch(() => undefined)
  }

  if (ready) {
    return (
      <div className="update-banner fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-white/10 bg-side px-4 py-3 shadow-lift">
        <p className="min-w-0 flex-1 text-sm">A new Reso version is ready.</p>
        <button type="button" className="h-10 shrink-0 rounded-full bg-accent px-4 text-sm font-semibold text-white" onClick={reloadApp}>Update</button>
      </div>
    )
  }
  if (!ask) return null
  return (
    <div className="update-banner fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 mx-auto max-w-md rounded-2xl border border-white/10 bg-side px-4 py-3 shadow-lift sm:left-auto sm:right-4 sm:mx-0 sm:w-96">
      <p className="text-sm">Get a notification on this device when Reso updates.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" className="h-10 rounded-2xl bg-white/5 text-sm" onClick={() => { localStorage.setItem(NOTICE, 'later'); setAsk(false) }}>Not now</button>
        <button type="button" className="h-10 rounded-2xl bg-accent text-sm font-semibold text-white" onClick={() => void allow()}>Allow</button>
      </div>
    </div>
  )
}
