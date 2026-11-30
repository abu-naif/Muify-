import type { User, Subscription } from './types'
// musicAccess: frontend state, API, or UI behavior for this part of Muify.
export function musicAccess(user: User | null, at = Date.now() / 1000): boolean {
  if (!user) return false
  if (user.role === 'admin' || user.role === 'superadmin') return true
  const s = user.subscription
  return Boolean(s && s.status === 'active' && (s.expires_at == null || s.expires_at > at))
}
// premiumMember: frontend state, API, or UI behavior for this part of Muify.
export function premiumMember(user: User | null): boolean {
  if (!user) return false
  // Administrators reach the player without a membership row. The profile
  // label follows that access, while listener accounts still need an active term.
  if (user.role === 'admin' || user.role === 'superadmin') return true
  const s = user.subscription
  return Boolean(s && s.status === 'active' && (s.expires_at == null || s.expires_at > Date.now() / 1000))
}

export type MenuBox = { top: number; left: number; width: number; maxHeight: number }

/** Keep a trigger-aligned menu inside the visual viewport, including safe areas. */
export function placeProfileMenu(input: {
  triggerTop: number
  triggerRight: number
  triggerBottom: number
  viewportWidth: number
  viewportHeight: number
  offsetLeft?: number
  offsetTop?: number
  insetTop?: number
  insetRight?: number
  insetBottom?: number
  insetLeft?: number
  menuWidth?: number
  menuHeight?: number
}): MenuBox {
  const gap = 8
  const offsetLeft = input.offsetLeft ?? 0
  const offsetTop = input.offsetTop ?? 0
  const insetTop = input.insetTop ?? 0
  const insetRight = input.insetRight ?? 0
  const insetBottom = input.insetBottom ?? 0
  const insetLeft = input.insetLeft ?? 0
  const wantedWidth = input.menuWidth ?? 256
  const wantedHeight = input.menuHeight ?? 280
  const viewLeft = offsetLeft + insetLeft + gap
  const viewRight = offsetLeft + input.viewportWidth - insetRight - gap
  const viewTop = offsetTop + insetTop + gap
  const viewBottom = offsetTop + input.viewportHeight - insetBottom - gap
  const width = Math.min(wantedWidth, Math.max(160, viewRight - viewLeft))
  let left = input.triggerRight - width
  left = Math.min(Math.max(left, viewLeft), Math.max(viewLeft, viewRight - width))
  let top = input.triggerBottom + gap
  const room = Math.max(120, viewBottom - viewTop)
  const height = Math.min(wantedHeight, room)
  if (top + height > viewBottom && input.triggerTop - gap - height >= viewTop) {
    top = input.triggerTop - gap - height
  }
  top = Math.min(Math.max(top, viewTop), Math.max(viewTop, viewBottom - 120))
  return { top, left, width, maxHeight: Math.max(120, viewBottom - top) }
}
// membershipDate: frontend state, API, or UI behavior for this part of Muify.
export function membershipDate(value: number | null | undefined) {
  return value ? new Date(value * 1000).toLocaleString() : '—'
}
// membershipLabel: frontend state, API, or UI behavior for this part of Muify.
export function membershipLabel(status: Subscription['status'] | undefined) {
  return ({ inactive: 'Inactive', pending: 'Pending approval', active: 'Active', rejected: 'Request rejected', revoked: 'Access revoked', expired: 'Expired' })[status || 'inactive']
}
