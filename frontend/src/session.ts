import { create } from 'zustand'
import { ApiError, api } from './api'
import { bindUser, dropAccount, remember } from './cache'
import type { Settings, User } from './types'

const SESSION_KEY = 'muify-session-v1'

type SessionState = {
  user: User | null
  settings: Settings | null
  booted: boolean
  boot: () => Promise<void>
  setUser: (user: User | null, settings?: Settings | null) => void
  logout: () => Promise<void>
}

// storedSession: frontend state, API, or UI behavior for this part of Muify.
function storedSession(): { user: User; settings: Settings | null } | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    // data: frontend state, API, or UI behavior for this part of Muify.
    const data = JSON.parse(raw) as { user?: User; settings?: Settings | null }
    if (!data.user?.id) return null
    return { user: data.user, settings: data.settings ?? null }
  } catch {
    return null
  }
}

// writeSession: frontend state, API, or UI behavior for this part of Muify.
function writeSession(user: User, settings: Settings | null) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user, settings }))
}

// clearSession: frontend state, API, or UI behavior for this part of Muify.
function clearSession() {
  localStorage.removeItem(SESSION_KEY)
}

const restored = storedSession()
let retryBoot = false

// useSession: frontend state, API, or UI behavior for this part of Muify.
export const useSession = create<SessionState>((set, get) => ({
  user: restored?.user ?? null,
  settings: restored?.settings ?? null,
  booted: false,
  boot: async () => {
    const accountId = get().user?.id
    retryBoot = false
    try {
      // data: frontend state, API, or UI behavior for this part of Muify.
      const data = await api<{ user: User; settings: Settings; stats?: unknown }>('/api/me')
      if (get().user?.id !== accountId) return
      writeSession(data.user, data.settings)
      remember(data.user.id, '/api/me', data)
      set({ user: data.user, settings: data.settings, booted: true })
    } catch (error) {
      if (get().user?.id !== accountId) return
      if (error instanceof ApiError && error.status === 401) {
        const previous = get().user?.id
        if (previous) dropAccount(previous)
        clearSession()
        set({ user: null, settings: null, booted: true })
        return
      }
      retryBoot = true
      set({ booted: true })
    }
  },
  setUser: (user, settings = null) => {
    if (user) writeSession(user, settings ?? get().settings)
    else clearSession()
    set({ user, settings: settings ?? get().settings, booted: true })
  },
  logout: async () => {
    const previous = get().user?.id
    await api('/api/logout', { method: 'POST' })
    if (previous) dropAccount(previous)
    clearSession()
    set({ user: null, settings: null, booted: true })
  },
}))

bindUser(() => useSession.getState().user?.id || '')

if (typeof window !== 'undefined') {
  window.addEventListener('muify-server-reconnected', () => {
    if (retryBoot) void useSession.getState().boot()
  })
}
