/** Main sections stay mounted after the first visit so scroll and filters survive navigation. */
export function isKeptPath(pathname: string) {
  return pathname === '/' || pathname === '/library' || pathname === '/downloads' || pathname === '/explore'
}

// searchHref: frontend state, API, or UI behavior for this part of Muify.
export function searchHref(query = '') {
  const text = query.trim()
  return text ? `/search?q=${encodeURIComponent(text)}` : '/search'
}

/** Data to revalidate when a kept page is shown again. Fresh cache skips the network. */
export function pageQueries(pathname: string) {
  if (pathname === '/') return ['/api/home']
  if (pathname === '/library') return ['/api/tracks', '/api/playlists']
  if (pathname === '/explore') return ['/api/explore']
  return []
}

/** Software keyboards cover more than a collapsing browser chrome. */
export const KEYBOARD_MIN = 120

// keyboardOpen: frontend state, API, or UI behavior for this part of Muify.
export function keyboardOpen(visibleHeight: number, restHeight: number, focused = true, min = KEYBOARD_MIN) {
  return focused && restHeight - visibleHeight > min
}
