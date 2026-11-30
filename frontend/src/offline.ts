import type { Track } from './types'
import { api } from './api'

const CACHE = 'muify-device-v1'
const META = 'muify-device-tracks'

export type SavedTrack = Track & { savedAt: number }

// savedTracks: frontend state, API, or UI behavior for this part of Muify.
export function savedTracks(): SavedTrack[] {
  try {
    const raw = localStorage.getItem(META)
    // parsed: frontend state, API, or UI behavior for this part of Muify.
    const parsed = raw ? JSON.parse(raw) as Record<string, SavedTrack> : {}
    return Object.values(parsed).sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

// write: frontend state, API, or UI behavior for this part of Muify.
function write(tracks: SavedTrack[]) {
  // map: frontend state, API, or UI behavior for this part of Muify.
  const map: Record<string, SavedTrack> = {}
  for (const track of tracks) map[track.id] = track
  localStorage.setItem(META, JSON.stringify(map))
}

// isSavedOnDevice: frontend state, API, or UI behavior for this part of Muify.
export function isSavedOnDevice(trackId: string) {
  return savedTracks().some((item) => item.id === trackId)
}

// saveOnDevice: frontend state, API, or UI behavior for this part of Muify.
export async function saveOnDevice(track: Track): Promise<void> {
  // settings: frontend state, API, or UI behavior for this part of Muify.
  const settings = await api<{ offline_enabled: boolean }>('/api/playback-settings')
  if (!settings.offline_enabled) throw new Error('Offline saves are disabled by the administrator.')
  if (!track.id) throw new Error('This song is not ready to save on the device.')
  const source = track.streamUrl && !track.streamUrl.startsWith('blob:') ? track.streamUrl : ''
  if (!source && !isSavedOnDevice(track.id)) throw new Error('This song is not ready to save on the device.')
  if (source) {
    // response: frontend state, API, or UI behavior for this part of Muify.
    const response = await fetch(source, { credentials: 'include', cache: 'no-store', headers: { 'X-Muify-Offline': '1' } })
    if (!response.ok) throw new Error('Could not save this song on the device.')
    const blob = await response.blob()
    if (!blob.size) throw new Error('Could not save this song on the device.')
    const cache = await caches.open(CACHE)
    await cache.put(new Request(`/device-audio/${track.id}`), new Response(blob, {
      headers: { 'Content-Type': blob.type || track.mime || 'audio/mp4' },
    }))
  }
  // next: frontend state, API, or UI behavior for this part of Muify.
  const next = savedTracks().filter((item) => item.id !== track.id)
  next.unshift({ ...track, savedAt: Date.now() })
  write(next)
}

// removeFromDevice: frontend state, API, or UI behavior for this part of Muify.
export async function removeFromDevice(trackId: string): Promise<void> {
  const cache = await caches.open(CACHE)
  await cache.delete(`/device-audio/${trackId}`)
  write(savedTracks().filter((item) => item.id !== trackId))
}

// deviceAudioUrl: frontend state, API, or UI behavior for this part of Muify.
export async function deviceAudioUrl(trackId: string): Promise<string | null> {
  if (!('caches' in window)) return null
  const cache = await caches.open(CACHE)
  // match: frontend state, API, or UI behavior for this part of Muify.
  const match = await cache.match(`/device-audio/${trackId}`)
  if (!match) return null
  const blob = await match.blob()
  return URL.createObjectURL(blob)
}
