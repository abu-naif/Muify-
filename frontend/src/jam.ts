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
let applyingRemote = false
let lastAppliedVersion = 0
let intentionalClose = false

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

function closeSocket() {
  intentionalClose = true
  clearTimers()
  if (socket) {
    try {
      socket.close(1000)
    } catch {
      // ignore
    }
    socket = null
  }
}

function trackIdentity(track: Track | undefined) {
  if (!track) return ''
  return track.id || track.videoId || track.title
}

function syncPlayerToRoom(room: JamRoom, serverTimeMs: number) {
  if (serverTimeMs > 0) {
    clockOffsetMs = serverTimeMs - Date.now()
  }
  if (room.version < lastAppliedVersion) return
  lastAppliedVersion = room.version

  const player = usePlayer.getState()
  const targetTrack = room.queue[room.index]
  if (!targetTrack) return

  const serverNow = Date.now() + clockOffsetMs
  const elapsed = room.isPlaying ? Math.max(0, serverNow - room.updatedAtMs) : 0
  const targetSec = Math.max(0, (room.positionMs + elapsed) / 1000)

  const currentTrack = player.queue[player.index]
  const sameTrack = trackIdentity(currentTrack) === trackIdentity(targetTrack) && player.queue.length === room.queue.length

  applyingRemote = true
  try {
    if (!sameTrack) {
      void player.playTracks(room.queue, room.index).then(() => {
        applyingRemote = true
        try {
          if (targetSec > 1.5) usePlayer.getState().seek(targetSec)
          const nowPlaying = usePlayer.getState().playing
          if (!room.isPlaying && nowPlaying) usePlayer.getState().toggle()
        } finally {
          applyingRemote = false
        }
      })
    } else {
      if (Math.abs(player.currentTime - targetSec) > 1.8) {
        player.seek(targetSec)
      }
      if (room.isPlaying && !player.playing) {
        player.toggle()
      } else if (!room.isPlaying && player.playing) {
        player.toggle()
      }
    }
  } finally {
    applyingRemote = false
  }
}

function connectSocket(code: string) {
  closeSocket()
  intentionalClose = false
  const ws = new WebSocket(wsUrl(code))
  socket = ws

  ws.onopen = () => {
    useJam.setState({ connected: true, error: '' })
    heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'sync' }))
      }
    }, 10000)
  }

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(String(event.data || '{}')) as {
        type?: string
        room?: JamRoom
        serverTimeMs?: number
        message?: string
        reason?: string
      }
      if (msg.type === 'state' && msg.room) {
        useJam.setState({ room: msg.room, connected: true, error: '' })
        syncPlayerToRoom(msg.room, msg.serverTimeMs || Date.now())
      } else if (msg.type === 'error' && msg.message) {
        useJam.setState({ error: msg.message })
      } else if (msg.type === 'ended') {
        closeSocket()
        lastAppliedVersion = 0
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
    clearTimers()
    if (socket === ws) socket = null
    useJam.setState({ connected: false })
    if (!intentionalClose && useJam.getState().room?.code === code) {
      reconnectTimer = setTimeout(() => {
        if (useJam.getState().room?.code === code) connectSocket(code)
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
      lastAppliedVersion = 0
      set({ room: data.room, busy: false, notice: `Jam ${data.room.code} is live!` })
      connectSocket(data.room.code)
      return data.room
    } catch (err) {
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
    set({ busy: true, error: '', notice: '' })
    try {
      const data = await api<{ room: JamRoom; serverTimeMs: number }>(`/api/jam/${encodeURIComponent(code)}`)
      lastAppliedVersion = 0
      set({ room: data.room, busy: false, notice: `Joined Jam ${data.room.code}.` })
      syncPlayerToRoom(data.room, data.serverTimeMs)
      connectSocket(data.room.code)
      return data.room
    } catch (err) {
      set({ busy: false, error: err instanceof Error ? err.message : 'Jam session not found.' })
      return null
    }
  },

  leaveJam: async () => {
    const code = get().room?.code
    closeSocket()
    lastAppliedVersion = 0
    set({ room: null, connected: false, notice: 'Left the Jam.', error: '' })
    if (code) {
      await api(`/api/jam/${encodeURIComponent(code)}/leave`, { method: 'POST' }).catch(() => undefined)
    }
  },

  endJam: async () => {
    const code = get().room?.code
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'end' }))
    } else if (code) {
      await api(`/api/jam/${encodeURIComponent(code)}`, { method: 'DELETE' }).catch(() => undefined)
    }
    closeSocket()
    lastAppliedVersion = 0
    set({ room: null, connected: false, notice: 'Jam session ended.', error: '' })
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
})
