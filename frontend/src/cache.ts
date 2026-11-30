import { api } from './api'

/** Cached JSON only. Audio files stay on the server or in the explicit on-device list. */
const STALE = 5 * 60 * 1000
const GC = 30 * 60 * 1000
const LOCAL = 'muify-query-v1'
const MAX_CHARS = 1_500_000
const ENTRY_CHARS = 400_000
const DB_NAME = 'muify-cache'
const DB_VERSION = 1

type Row = { value: unknown; savedAt: number }

const memory = new Map<string, Row>()
const inflight = new Map<string, Promise<unknown>>()
// listeners: frontend state, API, or UI behavior for this part of Muify.
const listeners = new Map<string, Set<() => void>>()
// userIdGetter: frontend state, API, or UI behavior for this part of Muify.
let userIdGetter = () => ''
let writing = false

// cacheKey: frontend state, API, or UI behavior for this part of Muify.
function cacheKey(userId: string, path: string) {
  return `${userId}::${path}`
}

// alive: frontend state, API, or UI behavior for this part of Muify.
function alive(row: Row | undefined) {
  return Boolean(row && Date.now() - row.savedAt < GC)
}

// isFresh: frontend state, API, or UI behavior for this part of Muify.
function isFresh(row: Row | undefined, stale: number) {
  return Boolean(row && Date.now() - row.savedAt < stale)
}

// hydrateLocal: frontend state, API, or UI behavior for this part of Muify.
function hydrateLocal() {
  try {
    const raw = localStorage.getItem(LOCAL)
    if (!raw) return
    const data = JSON.parse(raw) as Record<string, Row>
    const now = Date.now()
    for (const [key, row] of Object.entries(data)) {
      if (row && typeof row.savedAt === 'number' && now - row.savedAt < GC) memory.set(key, row)
    }
  } catch {
    /* Ignore a corrupt snapshot. The next response replaces it. */
  }
}

hydrateLocal()

// persistSoon: frontend state, API, or UI behavior for this part of Muify.
function persistSoon() {
  if (writing) return
  writing = true
  queueMicrotask(() => {
    writing = false
    // data: frontend state, API, or UI behavior for this part of Muify.
    const data: Record<string, Row> = {}
    // entries: frontend state, API, or UI behavior for this part of Muify.
    const entries = [...memory.entries()].sort((a, b) => b[1].savedAt - a[1].savedAt)
    let size = 0
    for (const [key, row] of entries) {
      if (!alive(row)) {
        memory.delete(key)
        continue
      }
      const encoded = JSON.stringify(row)
      if (encoded.length > ENTRY_CHARS || size + encoded.length > MAX_CHARS) continue
      data[key] = row
      size += encoded.length
    }
    try {
      localStorage.setItem(LOCAL, JSON.stringify(data))
    } catch {
      /* The browser refused more localStorage. IndexedDB still gets a copy. */
    }
    void persistIdb()
  })
}

// openDb: frontend state, API, or UI behavior for this part of Muify.
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// persistIdb: frontend state, API, or UI behavior for this part of Muify.
async function persistIdb() {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('entries', 'readwrite')
      const store = tx.objectStore('entries')
      store.clear()
      for (const [key, row] of memory) {
        if (alive(row)) store.put(row, key)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* Private mode and older browsers can refuse IndexedDB. */
  }
}

// hydrateIdb: frontend state, API, or UI behavior for this part of Muify.
async function hydrateIdb() {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('entries', 'readonly')
      const request = tx.objectStore('entries').openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const key = String(cursor.key)
        const row = cursor.value as Row
        if (!memory.has(key) && alive(row)) {
          memory.set(key, row)
          listeners.get(key)?.forEach((listener) => listener())
        }
        cursor.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* Memory and localStorage still serve the session. */
  }
}

void hydrateIdb()

// bindUser: frontend state, API, or UI behavior for this part of Muify.
export function bindUser(getter: () => string) {
  userIdGetter = getter
}

// peek: frontend state, API, or UI behavior for this part of Muify.
export function peek<T>(userId: string, path: string): T | undefined {
  const id = cacheKey(userId, path)
  const row = memory.get(id)
  if (!alive(row)) {
    memory.delete(id)
    return undefined
  }
  return row?.value as T
}

// remember: frontend state, API, or UI behavior for this part of Muify.
export function remember<T>(userId: string, path: string, value: T) {
  if (!userId) return
  const id = cacheKey(userId, path)
  memory.set(id, { value, savedAt: Date.now() })
  persistSoon()
  listeners.get(id)?.forEach((listener) => listener())
}

/** Fresh cache, otherwise one abortable request. Aborted calls do not fill the cache. */
export function fetchQuery<T>(userId: string, path: string, signal?: AbortSignal, stale = STALE): Promise<T> {
  const id = cacheKey(userId, path)
  const row = memory.get(id)
  if (isFresh(row, stale)) return Promise.resolve(row?.value as T)
  return api<T>(path, { signal }).then((value) => {
    if (signal?.aborted) return value
    memory.set(id, { value, savedAt: Date.now() })
    persistSoon()
    listeners.get(id)?.forEach((listener) => listener())
    return value
  })
}

// query: frontend state, API, or UI behavior for this part of Muify.
export function query<T>(userId: string, path: string, stale = STALE): { cached: T | undefined; fresh: Promise<T> } {
  const id = cacheKey(userId, path)
  const row = memory.get(id)
  const cached = alive(row) ? (row?.value as T) : undefined
  if (!alive(row)) memory.delete(id)
  if (cached !== undefined && isFresh(row, stale)) {
    return { cached, fresh: Promise.resolve(cached) }
  }
  let pending = inflight.get(id) as Promise<T> | undefined
  if (!pending) {
    pending = api<T>(path)
      .then((value) => {
        memory.set(id, { value, savedAt: Date.now() })
        persistSoon()
        listeners.get(id)?.forEach((listener) => listener())
        return value
      })
      .finally(() => inflight.delete(id))
    inflight.set(id, pending)
  }
  return { cached, fresh: pending }
}

// prefetch: frontend state, API, or UI behavior for this part of Muify.
export function prefetch(userId: string, paths: string[]) {
  for (const path of paths) void query(userId, path).fresh.catch(() => undefined)
}

// subscribe: frontend state, API, or UI behavior for this part of Muify.
export function subscribe(userId: string, path: string, listener: () => void) {
  const id = cacheKey(userId, path)
  let bucket = listeners.get(id)
  if (!bucket) {
    bucket = new Set()
    listeners.set(id, bucket)
  }
  bucket.add(listener)
  return () => bucket?.delete(listener)
}

// invalidate: frontend state, API, or UI behavior for this part of Muify.
export function invalidate(paths: string[]) {
  const userId = userIdGetter()
  if (!userId) return
  // prefix: frontend state, API, or UI behavior for this part of Muify.
  const prefix = `${userId}::`
  // exact: frontend state, API, or UI behavior for this part of Muify.
  const exact = new Set(paths.filter((path) => !path.endsWith('*')).map((path) => prefix + path))
  // starts: frontend state, API, or UI behavior for this part of Muify.
  const starts = paths.filter((path) => path.endsWith('*')).map((path) => prefix + path.slice(0, -1))
  for (const key of [...memory.keys()]) {
    if (!key.startsWith(prefix)) continue
    if (exact.has(key) || starts.some((start) => key.startsWith(start))) {
      memory.delete(key)
      inflight.delete(key)
      listeners.get(key)?.forEach((listener) => listener())
    }
  }
  persistSoon()
}

// dropAccount: frontend state, API, or UI behavior for this part of Muify.
export function dropAccount(userId: string) {
  // prefix: frontend state, API, or UI behavior for this part of Muify.
  const prefix = `${userId}::`
  for (const key of [...memory.keys()]) {
    if (key.startsWith(prefix)) memory.delete(key)
  }
  persistSoon()
}

if (typeof window !== 'undefined') {
  const refresh = () => {
    const userId = userIdGetter()
    if (!userId) return
    // prefix: frontend state, API, or UI behavior for this part of Muify.
    const prefix = `${userId}::`
    for (const id of listeners.keys()) {
      if (!id.startsWith(prefix)) continue
      const path = id.slice(prefix.length)
      void query(userId, path, 0).fresh.catch(() => undefined)
    }
  }
  window.addEventListener('online', refresh)
  window.addEventListener('muify-server-reconnected', refresh)
}
