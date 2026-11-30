// shouldAskForUpdateNotices: frontend state, API, or UI behavior for this part of Muify.
export function shouldAskForUpdateNotices(permission: string, choice: string | null) {
  if (permission === 'granted' || choice === 'granted' || choice === 'later') return false
  return permission === 'default'
}
