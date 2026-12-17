import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import '@fontsource/outfit/latin-400.css'
import '@fontsource/outfit/latin-500.css'
import '@fontsource/outfit/latin-600.css'
import '@fontsource/outfit/latin-700.css'
import './index.css'
import './apk.css'

try {
  const appearance = JSON.parse(localStorage.getItem('reso-appearance') || '{}')
  document.documentElement.dataset.theme =
    appearance.theme === 'ash_plum' || appearance.theme === 'black_purple' ? appearance.theme : 'warm_rose'
  document.documentElement.dataset.moving = String(appearance.moving !== false)
} catch {}

let pullStartY = 0
document.addEventListener('touchstart', (event) => {
  pullStartY = event.touches[0]?.clientY ?? 0
}, { passive: true })
document.addEventListener('touchmove', (event) => {
  if (event.touches.length !== 1) return
  const target = event.target
  if (target instanceof Element && target.closest('button, a, input, textarea, select, label, .player-sheet')) return
  const currentY = event.touches[0].clientY
  if (currentY <= pullStartY) return
  let node = target instanceof Element ? target.parentElement : null
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node)
    const scrolls = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1
    if (scrolls) {
      if (node.scrollTop > 0) return
      break
    }
    node = node.parentElement
  }
  if (event.cancelable) event.preventDefault()
}, { passive: false, capture: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => undefined)
  })
}
