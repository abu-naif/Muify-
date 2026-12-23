export type Track = {
  id: string
  videoId: string
  title: string
  artist: string
  album: string
  artistId?: string
  albumId?: string
  duration: number
  artworkUrl: string | null
  status: string
  bytes?: number
  mime?: string
  playCount?: number
  lastPlayed?: number | null
  inLibrary?: boolean
  favourite?: boolean
  streamUrl?: string | null
  suggested?: boolean
}

export type Job = {
  id: string
  trackId: string
  videoId: string
  status: string
  progress: number
  attempts: number
  error: string
  title: string
  artist: string
  album: string
  thumbnail: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

export type SearchHit = {
  videoId: string
  title: string
  artist: string
  album: string
  duration: number
  thumbnail: string
  artistId: string
  albumId: string
  resultType: string
  available: boolean
  trackId: string | null
  status: string
  track: Track | null
}

export type Playlist = {
  id: string
  name: string
  description: string
  createdAt: number
  count: number
  artworkUrl: string | null
  tracks?: Track[]
}

export type Subscription = {
  status: 'inactive' | 'pending' | 'active' | 'rejected' | 'revoked' | 'expired'
  activation_method: 'admin_granted' | 'request_approved' | null
  requested_at: number | null
  starts_at: number | null
  expires_at: number | null
  rejection_reason: string
  premium: boolean
  access: boolean
  admin_access: boolean
  can_request: boolean
  request_message: string
  retry_at: number | null
  server_time: number
}

export type User = {
  email?: string
  avatarUrl?: string
  subscription?: Subscription

  role?: 'user' | 'admin'
  accountStatus?: 'active' | 'pending' | 'rejected' | 'disabled' | 'suspended' | 'banned'
  approved?: boolean
  createdAt?: number
  id: string
  username: string
  displayName: string
}

export type Settings = {
  autoDownload: boolean
  volume: number
}

export type Stats = {
  plays: number
  likes: number
  tracks: number
  listenedSeconds: number
}

export type HomePayload = {
  greeting: string
  name: string
  hero: {
    title: string
    subtitle: string
    kicker: string
    artworkUrl: string | null
    tracks: Track[]
  } | null
  weekly: Array<{
    title: string
    kind: string
    artist: string
    count: number
    artworkUrl: string | null
    href: string
  }>
  dailyMix: Track[]
  recent: Track[]
  playlists: Playlist[]
  stats: Stats
  downloads: { active: number; queued: number; failed: number; completed: number }
  storage: { musicBytes: number; diskFree: number; diskTotal: number; maxTracks: number; storedTracks: number }
}

export type HistoryEvent = {
  id: string
  playedAt: number
  listenedSeconds: number
  track: Track
}
