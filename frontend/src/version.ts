// pageRevision: frontend state, API, or UI behavior for this part of Muify.
export function pageRevision() {
  const src = document.querySelector('script[src*="assets/index-"]')?.getAttribute('src') || ''
  return src.match(/index-([A-Za-z0-9_-]+)\.js/)?.[1] || ''
}

// reloadApp: frontend state, API, or UI behavior for this part of Muify.
export function reloadApp() {
  window.location.reload()
}
