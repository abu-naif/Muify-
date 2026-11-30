// formatTime: frontend state, API, or UI behavior for this part of Muify.
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = total % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`
  return `${minutes}:${String(remain).padStart(2, '0')}`
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

// formatBytes: frontend state, API, or UI behavior for this part of Muify.
export function formatBytes(value: unknown): string {
  if (value == null || value === '') return '—'
  const bytes = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes === 0) return '0 B'
  let size = bytes
  let unit = 0
  while (size >= 1024 && unit < BYTE_UNITS.length - 1) {
    size /= 1024
    unit += 1
  }
  const digits = unit === 0 || Number.isInteger(size) || size >= 100 ? 0 : size >= 10 ? 1 : 2
  const text = size.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
  return `${text} ${BYTE_UNITS[unit]}`
}

// formatHours: frontend state, API, or UI behavior for this part of Muify.
export function formatHours(seconds: number): string {
  const hours = seconds / 3600
  if (hours < 1) return `${Math.max(1, Math.round(seconds / 60))} min`
  return `${hours.toFixed(hours >= 10 ? 0 : 1)} hours`
}

const SWATCHES = ['#FF941F', '#C46A2C', '#FFC580', '#8D5A7A', '#675369', '#A34B32']

// swatch: frontend state, API, or UI behavior for this part of Muify.
export function swatch(seed: string): string {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return SWATCHES[hash % SWATCHES.length]
}
