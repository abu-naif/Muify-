import { create } from 'zustand'
import { api } from './api'
import { setJamBridge } from './jamBridge'
import { usePlayer } from './player'
import type { Track } from './types'

export type JamParticipant = {
  id: string
  username: string
  displayName: string
  isHost: boolean
  client: 'web' | 'android' | string
}

export type JamTrack = Track & {
  addedBy?: string
}

export type JamRoom = {
  code: string
  hostId: string
  hostName: string
  isHost: boolean
  guestsCanControl: boolean
  canControl: boolean
  queue: JamTrack[]
  index: number
  isPlaying: boolean
  positionMs: number
  updatedAtMs: number
  version: number
  participants: JamParticipant[]
  participantCount: number
}

type JamState = {
  room: JamRoom | null
  connected: boolean
  busy: boolean
  error: string
  notice: string
  startJam: () => Promise<JamRoom | null>
  joinJam: (rawCode: string) => Promise<JamRoom | null>
  leaveJam: () => Promise<void>
  endJam: () => Promise<void>
  addTrack: (track: Track) => void
  removeTrack: (index: number) => void
  selectTrack: (index: number) => void
  toggleGuestControl: () => void
  sendCommand: (payload: Record<string, unknown>) => boolean
  clearMessages: () => void
}

let socket: WebSocket | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let clockOffsetMs = 0
let hasClockSample = false
let lastSyncSentAt = 0
let applyingRemote = false
let lastAppliedVersion = 0
let intentionalClose = false
let sessionGeneration = 0

function wsUrl(code: string) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/api/jam/${encodeURIComponent(code)}/ws?client=web`
}

function clearTimers() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

function closeSocket(sendLeave = false) {
  intentionalClose = true
  clearTimers()
  if (socket) {
    const ws = socket
    socket = null
    if (sendLeave && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'leave' }))
      } catch {
        // ignore
      }
    }
    ws.onopen = null
    ws.onmessage = null
    ws.onclose = null
    ws.onerror = null
    try {
      ws.close(1000)
    } catch {
      // ignore
    }
  }
}

function updateClockOffset(serverTimeMs: number) {
  if (!(serverTimeMs > 0)) return
  const now = Date.now()
  let sample = serverTimeMs - now
  if (lastSyncSentAt > 0) {
    const rtt = now - lastSyncSentAt
    lastSyncSentAt = 0
    if (rtt >= 0 && rtt < 2000) {
      sample = serverTimeMs + rtt / 2 - now
    }
  }
  if (!hasClockSample || Math.abs(sample - clockOffsetMs) > 5000) {
    clockOffsetMs = sample
    hasClockSample = true
  } else {
    clockOffsetMs = Math.round(clockOffsetMs * 0.75 + sample * 0.25)
  }
}

function syncPlayerToRoom(room: JamRoom, serverTimeMs: number) {
  if (intentionalClose || useJam.getState().room?.code !== room.code) return
  updateClockOffset(serverTimeMs)
  if (room.version < lastAppliedVersion) return
  const versionChanged = room.version !== lastAppliedVersion
  lastAppliedVersion = room.version

  const targetTrack = room.queue[room.index]
  if (!targetTrack) return

  const serverNow = Date.now() + clockOffsetMs
  const elapsed = room.isPlaying ? Math.max(0, serverNow - room.updatedAtMs) : 0
  const targetSec = Math.max(0, (room.positionMs + elapsed) / 1000)

  applyingRemote = true
  try {
    usePlayer.getState().syncJam(room.queue, room.index, targetSec, room.isPlaying, versionChanged)
  } finally {
    applyingRemote = false
  }
}

function connectSocket(code: string, gen: number) {
  closeSocket(false)
  if (gen !== sessionGeneration) return
  intentionalClose = false
  const ws = new WebSocket(wsUrl(code))
  socket = ws

  ws.onopen = () => {
    if (gen !== sessionGeneration || socket !== ws || intentionalClose) {
      try { ws.close(1000) } catch { /* ignore */ }
      return
    }
    useJam.setState({ connected: true, error: '' })
    heartbeatTimer = setInterval(() => {
      if (gen !== sessionGeneration || socket !== ws || intentionalClose) {
        clearTimers()
        return
      }
      if (ws.readyState === WebSocket.OPEN) {
        lastSyncSentAt = Date.now()
        ws.send(JSON.stringify({ type: 'sync' }))
      }
    }, 10000)
  }

  ws.onmessage = (event) => {
    if (gen !== sessionGeneration || socket !== ws || intentionalClose) return
    try {
      const msg = JSON.parse(String(event.data || '{}')) as {
        type?: string
        room?: JamRoom
        serverTimeMs?: number
        message?: string
        reason?: string
      }
      if (gen !== sessionGeneration || socket !== ws || intentionalClose) return
      if (msg.type === 'state' && msg.room) {
        useJam.setState({ room: msg.room, connected: true, error: '' })
        syncPlayerToRoom(msg.room, msg.serverTimeMs || Date.now())
      } else if (msg.type === 'error' && msg.message) {
        useJam.setState({ error: msg.message })
      } else if (msg.type === 'ended') {
        sessionGeneration += 1
        closeSocket(false)
        lastAppliedVersion = 0
        hasClockSample = false
        lastSyncSentAt = 0
        useJam.setState({
          room: null,
          connected: false,
          notice: msg.reason || 'Jam session ended.',
          error: '',
        })
      }
    } catch {
      // ignore malformed frames
    }
  }

  ws.onclose = () => {
    if (socket === ws) {
      clearTimers()
      socket = null
    }
    if (gen !== sessionGeneration || intentionalClose) return
    useJam.setState({ connected: false })
    if (useJam.getState().room?.code === code) {
      reconnectTimer = setTimeout(() => {
        if (gen === sessionGeneration && !intentionalClose && useJam.getState().room?.code === code) {
          connectSocket(code, gen)
        }
      }, 2500)
    }
  }
}

export const useJam = create<JamState>((set, get) => ({
  room: null,
  connected: false,
  busy: false,
  error: '',
  notice: '',

  clearMessages: () => set({ error: '', notice: '' }),

  sendCommand: (payload) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      set({ error: 'Reconnecting to Jam…' })
      return false
    }
    socket.send(JSON.stringify(payload))
    return true
  },

  startJam: async () => {
    const previousCode = get().room?.code
    const gen = ++sessionGeneration
    closeSocket(Boolean(previousCode))
    if (previousCode) {
      void api(`/api/jam/${encodeURIComponent(previousCode)}/leave`, { method: 'POST' }).catch(() => undefined)
    }
    set({ busy: true, error: '', notice: '' })
    try {
      const player = usePlayer.getState()
      const data = await api<{ room: JamRoom; serverTimeMs: number }>('/api/jam', {
        method: 'POST',
        body: JSON.stringify({
          tracks: player.queue,
          index: player.index,
          positionMs: Math.round(player.currentTime * 1000),
          isPlaying: player.playing,
          guestsCanControl: true,
          client: 'web',
        }),
      })
      if (gen !== sessionGeneration) {
        void api(`/api/jam/${encodeURIComponent(data.room.code)}/leave`, { method: 'POST' }).catch(() => undefined)
        return null
      }
      lastAppliedVersion = 0
      hasClockSample = false
      lastSyncSentAt = 0
      set({ room: data.room, busy: false, notice: `Jam ${data.room.code} is live!` })
      connectSocket(data.room.code, gen)
      return data.room
    } catch (err) {
      if (gen !== sessionGeneration) return null
      set({ busy: false, error: err instanceof Error ? err.message : 'Could not start Jam.' })
      return null
    }
  },

  joinJam: async (rawCode) => {
    const code = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    if (code.length !== 6) {
      set({ error: 'Enter a 6-character Jam code.' })
      return null
    }
    if (get().room?.code === code && get().connected) return get().room
    const previousCode = get().room?.code
    const gen = ++sessionGeneration
    if (previousCode && previousCode !== code) {
      closeSocket(true)
      void api(`/api/jam/${encodeURIComponent(previousCode)}/leave`, { method: 'POST' }).catch(() => undefined)
    }
    set({ busy: true, error: '', notice: '' })
    try {
      const data = await api<{ room: JamRoom; serverTimeMs: number }>(`/api/jam/${encodeURIComponent(code)}`)
      if (gen !== sessionGeneration) {
        void api(`/api/jam/${encodeURIComponent(code)}/leave`, { method: 'POST' }).catch(() => undefined)
        return null
      }
      lastAppliedVersion = 0
      hasClockSample = false
      lastSyncSentAt = 0
      intentionalClose = false
      set({ room: data.room, busy: false, notice: `Joined Jam ${data.room.code}.` })
      syncPlayerToRoom(data.room, data.serverTimeMs)
      connectSocket(data.room.code, gen)
      return data.room
    } catch (err) {
      if (gen !== sessionGeneration) return null
      set({ busy: false, error: err instanceof Error ? err.message : 'Jam session not found.' })
      return null
    }
  },

  leaveJam: async () => {
    const code = get().room?.code
    sessionGeneration += 1
    closeSocket(true)
    lastAppliedVersion = 0
    hasClockSample = false
    lastSyncSentAt = 0
    set({ room: null, connected: false, busy: false, notice: 'Left the Jam.', error: '' })
    if (code) {
      await api(`/api/jam/${encodeURIComponent(code)}/leave`, { method: 'POST' }).catch(() => undefined)
    }
  },

  endJam: async () => {
    const code = get().room?.code
    sessionGeneration += 1
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'end' }))
    } else if (code) {
      await api(`/api/jam/${encodeURIComponent(code)}`, { method: 'DELETE' }).catch(() => undefined)
    }
    closeSocket(false)
    lastAppliedVersion = 0
    hasClockSample = false
    lastSyncSentAt = 0
    set({ room: null, connected: false, busy: false, notice: 'Jam session ended.', error: '' })
  },

  addTrack: (track) => {
    get().sendCommand({
      type: 'add_track',
      track: {
        id: track.id,
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        artworkUrl: track.artworkUrl,
        status: track.status,
      },
    })
  },

  removeTrack: (index) => {
    get().sendCommand({ type: 'remove_track', index })
  },

  selectTrack: (index) => {
    get().sendCommand({ type: 'set_track', index, positionMs: 0, isPlaying: true })
  },

  toggleGuestControl: () => {
    const room = get().room
    if (!room?.isHost) return
    get().sendCommand({ type: 'set_permissions', guestsCanControl: !room.guestsCanControl })
  },
}))

setJamBridge({
  isActive: () => useJam.getState().room !== null,
  isApplyingRemote: () => applyingRemote,
  onToggle: (playing, positionMs) => {
    const room = useJam.getState().room
    if (!room) return false
    if (!room.canControl) {
      useJam.setState({ error: 'Only the host can control playback right now.' })
      return true
    }
    return useJam.getState().sendCommand({ type: playing ? 'pause' : 'play', positionMs })
  },
  onNext: () => {
    const room = useJam.getState().room
    if (!room) return false
    if (!room.canControl) {
      useJam.setState({ error: 'Only the host can control playback right now.' })
      return true
    }
    return useJam.getState().sendCommand({ type: 'next' })
  },
  onPrevious: () => {
    const room = useJam.getState().room
    if (!room) return false
    if (!room.canControl) {
      useJam.setState({ error: 'Only the host can control playback right now.' })
      return true
    }
    return useJam.getState().sendCommand({ type: 'previous' })
  },
  onSeek: (positionMs) => {
    const room = useJam.getState().room
    if (!room) return false
    if (!room.canControl) {
      useJam.setState({ error: 'Only the host can control playback right now.' })
      return true
    }
    return useJam.getState().sendCommand({ type: 'seek', positionMs })
  },
  onPlayTracks: (tracks, index) => {
    const room = useJam.getState().room
    if (!room) return false
    if (!room.canControl) {
      useJam.setState({ error: 'Only the host can change tracks right now.' })
      return true
    }
    return useJam.getState().sendCommand({
      type: 'set_queue',
      tracks: tracks.map((t) => ({
        id: t.id,
        videoId: t.videoId,
        title: t.title,
        artist: t.artist,
        album: t.album,
        duration: t.duration,
        artworkUrl: t.artworkUrl,
        status: t.status,
      })),
      index,
      positionMs: 0,
      isPlaying: true,
    })
  },
  onTrackEnded: (index) => {
    const room = useJam.getState().room
    if (!room) return false
    return useJam.getState().sendCommand({ type: 'track_ended', index })
  },
  onStop: () => {
    if (useJam.getState().room) void useJam.getState().leaveJam()
  },
})
