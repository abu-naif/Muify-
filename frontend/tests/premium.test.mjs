import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

const componentPath = fileURLToPath(new URL('../src/components/Premium.tsx', import.meta.url))
const helperPath = fileURLToPath(new URL('../src/premium.ts', import.meta.url))
const bundle = await rolldown({
  input: { components: componentPath, helpers: helperPath },
  // Keep a single React instance shared with the test renderer.
  external: ['react', 'react/jsx-runtime', 'react-router-dom'],
  plugins: [{ name: 'subscription-test-boundaries', resolveId(source, importer) {
    if (importer === componentPath && ['../api', '../session', '../player', './music'].includes(source)) return '\0test:' + source
  }, load(id) {
    if (id === '\0test:../api') return 'export async function api(){throw new Error("SSR must not fetch")}'
    if (id === '\0test:../session') return 'export const useSession=selector=>selector({user:globalThis.testMember,logout:async()=>{}})'
    if (id === '\0test:../player') return 'export const usePlayer={getState:()=>({stopForAccess(){}})}'
    if (id === '\0test:./music') return 'export const Mark=()=>null'
  }}],
})
const { output } = await bundle.generate({ format: 'esm' })
await bundle.close()
// Write next to dependencies so Node can resolve the shared external React modules.
const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
const path = fileURLToPath(new URL('../.premium-test-', import.meta.url))
const dir = await mkdtemp(path)
let components, helpers
try {
  for (const chunk of output) if (chunk.type === 'chunk') await writeFile(`${dir}/${chunk.fileName}`, chunk.code)
  const entry = name => output.find(c => c.type === 'chunk' && c.name === name && c.isEntry).fileName
  components = await import(`${dir}/${entry('components')}`)
  helpers = await import(`${dir}/${entry('helpers')}`)
} finally { await rm(dir, { recursive: true, force: true }) }
const now = Date.now() / 1000
const subscriber = status => ({ id: 'user', username: 'listener', displayName: 'Listener', role: 'user', subscription: { status, access: status === 'active', premium: status === 'active', activation_method: 'admin_granted', starts_at: now - 100, expires_at: null, requested_at: now - 50, request_message: '', rejection_reason: '', retry_at: null, can_request: status !== 'pending' } })

test('premium guard uses active state and expiry and keeps administrator access independent', () => {
  for (const status of ['inactive', 'pending', 'rejected', 'revoked', 'expired']) assert.equal(helpers.musicAccess(subscriber(status)), false)
  assert.equal(helpers.musicAccess(subscriber('active')), true)
  const expired = subscriber('active'); expired.subscription.expires_at = now - 1
  assert.equal(helpers.musicAccess(expired), false)
  assert.equal(helpers.musicAccess({ ...expired, role: 'admin' }), true)
  assert.equal(helpers.musicAccess({ ...expired, role: 'superadmin' }), true)
})
test('actual premium badge appears only for an active nonexpired membership', () => {
  globalThis.testMember = subscriber('active')
  let markup = renderToStaticMarkup(React.createElement(components.PremiumBadge))
  assert.ok(markup.includes('PREMIUM') && markup.includes('svg'))
  for (const status of ['inactive', 'pending', 'rejected', 'revoked', 'expired']) {
    globalThis.testMember = subscriber(status)
    assert.equal(renderToStaticMarkup(React.createElement(components.PremiumBadge)), '')
  }
  globalThis.testMember = subscriber('active'); globalThis.testMember.subscription.expires_at = now - 1
  assert.equal(renderToStaticMarkup(React.createElement(components.PremiumBadge)), '')
})
test('subscription page renders distinct states, safe benefits, refresh and logout controls', () => {
  for (const status of ['inactive', 'pending', 'rejected', 'revoked', 'expired']) {
    globalThis.testMember = subscriber(status)
    const markup = renderToStaticMarkup(React.createElement(MemoryRouter, {}, React.createElement(components.SubscriptionPage)))
    assert.ok(markup.includes('Unlock Muify Premium'))
    assert.ok(markup.includes('Refresh Status') && markup.includes('Logout'))
    assert.ok(markup.includes('Create personal playlists') && markup.includes('Listen across your devices'))
    assert.equal(markup.includes('Stripe'), false)
    if (status === 'pending') {
      assert.ok(markup.includes('Awaiting administrator approval'))
      assert.equal(markup.includes('Request Subscription'), false)
    } else assert.ok(markup.includes('Request Subscription'))
  }
})
test('administrators see the premium label without an active membership', () => {
  globalThis.testMember = { ...subscriber('expired'), role: 'admin' }
  assert.ok(renderToStaticMarkup(React.createElement(components.PremiumBadge)).includes('PREMIUM'))
  globalThis.testMember = { ...subscriber('inactive'), role: 'superadmin' }
  assert.ok(renderToStaticMarkup(React.createElement(components.PremiumBadge)).includes('PREMIUM'))
  globalThis.testMember = subscriber('inactive')
  assert.equal(renderToStaticMarkup(React.createElement(components.PremiumBadge)), '')
})

test('profile menu stays inside the phone viewport when the trigger is not at the screen edge', () => {
  const overflow = helpers.placeProfileMenu({
    triggerTop: 48,
    triggerRight: 180,
    triggerBottom: 92,
    viewportWidth: 320,
    viewportHeight: 700,
  })
  assert.ok(overflow.left >= 8)
  assert.ok(overflow.left + overflow.width <= 312)
  const docked = helpers.placeProfileMenu({
    triggerTop: 48,
    triggerRight: 304,
    triggerBottom: 92,
    viewportWidth: 390,
    viewportHeight: 844,
    insetTop: 47,
    insetBottom: 34,
  })
  assert.ok(docked.left >= 8)
  assert.ok(docked.left + docked.width <= 382)
  assert.ok(docked.top >= 47)
  const low = helpers.placeProfileMenu({
    triggerTop: 760,
    triggerRight: 304,
    triggerBottom: 804,
    viewportWidth: 390,
    viewportHeight: 844,
    insetBottom: 34,
    menuHeight: 280,
  })
  assert.ok(low.top + Math.min(280, low.maxHeight) <= 844 - 34)
  assert.ok(low.top < 760)
})

test('membership account information never renders private administrative notes', () => {
  globalThis.testMember = subscriber('active')
  globalThis.testMember.subscription.admin_note = 'PRIVATE ADMIN NOTE'
  const markup = renderToStaticMarkup(React.createElement(components.MembershipInfo))
  assert.ok(markup.includes('Lifetime membership'))
  assert.equal(markup.includes('PRIVATE ADMIN NOTE'), false)
})
