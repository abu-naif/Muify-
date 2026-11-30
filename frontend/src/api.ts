export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

let serverUnavailable = false

export function noteServerUnavailable() {
  serverUnavailable = true
}

export function noteServerAvailable() {
  if (!serverUnavailable) return
  serverUnavailable = false
  window.dispatchEvent(new Event('muify-server-reconnected'))
}

export function isConnectionError(error: unknown) {
  return error instanceof ApiError && [0, 500, 502, 503, 504].includes(error.status)
}

// api: frontend state, API, or UI behavior for this part of Muify.
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'include',
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    noteServerUnavailable()
    throw new ApiError('You appear to be offline.', 0)
  }
  if ([502, 503, 504].includes(response.status)) noteServerUnavailable()
  let data: { error?: string }
  try {
    const text = await response.text()
    data = text ? JSON.parse(text) : {}
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    if (!response.ok) throw new ApiError('Request failed.', response.status)
    noteServerUnavailable()
    throw new ApiError('Could not read the server response.', 0)
  }
  if (response.status === 403 && data.error === 'Premium subscription required.') window.dispatchEvent(new Event('muify-subscription-required'))
  if (!response.ok) {
    throw new ApiError(data.error || 'Request failed.', response.status)
  }
  return data as T
}
