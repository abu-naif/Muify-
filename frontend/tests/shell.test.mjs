import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

const shellPath = fileURLToPath(new URL('../src/components/Shell.tsx', import.meta.url))
const searchPath = fileURLToPath(new URL('../src/pages/Search.tsx', import.meta.url))
const musicPath = fileURLToPath(new URL('../src/components/music.tsx', import.meta.url))
const bundle = await rolldown({
  input: { shell: shellPath, search: searchPath, music: musicPath },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-router-dom'],
  plugins: [{
    name: 'shell-test-boundaries',
    resolveId(source, importer) {
      if (importer?.endsWith('Shell.tsx') && ['../pages/Library', '../pages/Search', '../pages/Downloads', '../pages/More'].includes(source)) return { id: source, external: true }
      if (source.endsWith('/api') || source === '../api') return '\0api'
      if (source.endsWith('/cache') || source === '../cache') return '\0cache'
      if (source.endsWith('/player') || source === '../player') return '\0player'
      if (source.endsWith('/session') || source === '../session') return '\0session'
      if (source.endsWith('/useCachedQuery')) return '\0query'
    },
    load(id) {
      if (id === '\0api') return 'export function api(){return Promise.reject(new Error("SSR must not fetch"))}'
      if (id === '\0cache') return 'export function invalidate(){} export function prefetch(){} export function peek(){return undefined} export function fetchQuery(){return Promise.resolve(null)} export function query(){return {cached:undefined,fresh:Promise.resolve(undefined)}}'
      if (id === '\0session') return 'export const useSession=selector=>selector({user:globalThis.testUser,logout:async()=>{}})'
      if (id === '\0query') return 'export function useCachedQuery(){return {data:{playlists:[],history:[],announcement:"",dailyMix:[],weekly:[],recent:[],hero:null},error:"",pending:false}}'
      if (id === '\0player') return `const state=${JSON.stringify({
        queue: [{ id: '1', videoId: 'v', title: 'Blue', artist: 'Ada', album: 'Sky', duration: 125, artworkUrl: '', status: 'ready' }],
        index: 0, playing: true, waiting: false, pending: null, error: '', currentTime: 3, duration: 125, bufferedRanges: [], volume: 0.8, shuffle: false, repeat: 'off',
      })};
      export function usePlayer(selector){return selector?selector(state):state}
      usePlayer.getState=()=>Object.assign({}, state, {toggle(){},playTracks(){},previous(){},next(){},seek(){},setVolume(){},toggleShuffle(){},cycleRepeat(){},stopForAccess(){}})`
    },
  }],
})
const { output } = await bundle.generate({ format: 'esm' })
await bundle.close()
const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
const dir = await mkdtemp(fileURLToPath(new URL('../.shell-test-', import.meta.url)))
let shell, search, music
try {
  for (const chunk of output) if (chunk.type === 'chunk') await writeFile(`${dir}/${chunk.fileName}`, chunk.code)
  const entry = (name) => output.find((chunk) => chunk.type === 'chunk' && chunk.name === name && chunk.isEntry).fileName
  shell = await import(`${dir}/${entry('shell')}`)
  search = await import(`${dir}/${entry('search')}`)
  music = await import(`${dir}/${entry('music')}`)
} finally {
  await rm(dir, { recursive: true, force: true })
}

const track = { id: '1', videoId: 'v', title: 'Blue', artist: 'Ada', album: 'Sky', duration: 125, artworkUrl: '', status: 'ready' }
globalThis.testUser = { id: 'admin', username: 'ada', displayName: 'Ada', role: 'admin', avatarUrl: '', subscription: null }

test('search takes the header slot and the player stays in the layout flow', () => {
  const markup = renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/'] }, React.createElement(shell.Shell)))
  assert.ok(markup.includes('href="/search"'))
  assert.equal(markup.includes('aria-label="Settings"'), false)
  assert.ok(markup.includes('aria-label="Profile menu"'))
  assert.equal(markup.includes('PREMIUM'), false)
  assert.ok(markup.includes('safe-bottom') && markup.includes('grid shrink-0 grid-cols-4'))
  assert.equal(markup.includes('fixed inset-x-0'), false)
  assert.equal(markup.includes('fixed inset-x-2'), false)
  assert.ok(markup.includes('apk-mini-player shrink-0'))
  assert.ok(markup.includes('Blue'))
  assert.equal(markup.includes('Close search'), false)
  assert.equal(markup.includes('Search songs, artists, albums'), false)
  assert.equal(markup.includes('Paste a link'), false)
})

test('search is a full-screen field and song rows keep their duration', () => {
  const markup = renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/search?q=Blue'] }, React.createElement(search.SearchPage, { onClose() {}, active: false })))
  assert.ok(markup.includes('aria-label="Close search"'))
  assert.ok(markup.includes('Songs, artists, albums'))
  assert.ok(markup.includes('value="Blue"'))
  assert.equal(markup.includes('Paste a link'), false)
  assert.equal(markup.includes('YouTube link'), false)
  const shown = renderToStaticMarkup(React.createElement(music.TrackRow, { track, showTime: true }))
  const hidden = renderToStaticMarkup(React.createElement(music.TrackRow, { track }))
  assert.ok(shown.includes('2:05'))
  assert.equal(shown.includes('hidden sm:inline'), false)
  assert.ok(hidden.includes('hidden sm:inline'))
})
