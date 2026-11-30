import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isKeptPath, keyboardOpen, pageQueries, searchHref } from '../src/nav.ts'

test('main sections stay mounted and search opens a route', () => {
  assert.equal(isKeptPath('/'), true)
  assert.equal(isKeptPath('/library'), true)
  assert.equal(isKeptPath('/downloads'), true)
  assert.equal(isKeptPath('/explore'), true)
  assert.equal(isKeptPath('/search'), false)
  assert.equal(isKeptPath('/playlist/1'), false)
  assert.equal(searchHref(), '/search')
  assert.equal(searchHref('  '), '/search')
  assert.equal(searchHref('jazz piano'), '/search?q=jazz%20piano')
  assert.deepEqual(pageQueries('/'), ['/api/home'])
  assert.deepEqual(pageQueries('/library'), ['/api/tracks', '/api/playlists'])
  assert.deepEqual(pageQueries('/explore'), ['/api/explore'])
  assert.deepEqual(pageQueries('/downloads'), [])
  assert.deepEqual(pageQueries('/playlist/1'), [])
})

test('a software keyboard is distinct from a shrinking browser chrome', () => {
  assert.equal(keyboardOpen(500, 800, true), true)
  assert.equal(keyboardOpen(700, 780, true), false)
  assert.equal(keyboardOpen(500, 800, false), false)
  assert.equal(keyboardOpen(800, 800, true), false)
})
