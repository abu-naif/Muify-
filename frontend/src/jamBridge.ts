import type { Track } from './types'

export type JamBridge = {
  isActive: () => boolean
  isApplyingRemote: () => boolean
  onToggle: (playing: boolean, positionMs: number) => boolean
  onNext: () => boolean
  onPrevious: () => boolean
  onSeek: (positionMs: number) => boolean
  onPlayTracks: (tracks: Track[], index: number) => boolean
  onTrackEnded: (index: number) => boolean
  onStop: () => void
}

let activeBridge: JamBridge | null = null

export function setJamBridge(bridge: JamBridge | null) {
  activeBridge = bridge
}

export function getJamBridge(): JamBridge | null {
  return activeBridge
}
