import { useEffect, useRef, useState } from 'react'
import { peek, query, subscribe } from './cache'
import { useSession } from './session'

// useCachedQuery: frontend state, API, or UI behavior for this part of Muify.
export function useCachedQuery<T>(path: string | null) {
  // userId: frontend state, API, or UI behavior for this part of Muify.
  const userId = useSession((state) => state.user?.id || '')
  const [data, setData] = useState<T | undefined>(() => (userId && path ? peek<T>(userId, path) : undefined))
  const [error, setError] = useState('')
  const pathRef = useRef(path)

  useEffect(() => {
    if (!userId || !path) return
    let cancel = false
    if (pathRef.current !== path) {
      pathRef.current = path
      setData(peek<T>(userId, path))
      setError('')
    }
    // load: frontend state, API, or UI behavior for this part of Muify.
    const load = () => {
      const { cached, fresh } = query<T>(userId, path)
      if (cached !== undefined) setData(cached)
      fresh
        .then((value) => {
          if (cancel) return
          setData(value)
          setError('')
        })
        .catch((reason) => {
          if (cancel || peek<T>(userId, path) !== undefined) return
          setError(reason instanceof Error ? reason.message : 'Could not load this page.')
        })
    }
    load()
    const unsubscribe = subscribe(userId, path, load)
    return () => {
      cancel = true
      unsubscribe()
    }
  }, [userId, path])

  return { data, error, pending: data === undefined && !error }
}
