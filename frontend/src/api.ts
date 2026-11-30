export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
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
    throw new ApiError('You appear to be offline.', 0)
  }
  const text = await response.text()
  // data: frontend state, API, or UI behavior for this part of Muify.
  const data = text ? JSON.parse(text) as { error?: string } : {}
  if (response.status === 403 && data.error === 'Premium subscription required.') window.dispatchEvent(new Event('muify-subscription-required'))
  if (!response.ok) {
    throw new ApiError(data.error || 'Request failed.', response.status)
  }
  return data as T
}
