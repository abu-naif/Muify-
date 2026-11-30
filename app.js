const IDLE_MS = 30 * 60 * 1000;
const SESSION_CACHE = 'senak-session-v7';
const OFFLINE_CACHE = 'senak-offline-v7';
const THEME_KEY = 'senak-theme';
const OFFLINE_META_KEY = 'senak-offline-meta';
const PLAYBACK_KEY = 'senak-playback';
const LIBRARY_KEY = 'senak-library-cache';
const CATALOG_KEY = 'senak-catalog-cache';
const USER_KEY = 'senak-last-user';
const accountLabel = document.getElementById('account-label');
const authView = document.getElementById('auth-view');
const authForm = document.getElementById('auth-form');
const authUsername = document.getElementById('auth-username');
const authPassword = document.getElementById('auth-password');
const authSubmit = document.getElementById('auth-submit');
const authStatus = document.getElementById('auth-status');
const authTabLogin = document.getElementById('auth-tab-login');
const authTabSignup = document.getElementById('auth-tab-signup');
const logoutBtn = document.getElementById('logout-btn');
const logoutHint = document.getElementById('logout-hint');
const logoutDialog = document.getElementById('logout-dialog');
const logoutDialogScrim = document.getElementById('logout-dialog-scrim');
const logoutNo = document.getElementById('logout-no');
const logoutYes = document.getElementById('logout-yes');
const logoutDialogCopy = document.getElementById('logout-dialog-copy');
let logoutDialogOpen = false;
let logoutDialogToken = 0;
const refreshBtn = document.getElementById('refresh-btn');
const statusEl = document.getElementById('status');
const libraryEl = document.getElementById('library');
const libraryCount = document.getElementById('library-count');
const songSearch = document.getElementById('song-search');
const searchHint = document.getElementById('search-hint');
const searchClear = document.getElementById('search-clear');
const libraryHeading = document.getElementById('library-heading');
const heroPanel = document.getElementById('hero-panel');
const loadSongToggle = document.getElementById('load-song-toggle');
const loadSongBody = document.getElementById('load-song-body');
const form = document.getElementById('add-form');
const urlInput = document.getElementById('song-url');
const addBtn = document.getElementById('add-btn');
const playerPanel = document.getElementById('player-panel');
const miniPlayer = document.getElementById('mini-player');
const miniOpen = document.getElementById('mini-open');
const miniToggle = document.getElementById('mini-toggle');
const miniTitle = document.getElementById('mini-title');
const miniMeta = document.getElementById('mini-meta');
const player = document.getElementById('player');
const nowTitle = document.getElementById('now-title');
const nowMeta = document.getElementById('now-meta');
const cacheNote = document.getElementById('cache-note');
const downloadBtn = document.getElementById('download-btn');
const collapseBtn = document.getElementById('collapse-btn');
const installBtn = document.getElementById('install-btn');
const menu = document.getElementById('menu');
const menuBtn = document.getElementById('menu-btn');
const menuPanel = document.getElementById('menu-panel');
const offlineList = document.getElementById('offline-list');
const homeView = document.getElementById('home-view');
const downloadsView = document.getElementById('downloads-view');
const downloadsBtn = document.getElementById('downloads-btn');
const downloadsBack = document.getElementById('downloads-back');
const updateBanner = document.getElementById('update-banner');
const updateRefresh = document.getElementById('update-refresh');
const versionItem = document.getElementById('version-item');
const versionLabel = document.getElementById('version-label');
const versionHint = document.getElementById('version-hint');
// Keep in sync with start.py BUILD_ID. This is the build this JS file actually is.
const APP_BUILD = '87';
let menuCloseTimer = 0;
let allowUnload = false;
let detailSong = null;
let detailOpen = false;
let detailAnimToken = 0;
let loadSongOpen = false;
let loadSongFocusTimer = 0;
let loadSongAnimToken = 0;
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const themeBtn = document.getElementById('theme-btn');
const themeLabel = document.getElementById('theme-label');
const themeHint = document.getElementById('theme-hint');
const themeColorMeta = document.getElementById('theme-color');
const seek = document.getElementById('seek');
const timeCurrent = document.getElementById('time-current');
const timeTotal = document.getElementById('time-total');
const toggleBtn = document.getElementById('toggle-btn');
const backBtn = document.getElementById('back-btn');
const fwdBtn = document.getElementById('fwd-btn');
const volume = document.getElementById('volume');
const songDetail = document.getElementById('song-detail');
const songDetailScrim = document.getElementById('song-detail-scrim');
const detailClose = document.getElementById('detail-close');
const detailTitle = document.getElementById('detail-title');
const detailUploader = document.getElementById('detail-uploader');
const detailDuration = document.getElementById('detail-duration');
const detailSize = document.getElementById('detail-size');
const detailPlays = document.getElementById('detail-plays');
const detailSource = document.getElementById('detail-source');
const detailNote = document.getElementById('detail-note');
const detailPlay = document.getElementById('detail-play');
const detailPlayLabel = document.getElementById('detail-play-label');
const detailPlayHint = document.getElementById('detail-play-hint');

let songs = [];
let catalogSongs = [];
let catalogPromise = null;
let searchResults = null;
let searchQuery = '';
let searchTimer = 0;
let activeId = null;
let activeSong = null;
let objectUrl = null;
let idleTimer = null;
let deferredInstall = null;
let seeking = false;
let raf = 0;
let cacheWarm = null;
let playToken = 0;
let playerExpanded = false;
let offlineSaved = false;
let downloadBusy = false;
let updateReady = false;
let wantResume = false;
let bootDone = false;
let currentUser = null;
let authMode = 'login';

// setStatus: legacy Muify client behavior used by the previous single-file interface.
function setStatus(message, kind = '') {
  statusEl.textContent = message || '';
  statusEl.className = `status ${kind}`.trim();
}

// setIdleStatus: legacy Muify client behavior used by the previous single-file interface.
function setIdleStatus() {
  setStatus('');
}

// isDark: legacy Muify client behavior used by the previous single-file interface.
function isDark() {
  return document.documentElement.classList.contains('dark');
}

// applyTheme: legacy Muify client behavior used by the previous single-file interface.
function applyTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  localStorage.removeItem('songkeep-theme');
  if (themeLabel) themeLabel.textContent = dark ? 'Light mode' : 'Dark mode';
  if (themeHint) themeHint.textContent = dark ? 'Switch back to green-light look' : 'Use the green night look';
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', dark ? '#111714' : '#1A5C4A');
  }
}

// menuIsOpen: legacy Muify client behavior used by the previous single-file interface.
function menuIsOpen() {
  return menuBtn?.getAttribute('aria-expanded') === 'true';
}

// setMenuOpen: legacy Muify client behavior used by the previous single-file interface.
function setMenuOpen(open) {
  if (!menuPanel || !menuBtn) return;
  window.clearTimeout(menuCloseTimer);
  menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    menuPanel.hidden = false;
    // Force a layout pass so the open transition actually plays.
    void menuPanel.offsetWidth;
    menuPanel.classList.add('is-open');
    return;
  }
  menuPanel.classList.remove('is-open');
  menuCloseTimer = window.setTimeout(() => {
    if (!menuIsOpen()) menuPanel.hidden = true;
  }, 200);
}

// readOfflineMeta: legacy Muify client behavior used by the previous single-file interface.
function readOfflineMeta() {
  try {
    // raw: legacy Muify client behavior used by the previous single-file interface.
    const raw = localStorage.getItem(OFFLINE_META_KEY) || localStorage.getItem('songkeep-offline-meta') || '{}';
    return JSON.parse(raw) || {};
  } catch (_) {
    return {};
  }
}

// writeOfflineMeta: legacy Muify client behavior used by the previous single-file interface.
function writeOfflineMeta(meta) {
  localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(meta));
}

// rememberOfflineMeta: legacy Muify client behavior used by the previous single-file interface.
function rememberOfflineMeta(song) {
  if (!song?.id) return;
  const meta = readOfflineMeta();
  meta[song.id] = {
    id: song.id,
    title: song.title,
    uploader: song.uploader || 'YouTube',
    bytes: song.bytes || 0,
    audioUrl: song.audioUrl,
  };
  writeOfflineMeta(meta);
}

// forgetOfflineMeta: legacy Muify client behavior used by the previous single-file interface.
function forgetOfflineMeta(songId) {
  const meta = readOfflineMeta();
  delete meta[songId];
  writeOfflineMeta(meta);
}

// listOfflineSongIds: legacy Muify client behavior used by the previous single-file interface.
async function listOfflineSongIds() {
  if (!('caches' in window)) return [];
  const cache = await caches.open(OFFLINE_CACHE);
  const keys = await cache.keys();
  const ids = [];
  for (const request of keys) {
    // match: legacy Muify client behavior used by the previous single-file interface.
    const match = request.url.match(/\/api\/songs\/([0-9a-f]{32})\/audio/);
    if (match) ids.push(match[1]);
  }
  return [...new Set(ids)];
}

// navView: legacy Muify client behavior used by the previous single-file interface.
function navView() {
  return history.state?.senak || 'home';
}

// pushNav: legacy Muify client behavior used by the previous single-file interface.
function pushNav(view) {
  if (navView() === view) return;
  history.pushState({ senak: view }, '');
}

// replaceNav: legacy Muify client behavior used by the previous single-file interface.
function replaceNav(view) {
  history.replaceState({ senak: view }, '');
}

// showHomeView: legacy Muify client behavior used by the previous single-file interface.
function showHomeView({ fromHistory = false } = {}) {
  if (homeView) homeView.hidden = false;
  if (downloadsView) downloadsView.hidden = true;
  // Keep the bottom player bar if a song is already loaded.
  showShelfWithMini({ fromHistory: true });
  if (!fromHistory && (navView() === 'downloads' || navView() === 'player')) {
    history.back();
    return;
  }
}

// showDownloadsView: legacy Muify client behavior used by the previous single-file interface.
async function showDownloadsView({ fromHistory = false } = {}) {
  setMenuOpen(false);
  if (homeView) homeView.hidden = true;
  if (downloadsView) downloadsView.hidden = false;
  // Same as the shelf: keep playback and show the mini bar while browsing.
  if (activeSong) showShelfWithMini({ fromHistory: true });
  if (!fromHistory) pushNav('downloads');
  await renderOfflineList();
}

// renderOfflineList: legacy Muify client behavior used by the previous single-file interface.
async function renderOfflineList() {
  if (!offlineList) return;
  const ids = await listOfflineSongIds();
  const meta = readOfflineMeta();
  const fragment = document.createDocumentFragment();
  if (!ids.length) {
    const empty = document.createElement('p');
    empty.className = 'offline-empty';
    empty.textContent = 'No offline songs yet. Open a song and tap the download icon.';
    fragment.appendChild(empty);
  } else {
    for (const id of ids) {
      // song: legacy Muify client behavior used by the previous single-file interface.
      const song = songs.find((row) => row.id === id) || meta[id] || {
        id,
        title: `Song ${id.slice(0, 8)}`,
        uploader: 'Offline',
        bytes: 0,
        audioUrl: `/api/songs/${id}/audio`,
      };
      if (!meta[id] && song.title) rememberOfflineMeta(song);
      const row = document.createElement('div');
      row.className = 'offline-row';
      const copy = document.createElement('div');
      copy.className = 'offline-copy';
      const title = document.createElement('strong');
      title.textContent = song.title;
      const detail = document.createElement('small');
      detail.textContent = `${song.uploader || 'YouTube'}${song.bytes ? ` · ${formatBytes(song.bytes)}` : ''}`;
      copy.append(title, detail);
      const actions = document.createElement('div');
      actions.className = 'offline-actions';
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'play';
      playBtn.textContent = song.id === activeId && !player.paused ? 'Playing' : 'Play';
      playBtn.addEventListener('click', () => loadAndPlay({
        ...song,
        audioUrl: song.audioUrl || `/api/songs/${id}/audio`,
        duration: song.duration || 0,
        mime: song.mime || 'audio/mp4',
      }));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger';
      remove.textContent = 'Delete';
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        await removeOfflineSong(id, song.title);
      });
      actions.append(playBtn, remove);
      row.append(copy, actions);
      fragment.appendChild(row);
    }
  }
  offlineList.replaceChildren(fragment);
}

// removeOfflineSong: legacy Muify client behavior used by the previous single-file interface.
async function removeOfflineSong(songId, title = 'this song') {
  await dropNamedCache(OFFLINE_CACHE, songId);
  forgetOfflineMeta(songId);
  if (activeSong?.id === songId) {
    offlineSaved = false;
    setDownloadUi({saved: false, note: 'Offline copy removed from this phone.'});
  }
  await renderOfflineList();
  setStatus(`Removed offline copy of “${title}”. Song keeps playing if it was already loaded.`, 'ok');
}

const BUILD_KEY = 'senak-build';
const RESUME_PAUSED_KEY = 'senak-resume-paused';

// markPlaybackPausedForReload: legacy Muify client behavior used by the previous single-file interface.
function markPlaybackPausedForReload() {
  // After Refresh / update reload, never auto-start — stay paused until the user plays.
  try {
    sessionStorage.setItem(RESUME_PAUSED_KEY, '1');
  } catch (_) { /* ignore */ }
  try {
    const saved = readPlaybackState();
    if (!saved?.song) return;
    storageWrite(playbackStorageKey(), JSON.stringify({
      ...saved,
      playing: false,
      position: Number.isFinite(player?.currentTime) ? player.currentTime : (saved.position || 0),
      expanded: false,
      savedAt: Date.now(),
    }));
  } catch (_) { /* ignore */ }
}

// consumeForcePausedResume: legacy Muify client behavior used by the previous single-file interface.
function consumeForcePausedResume() {
  let forced = false;
  try {
    forced = sessionStorage.getItem(RESUME_PAUSED_KEY) === '1';
    if (forced) sessionStorage.removeItem(RESUME_PAUSED_KEY);
  } catch (_) { /* ignore */ }
  try {
    const url = new URL(location.href);
    if (url.searchParams.has('_refresh')) {
      forced = true;
      url.searchParams.delete('_refresh');
      history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch (_) { /* ignore */ }
  return forced;
}

// showUpdateBanner: legacy Muify client behavior used by the previous single-file interface.
function showUpdateBanner() {
  updateReady = true;
  if (updateBanner) updateBanner.hidden = false;
  document.body.classList.add('has-update');
}

// hideUpdateBanner: legacy Muify client behavior used by the previous single-file interface.
function hideUpdateBanner() {
  updateReady = false;
  if (updateBanner) updateBanner.hidden = true;
  document.body.classList.remove('has-update');
}

// paintVersionMenu: legacy Muify client behavior used by the previous single-file interface.
function paintVersionMenu(serverBuild = '') {
  if (versionLabel) versionLabel.textContent = `Version ${APP_BUILD}`;
  if (!versionHint || !versionItem) return;
  versionItem.classList.remove('is-latest', 'is-stale');
  if (!serverBuild) {
    versionHint.textContent = 'Could not check for updates';
    return;
  }
  if (serverBuild === APP_BUILD) {
    versionItem.classList.add('is-latest');
    versionHint.textContent = 'Latest update installed';
    return;
  }
  versionItem.classList.add('is-stale');
  versionHint.textContent = `Update available (server ${serverBuild}) — tap Refresh`;
}

// fetchBuildId: legacy Muify client behavior used by the previous single-file interface.
async function fetchBuildId() {
  // response: legacy Muify client behavior used by the previous single-file interface.
  const response = await fetch('/api/version', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {'Accept': 'application/json'},
  });
  if (!response.ok) throw new Error('version check failed');
  const data = await response.json();
  return String(data.build || '');
}

// checkForAppUpdate: legacy Muify client behavior used by the previous single-file interface.
async function checkForAppUpdate() {
  // Compare the JS build actually running with the server BUILD_ID.
  paintVersionMenu();
  try {
    const build = await fetchBuildId();
    paintVersionMenu(build);
    if (!build) {
      hideUpdateBanner();
      return;
    }
    localStorage.setItem(BUILD_KEY, APP_BUILD);
    if (build !== APP_BUILD) showUpdateBanner();
    else hideUpdateBanner();
  } catch (_) {
    paintVersionMenu();
    /* ignore offline/version probe failures */
  }
}

// clearAppShellCaches: legacy Muify client behavior used by the previous single-file interface.
async function clearAppShellCaches() {
  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('senak-shell') || key.startsWith('songkeep-shell'))
          .map((key) => caches.delete(key)),
      );
    } catch (_) { /* ignore */ }
  }
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    } catch (_) { /* ignore */ }
  }
}

// applyWaitingUpdate: legacy Muify client behavior used by the previous single-file interface.
async function applyWaitingUpdate() {
  // Intentional refresh must not get blocked by the playing-audio beforeunload guard,
  // and must bypass the service-worker shell cache or phones keep the old build.
  allowUnload = true;
  try { player.pause(); } catch (_) { /* ignore */ }
  wantResume = false;
  userPaused = true;
  markPlaybackPausedForReload();
  savePlaybackState();
  setStatus('Refreshing…', 'ok');
  try {
    const build = await fetchBuildId();
    if (build) localStorage.setItem(BUILD_KEY, build);
  } catch (_) { /* still reload */ }
  hideUpdateBanner();
  try {
    await clearAppShellCaches();
  } catch (_) { /* still reload */ }
  const url = new URL(location.href);
  url.searchParams.set('v', APP_BUILD);
  url.searchParams.set('_refresh', String(Date.now()));
  location.replace(`${url.pathname}${url.search}${url.hash}`);
}

applyTheme(isDark());
menuBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  setMenuOpen(!menuIsOpen());
});
themeBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  applyTheme(!isDark());
});
refreshBtn?.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  setMenuOpen(false);
  try { player.pause(); } catch (_) { /* ignore */ }
  wantResume = false;
  userPaused = true;
  markPlaybackPausedForReload();
  savePlaybackState();
  // Full reload; also activates a waiting update if one exists.
  applyWaitingUpdate().catch(() => {
    allowUnload = true;
    markPlaybackPausedForReload();
    location.reload();
  });
});
downloadsBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  showDownloadsView();
});
downloadsBack?.addEventListener('click', () => {
  if (navView() === 'downloads') history.back();
  else showHomeView({ fromHistory: true });
});
updateRefresh?.addEventListener('click', () => applyWaitingUpdate());
document.addEventListener('click', (event) => {
  if (!menuIsOpen()) return;
  if (event.target.closest?.('#menu')) return;
  setMenuOpen(false);
});

// formatBytes: legacy Muify client behavior used by the previous single-file interface.
function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// formatDuration: legacy Muify client behavior used by the previous single-file interface.
function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

let apiController = new AbortController();

// renewApiController: legacy Muify client behavior used by the previous single-file interface.
function renewApiController() {
  try { apiController.abort(); } catch (_) { /* ignore */ }
  apiController = new AbortController();
}

// isAbortError: legacy Muify client behavior used by the previous single-file interface.
function isAbortError(error) {
  return error?.name === 'AbortError';
}

// api: legacy Muify client behavior used by the previous single-file interface.
async function api(path, options = {}) {
  // Phones freeze a fetch when the app is backgrounded and never resume it.
  // The controller is replaced on return so a new request can run.
  const signal = options.signal || apiController.signal;
  let response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', ...(options.headers || {})},
      ...options,
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      const aborted = new Error('Request interrupted');
      aborted.name = 'AbortError';
      throw aborted;
    }
    throw error;
  }
  // data: legacy Muify client behavior used by the previous single-file interface.
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/api/login' && path !== '/api/signup') {
    showAuth(data.error || 'Sign in to use your library.');
  }
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// libraryStorageKey: legacy Muify client behavior used by the previous single-file interface.
function libraryStorageKey(user = currentUser) {
  return user?.id ? `${LIBRARY_KEY}:${user.id}` : LIBRARY_KEY;
}

// playbackStorageKey: legacy Muify client behavior used by the previous single-file interface.
function playbackStorageKey(user = currentUser) {
  return user?.id ? `${PLAYBACK_KEY}:${user.id}` : PLAYBACK_KEY;
}

// readLastUser: legacy Muify client behavior used by the previous single-file interface.
function readLastUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch (_) {
    return null;
  }
}

// writeLastUser: legacy Muify client behavior used by the previous single-file interface.
function writeLastUser(user) {
  try {
    if (user?.id) localStorage.setItem(USER_KEY, JSON.stringify({
      id: user.id,
      username: user.username,
      displayName: user.displayName || user.username,
    }));
    else localStorage.removeItem(USER_KEY);
  } catch (_) { /* ignore quota */ }
}

// storageRead: legacy Muify client behavior used by the previous single-file interface.
function storageRead(key) {
  try {
    return localStorage.getItem(key) || sessionStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

// storageWrite: legacy Muify client behavior used by the previous single-file interface.
function storageWrite(key, value) {
  try {
    localStorage.setItem(key, value);
    sessionStorage.removeItem(key);
  } catch (_) {
    try { sessionStorage.setItem(key, value); } catch (_) { /* ignore */ }
  }
}

// storageClear: legacy Muify client behavior used by the previous single-file interface.
function storageClear(key) {
  try { localStorage.removeItem(key); } catch (_) { /* ignore */ }
  try { sessionStorage.removeItem(key); } catch (_) { /* ignore */ }
}

// setAuthStatus: legacy Muify client behavior used by the previous single-file interface.
function setAuthStatus(message, kind = '') {
  if (!authStatus) return;
  authStatus.textContent = message || '';
  authStatus.className = `status ${kind}`.trim();
}

// setAuthMode: legacy Muify client behavior used by the previous single-file interface.
function setAuthMode(mode) {
  authMode = mode === 'signup' ? 'signup' : 'login';
  authTabLogin?.classList.toggle('is-on', authMode === 'login');
  authTabSignup?.classList.toggle('is-on', authMode === 'signup');
  if (authPassword) authPassword.autocomplete = authMode === 'signup' ? 'new-password' : 'current-password';
  if (authSubmit) authSubmit.textContent = authMode === 'signup' ? 'Create account' : 'Sign in';
  setAuthStatus('');
}

// showAuth: legacy Muify client behavior used by the previous single-file interface.
function showAuth(message = '') {
  if (activeId || activeSong) resetPlayerLocal();
  else storageClear(playbackStorageKey());
  writeLastUser(null);
  currentUser = null;
  if (menu) menu.hidden = true;
  if (authView) authView.hidden = false;
  if (homeView) homeView.hidden = true;
  if (downloadsView) downloadsView.hidden = true;
  if (accountLabel) accountLabel.textContent = 'Private library';
  document.body.classList.remove('has-mini', 'player-open');
  if (miniPlayer) {
    miniPlayer.classList.remove('is-visible');
    miniPlayer.hidden = true;
  }
  setAuthStatus(message, message ? 'error' : '');
}

// showSignedIn: legacy Muify client behavior used by the previous single-file interface.
function showSignedIn(user) {
  currentUser = user;
  if (authView) authView.hidden = true;
  if (homeView) homeView.hidden = false;
  if (accountLabel) accountLabel.textContent = user.displayName || user.username;
  if (logoutHint) logoutHint.textContent = `@${user.username}`;
}

// syncTransportIcons: legacy Muify client behavior used by the previous single-file interface.
function syncTransportIcons(playing) {
  // Playing => pause icon (tap to pause). Paused => play icon (tap to play).
  toggleBtn.classList.toggle('is-playing', playing);
  miniToggle.classList.toggle('is-playing', playing);
  toggleBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  miniToggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
}

// setPlayingUi: legacy Muify client behavior used by the previous single-file interface.
function setPlayingUi(playing) {
  playerPanel.classList.toggle('is-playing', playing);
  syncTransportIcons(playing);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }
  savePlaybackState();
}

// savePlaybackState: legacy Muify client behavior used by the previous single-file interface.
function savePlaybackState() {
  if (!activeSong) {
    storageClear(playbackStorageKey());
    return;
  }
  storageWrite(playbackStorageKey(), JSON.stringify({
    song: activeSong,
    position: player.currentTime || 0,
    playing: !player.paused && !player.ended,
    expanded: playerExpanded,
    savedAt: Date.now(),
  }));
}

// readPlaybackState: legacy Muify client behavior used by the previous single-file interface.
function readPlaybackState(user = currentUser) {
  try {
    return JSON.parse(storageRead(playbackStorageKey(user)) || 'null');
  } catch (_) {
    return null;
  }
}

// cacheLibrary: legacy Muify client behavior used by the previous single-file interface.
function cacheLibrary(list) {
  storageWrite(libraryStorageKey(), JSON.stringify({songs: list, savedAt: Date.now()}));
}

// catalogStorageKey: legacy Muify client behavior used by the previous single-file interface.
function catalogStorageKey(user = currentUser) {
  return user?.id ? `${CATALOG_KEY}:${user.id}` : CATALOG_KEY;
}

// cacheCatalog: legacy Muify client behavior used by the previous single-file interface.
function cacheCatalog(list) {
  storageWrite(catalogStorageKey(), JSON.stringify({songs: list, savedAt: Date.now()}));
}

// readCachedCatalog: legacy Muify client behavior used by the previous single-file interface.
function readCachedCatalog(user = currentUser) {
  try {
    const raw = JSON.parse(storageRead(catalogStorageKey(user)) || 'null');
    return Array.isArray(raw?.songs) ? raw.songs : null;
  } catch (_) {
    return null;
  }
}

// readCachedLibrary: legacy Muify client behavior used by the previous single-file interface.
function readCachedLibrary(user = currentUser) {
  try {
    const raw = JSON.parse(storageRead(libraryStorageKey(user)) || 'null');
    return Array.isArray(raw?.songs) ? raw.songs : null;
  } catch (_) {
    return null;
  }
}

// bindMediaSession: legacy Muify client behavior used by the previous single-file interface.
function bindMediaSession(song) {
  if (!('mediaSession' in navigator) || !song) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title,
    artist: song.uploader || 'Muify',
    album: 'Muify',
    artwork: [
      {src: '/icons/icon-192.png?v=81', sizes: '192x192', type: 'image/png'},
      {src: '/icons/icon-512.png?v=81', sizes: '512x512', type: 'image/png'},
    ],
  });
  navigator.mediaSession.playbackState = player.paused ? 'paused' : 'playing';
}

let playerAnimToken = 0;
let userPaused = false;

// prefersReducedMotion: legacy Muify client behavior used by the previous single-file interface.
function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

// isActivelyPlaying: legacy Muify client behavior used by the previous single-file interface.
function isActivelyPlaying() {
  return Boolean(player.src && !player.paused && !player.ended);
}

let keepAliveTimer = 0;
let bgPauseStreak = 0;
let lastBgPauseAt = 0;
// clearKeepAlive: legacy Muify client behavior used by the previous single-file interface.
function clearKeepAlive() {
  if (keepAliveTimer) {
    clearTimeout(keepAliveTimer);
    keepAliveTimer = 0;
  }
}

// keepPlayingInBackground: legacy Muify client behavior used by the previous single-file interface.
function keepPlayingInBackground() {
  if (userPaused || !wantResume || !player.src || player.ended) return;
  clearKeepAlive();
  // tryPlay: legacy Muify client behavior used by the previous single-file interface.
  const tryPlay = (attempt) => {
    if (userPaused || !wantResume || player.ended || !player.src) return;
    if (!player.paused) {
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      return;
    }
    // Must kick play() in the same turn as iOS auto-pause when possible.
    // Timers may not run while the PWA is suspended.
    const started = player.play();
    if (started && typeof started.then === 'function') {
      started.then(() => {
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      }).catch(() => {
        if (attempt < 8) {
          keepAliveTimer = window.setTimeout(() => tryPlay(attempt + 1), 120 * (attempt + 1));
        }
      });
      return;
    }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
  };
  tryPlay(0);
}

let lastMediaPosition = 0;
// updateMediaPosition: legacy Muify client behavior used by the previous single-file interface.
function updateMediaPosition() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const now = Date.now();
  if (now - lastMediaPosition < 5000) return;
  lastMediaPosition = now;
  try {
    const duration = Number(player.duration);
    if (!Number.isFinite(duration) || duration <= 0) return;
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: player.playbackRate || 1,
      position: Math.min(Math.max(0, player.currentTime || 0), duration),
    });
  } catch (_) { /* ignore unsupported states */ }
}

// playbackUrl: legacy Muify client behavior used by the previous single-file interface.
function playbackUrl(song, {withToken = true} = {}) {
  if (!song?.id) return song?.audioUrl || '';
  // base: legacy Muify client behavior used by the previous single-file interface.
  const base = `/api/songs/${song.id}/audio`;
  if (!withToken) return base;
  try {
    const raw = song.audioUrl || base;
    const parsed = new URL(raw, location.origin);
    const token = parsed.searchParams.get('t');
    if (token) return `${base}?t=${encodeURIComponent(token)}`;
  } catch (_) { /* ignore */ }
  return base;
}

// unlockAudioElement: legacy Muify client behavior used by the previous single-file interface.
function unlockAudioElement() {
  // Prime the element inside a user gesture so a later network play can make sound on iPhone.
  try {
    player.muted = false;
    player.playsInline = true;
    const kick = player.play();
    if (kick && typeof kick.then === 'function') {
      kick.then(() => {
        if (!wantResume || userPaused) {
          try { player.pause(); } catch (_) { /* ignore */ }
        }
      }).catch(() => {});
    }
  } catch (_) { /* ignore */ }
}

// beginSong: legacy Muify client behavior used by the previous single-file interface.
function beginSong(song) {
  // Must run in the tap, before any await, or iPhone refuses to play.
  audioRetry = 0;
  revokeObjectUrl();
  userPaused = false;
  wantResume = true;
  notePlayIntent();
  resetHeardAudio();
  player.muted = false;
  player.volume = 1;
  player.playsInline = true;
  try { player.setAttribute('playsinline', ''); } catch (_) { /* ignore */ }
  try { player.setAttribute('webkit-playsinline', ''); } catch (_) { /* ignore */ }
  // primary: legacy Muify client behavior used by the previous single-file interface.
  const primary = playbackUrl(song, {withToken: true});
  // fallback: legacy Muify client behavior used by the previous single-file interface.
  const fallback = playbackUrl(song, {withToken: false});
  player.preload = 'auto';
  // Keep a download that is already in progress. Replacing src starts the file over.
  if (player.getAttribute('src') !== primary || player.error) {
    player.src = primary;
  }
  // tryPlay: legacy Muify client behavior used by the previous single-file interface.
  const tryPlay = () => {
    if (userPaused || !wantResume) return Promise.resolve();
    const started = player.play();
    return started && typeof started.then === 'function' ? started : Promise.resolve();
  };
  // Kick play in this user-gesture turn, then again when enough data is buffered.
  const gesturePlay = tryPlay();
  // onReady: legacy Muify client behavior used by the previous single-file interface.
  const onReady = () => { tryPlay().catch(() => {}); };
  player.addEventListener('loadeddata', onReady, {once: true});
  player.addEventListener('canplay', onReady, {once: true});
  return gesturePlay.catch(async (error) => {
    // Cookie-only path often works when a saved token is stale.
    if (fallback && fallback !== primary && wantResume && !userPaused) {
      player.src = fallback;
      try {
        await tryPlay();
        return;
      } catch (_) { /* fall through */ }
    }
    // Last try after a short buffer wait (still counts as continuation of engagement).
    await new Promise((resolve) => {
      const timer = window.setTimeout(resolve, 700);
      player.addEventListener('canplay', () => {
        window.clearTimeout(timer);
        resolve();
      }, {once: true});
    });
    if (!wantResume || userPaused) throw error;
    await tryPlay();
  });
}

// refreshSongForPlay: legacy Muify client behavior used by the previous single-file interface.
async function refreshSongForPlay(song) {
  if (!song?.id) return song;
  try {
    // data: legacy Muify client behavior used by the previous single-file interface.
    const data = await api(`/api/songs/${song.id}`);
    if (data?.song?.audioUrl) {
      // fresh: legacy Muify client behavior used by the previous single-file interface.
      const fresh = {...song, ...data.song};
      // index: legacy Muify client behavior used by the previous single-file interface.
      const index = songs.findIndex((row) => row.id === song.id);
      if (index >= 0) {
        songs[index] = {...songs[index], ...data.song};
        cacheLibrary(songs);
      }
      return fresh;
    }
  } catch (_) { /* keep original */ }
  return song;
}

let audioRetry = 0;
// recoverAudio: legacy Muify client behavior used by the previous single-file interface.
async function recoverAudio() {
  if (!activeSong || userPaused || player.ended) return;
  const position = Number.isFinite(player.currentTime) ? player.currentTime : 0;
  notePlayIntent();
  resetHeardAudio();
  // Always prefer a real HTTP URL. Blob sources break iPhone background playback.
  audioRetry += 1;
  revokeObjectUrl();
  const fresh = audioRetry === 1 ? await refreshSongForPlay(activeSong) : activeSong;
  if (fresh) activeSong = fresh;
  player.src = playbackUrl(activeSong, {withToken: audioRetry === 1})
    || playbackUrl(activeSong, {withToken: false});
  const started = player.play();
  if (started) started.catch(() => {});
  // seekTo: legacy Muify client behavior used by the previous single-file interface.
  const seekTo = () => { try { player.currentTime = position; } catch (_) { /* ignore */ } };
  if (player.readyState >= 1) seekTo();
  else player.addEventListener('loadedmetadata', seekTo, {once: true});
  // Offline blob only as a last resort, and never on iPhone while we want background audio.
  if (IS_IOS || audioRetry < 2) return;
  const blob = await readBestLocalCopy(activeSong);
  if (!blob || userPaused || !wantResume) return;
  revokeObjectUrl();
  objectUrl = URL.createObjectURL(blob);
  player.src = objectUrl;
  const retry = player.play();
  if (retry) retry.catch(() => {});
  if (player.readyState >= 1) seekTo();
  else player.addEventListener('loadedmetadata', seekTo, {once: true});
}

// ensureStayDepth: legacy Muify client behavior used by the previous single-file interface.
function ensureStayDepth() {
  // Android back closes the PWA (and kills audio) when history is empty.
  // Keep one extra entry on the home screen while a song is playing.
  if (!isActivelyPlaying()) return;
  if (history.state?.senakStay) return;
  if (navView() !== 'home') return;
  history.pushState({ senak: 'home', senakStay: 1 }, '');
}

// releaseStayDepth: legacy Muify client behavior used by the previous single-file interface.
function releaseStayDepth() {
  if (!history.state?.senakStay) return;
  history.replaceState({ senak: history.state.senak || 'home' }, '');
}

// afterPaint: legacy Muify client behavior used by the previous single-file interface.
function afterPaint(fn) {
  requestAnimationFrame(() => requestAnimationFrame(fn));
}

// clearSheetInline: legacy Muify client behavior used by the previous single-file interface.
function clearSheetInline() {
  playerPanel.classList.remove('is-dragging');
  playerPanel.style.transform = '';
  playerPanel.style.transition = '';
  document.body.style.removeProperty('--player-drag');
}

// setSheetDragOffset: legacy Muify client behavior used by the previous single-file interface.
function setSheetDragOffset(y) {
  const height = Math.max(window.innerHeight, 1);
  // Rubber-band slightly if pulled up past the open position.
  const offset = y < 0 ? y * 0.18 : y;
  const progress = Math.min(1, Math.max(0, offset / (height * 0.55)));
  playerPanel.classList.add('is-dragging');
  playerPanel.style.transform = `translateY(${offset}px)`;
  document.body.style.setProperty('--player-drag', String(progress));
}

// showExpandedPlayer: legacy Muify client behavior used by the previous single-file interface.
function showExpandedPlayer({ fromHistory = false } = {}) {
  // Never animate detail closed under the player — that causes a jump.
  if (detailOpen || (songDetail && !songDetail.hidden)) dismissSongDetailInstant();
  const token = ++playerAnimToken;
  playerExpanded = true;
  clearSheetInline();
  playerPanel.hidden = false;
  // Start from below the screen, then slide up.
  playerPanel.classList.remove('is-open');
  document.body.classList.remove('has-mini');
  document.body.classList.add('player-open');
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  miniPlayer.classList.remove('is-visible');
  // hideMini: legacy Muify client behavior used by the previous single-file interface.
  const hideMini = () => {
    if (token !== playerAnimToken || !playerExpanded) return;
    miniPlayer.hidden = true;
  };
  if (prefersReducedMotion()) hideMini();
  else {
    miniPlayer.addEventListener('transitionend', hideMini, {once: true});
    setTimeout(hideMini, 420);
  }
  afterPaint(() => {
    if (token !== playerAnimToken) return;
    playerPanel.classList.add('is-open');
  });
  // Sync history without history.back() — Android back-swipe is horizontal.
  // Opening from song details replaces that entry so Back returns to the shelf.
  if (!fromHistory) {
    if (navView() === 'detail') replaceNav('player');
    else if (navView() !== 'player') pushNav('player');
  }
  savePlaybackState();
}

// showShelfWithMini: legacy Muify client behavior used by the previous single-file interface.
function showShelfWithMini({ fromHistory = false } = {}) {
  const token = ++playerAnimToken;
  playerExpanded = false;
  // Slide the sheet down (vertical only). Keep CSS transform transition —
  // clearing inline styles first would snap the sheet closed.
  clearSheetInline();
  // Bring the background to full scale first so removing the sheet does not jump.
  document.body.style.setProperty('--player-drag', '1');
  playerPanel.classList.remove('is-dragging', 'is-open');
  // Keep body.player-open until the slide finishes so shell opacity/scale ease out.

  const finishClose = () => {
    if (token !== playerAnimToken || playerExpanded) return;
    clearSheetInline();
    playerPanel.hidden = true;
    document.body.classList.remove('player-open');
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.removeProperty('--player-drag');
  };
  if (prefersReducedMotion()) finishClose();
  else {
    // onEnd: legacy Muify client behavior used by the previous single-file interface.
    const onEnd = (event) => {
      if (event.target !== playerPanel) return;
      if (event.propertyName && event.propertyName !== 'transform') return;
      finishClose();
    };
    playerPanel.addEventListener('transitionend', onEnd, {once: true});
    setTimeout(finishClose, 560);
  }

  if (activeId && activeSong) {
    miniTitle.textContent = activeSong.title;
    miniMeta.textContent = activeSong.uploader || 'Now playing';
    miniPlayer.hidden = false;
    document.body.classList.add('has-mini');
    // Reveal the mini bar after the sheet has started moving — avoids a double jump.
    window.setTimeout(() => {
      if (token !== playerAnimToken || playerExpanded) return;
      miniPlayer.classList.add('is-visible');
    }, prefersReducedMotion() ? 0 : 160);
  } else {
    miniPlayer.classList.remove('is-visible');
    miniPlayer.hidden = true;
    document.body.classList.remove('has-mini');
  }
  // Replace state instead of history.back() so Android does not swipe sideways.
  if (!fromHistory) {
    if (navView() === 'player' || navView() === 'detail') {
      replaceNav(downloadsView && !downloadsView.hidden ? 'downloads' : 'home');
    }
  } else if (navView() === 'detail') {
    // Leftover detail history after play — stay on the shelf.
    replaceNav(downloadsView && !downloadsView.hidden ? 'downloads' : 'home');
  }
  savePlaybackState();
}

// snapSheetOpen: legacy Muify client behavior used by the previous single-file interface.
function snapSheetOpen() {
  playerPanel.classList.remove('is-dragging');
  playerPanel.style.transition = 'transform .42s cubic-bezier(.2,.9,.22,1)';
  playerPanel.style.transform = 'translateY(0)';
  document.body.style.setProperty('--player-drag', '0');
  // done: legacy Muify client behavior used by the previous single-file interface.
  const done = () => {
    clearSheetInline();
    playerPanel.classList.add('is-open');
  };
  playerPanel.addEventListener('transitionend', (event) => {
    if (event.propertyName && event.propertyName !== 'transform') return;
    done();
  }, {once: true});
  setTimeout(done, 450);
}

// sheetDrag: legacy Muify client behavior used by the previous single-file interface.
const sheetDrag = {
  tracking: false,
  dragging: false,
  pointerId: null,
  startY: 0,
  startX: 0,
  offset: 0,
  lastY: 0,
  lastT: 0,
  velocity: 0,
  fromHandle: false,
};

// sheetDragIgnoreTarget: legacy Muify client behavior used by the previous single-file interface.
function sheetDragIgnoreTarget(target) {
  if (!(target instanceof Element)) return true;
  return Boolean(
    target.closest('button, a, input, textarea, select, label, .scrub, .transport, .download-card, .volume')
  );
}

// onSheetPointerDown: legacy Muify client behavior used by the previous single-file interface.
function onSheetPointerDown(event) {
  if (!playerExpanded || event.button != null && event.button !== 0) return;
  if (prefersReducedMotion()) return;
  // Pull down from anywhere on the player. Buttons and sliders stay tappable.
  if (sheetDragIgnoreTarget(event.target)) return;

  sheetDrag.tracking = true;
  sheetDrag.dragging = false;
  sheetDrag.pointerId = event.pointerId;
  sheetDrag.startY = event.clientY;
  sheetDrag.startX = event.clientX;
  sheetDrag.offset = 0;
  sheetDrag.lastY = event.clientY;
  sheetDrag.lastT = performance.now();
  sheetDrag.velocity = 0;
  sheetDrag.fromHandle = true;
}

// onSheetPointerMove: legacy Muify client behavior used by the previous single-file interface.
function onSheetPointerMove(event) {
  if (!sheetDrag.tracking || event.pointerId !== sheetDrag.pointerId) return;
  const dy = event.clientY - sheetDrag.startY;
  const dx = event.clientX - sheetDrag.startX;
  const now = performance.now();
  const dt = Math.max(now - sheetDrag.lastT, 1);

  if (!sheetDrag.dragging) {
    if (dy < 16 || Math.abs(dx) > dy) {
      if (dy < -12 || Math.abs(dx) > 28) sheetDrag.tracking = false;
      return;
    }
    sheetDrag.dragging = true;
    try { playerPanel.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
  }

  event.preventDefault();
  sheetDrag.velocity = (event.clientY - sheetDrag.lastY) / dt;
  sheetDrag.lastY = event.clientY;
  sheetDrag.lastT = now;
  sheetDrag.offset = Math.max(0, dy);
  setSheetDragOffset(sheetDrag.offset);
}

// onSheetPointerUp: legacy Muify client behavior used by the previous single-file interface.
function onSheetPointerUp(event) {
  if (!sheetDrag.tracking || event.pointerId !== sheetDrag.pointerId) return;
  const wasDragging = sheetDrag.dragging;
  const offset = sheetDrag.offset;
  const velocity = sheetDrag.velocity;
  sheetDrag.tracking = false;
  sheetDrag.dragging = false;
  sheetDrag.pointerId = null;
  try { playerPanel.releasePointerCapture(event.pointerId); } catch (_) { /* ignore */ }
  if (!wasDragging) return;

  const dismissDistance = Math.max(180, window.innerHeight * 0.34);
  const fastFling = velocity > 1.15 && offset > 140;
  if (offset > dismissDistance || fastFling) {
    // Keep current offset, then animate the rest of the way down via class remove.
    playerPanel.classList.remove('is-dragging');
    playerPanel.style.transition = 'transform .38s cubic-bezier(.22,.8,.2,1)';
    playerPanel.style.transform = `translateY(${Math.max(offset, window.innerHeight)}px)`;
    document.body.style.setProperty('--player-drag', '1');
    setTimeout(() => {
      clearSheetInline();
      showShelfWithMini();
      setStatus('Browse songs available to hear — tap the bar below to reopen the player.', 'ok');
    }, 280);
    return;
  }
  snapSheetOpen();
}

// onSheetPointerCancel: legacy Muify client behavior used by the previous single-file interface.
function onSheetPointerCancel(event) {
  if (!sheetDrag.tracking || event.pointerId !== sheetDrag.pointerId) return;
  sheetDrag.tracking = false;
  sheetDrag.dragging = false;
  sheetDrag.pointerId = null;
  if (playerExpanded) snapSheetOpen();
}

// applyNavFromHistory: legacy Muify client behavior used by the previous single-file interface.
function applyNavFromHistory() {
  const view = navView();
  if (view === 'player' && activeSong) {
    closeSongDetail({ fromHistory: true });
    showExpandedPlayer({ fromHistory: true });
    return;
  }
  if (view === 'detail' && detailSong) {
    openSongDetail(detailSong, { fromHistory: true });
    return;
  }
  if (view === 'downloads') {
    closeSongDetail({ fromHistory: true });
    showDownloadsView({ fromHistory: true });
    return;
  }
  if (playerExpanded) showShelfWithMini({ fromHistory: true });
  closeSongDetail({ fromHistory: true });
  showHomeView({ fromHistory: true });
}

// paintSongDetail: legacy Muify client behavior used by the previous single-file interface.
function paintSongDetail(song) {
  if (!songDetail || !song) return;
  detailSong = song;
  if (detailTitle) detailTitle.textContent = song.title || 'Untitled';
  if (detailUploader) detailUploader.textContent = song.uploader || 'YouTube';
  if (detailDuration) detailDuration.textContent = formatDuration(song.duration || 0);
  if (detailSize) detailSize.textContent = song.bytes ? formatBytes(song.bytes) : 'Streaming';
  const plays = Number(song.playCount || 0);
  if (detailPlays) {
    detailPlays.textContent = plays === 0 ? 'New' : (plays === 1 ? '1 play' : `${plays} plays`);
  }
  if (detailSource) detailSource.textContent = song.youtubeId ? 'YouTube' : 'Local';
  const searching = Boolean(searchQuery.trim());
  const needsClaim = searching && song.available && !song.onShelf;
  const isCurrent = activeId === song.id && Boolean(player.src);
  if (detailNote) {
    if (needsClaim) detailNote.textContent = 'Stored in the Muify database — play adds it to your shelf.';
    else if (isCurrent && !player.paused) detailNote.textContent = 'This song is playing now.';
    else if (isCurrent) detailNote.textContent = 'Ready on this phone — continue where you left off.';
    else detailNote.textContent = 'Tap play for the full-screen listener.';
  }
  if (detailPlay) detailPlay.classList.toggle('is-current', isCurrent);
  if (detailPlayLabel) {
    detailPlayLabel.textContent = isCurrent
      ? (player.paused ? 'Continue' : 'Open player')
      : (needsClaim ? 'Play from database' : 'Play song');
  }
  if (detailPlayHint) {
    detailPlayHint.textContent = isCurrent
      ? 'Return to now playing'
      : (needsClaim ? 'Claim · then listen' : 'Full-screen player');
  }
}

// primeSong: legacy Muify client behavior used by the previous single-file interface.
function primeSong(song) {
  // Start the file while the detail sheet is open, before Play.
  // A song that is already playing must keep its connection.
  if (!song?.id) return;
  if (player.src && !player.paused && !player.ended) return;
  if (wantResume && player.getAttribute('src')) return;
  // url: legacy Muify client behavior used by the previous single-file interface.
  const url = playbackUrl(song, {withToken: true});
  if (!url || player.getAttribute('src') === url) return;
  player.preload = 'metadata';
  player.src = url;
}

// openSongDetail: legacy Muify client behavior used by the previous single-file interface.
function openSongDetail(song, { fromHistory = false } = {}) {
  if (!songDetail || !song) return;
  primeSong(song);
  const token = ++detailAnimToken;
  paintSongDetail(song);
  detailOpen = true;
  const alreadyVisible = !songDetail.hidden && songDetail.classList.contains('is-open');
  songDetail.hidden = false;
  document.body.classList.add('detail-open');
  if (alreadyVisible || (fromHistory && songDetail.classList.contains('is-open'))) {
    songDetail.classList.add('is-open');
  } else {
    songDetail.classList.remove('is-open');
    afterPaint(() => {
      if (token !== detailAnimToken) return;
      songDetail.classList.add('is-open');
    });
  }
  if (!fromHistory && navView() !== 'detail') pushNav('detail');
}

// dismissSongDetailInstant: legacy Muify client behavior used by the previous single-file interface.
function dismissSongDetailInstant() {
  if (!songDetail) return;
  detailAnimToken += 1;
  detailOpen = false;
  detailSong = null;
  songDetail.classList.remove('is-open');
  songDetail.hidden = true;
  document.body.classList.remove('detail-open');
}

// closeSongDetail: legacy Muify client behavior used by the previous single-file interface.
function closeSongDetail({ fromHistory = false } = {}) {
  if (!songDetail || (!detailOpen && songDetail.hidden)) return;
  const token = ++detailAnimToken;
  detailOpen = false;
  songDetail.classList.remove('is-open');
  document.body.classList.remove('detail-open');
  // finish: legacy Muify client behavior used by the previous single-file interface.
  const finish = () => {
    if (token !== detailAnimToken || detailOpen) return;
    songDetail.hidden = true;
    if (!detailOpen) detailSong = null;
  };
  if (prefersReducedMotion()) finish();
  else {
    setTimeout(finish, 420);
  }
  if (!fromHistory && navView() === 'detail') {
    replaceNav(downloadsView && !downloadsView.hidden ? 'downloads' : 'home');
  }
}

// playFromDetail: legacy Muify client behavior used by the previous single-file interface.
async function playFromDetail() {
  const song = detailSong;
  if (!song) return;
  const searching = Boolean(searchQuery.trim());
  const needsClaim = searching && song.available && !song.onShelf;
  const fromDetail = navView() === 'detail';
  // Instant hide so the player can slide up cleanly (no stacked sheet fight).
  dismissSongDetailInstant();
  if (fromDetail) replaceNav('player');
  // iPhone only allows sound when play() starts in this tap turn.
  if (needsClaim) {
    unlockAudioElement();
    await claimAndPlay(song);
  } else {
    await loadAndPlay(song);
  }
}

// updateProgress: legacy Muify client behavior used by the previous single-file interface.
function updateProgress() {
  raf = 0;
  if (seeking) return;
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  const current = Number.isFinite(player.currentTime) ? player.currentTime : 0;
  const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;
  seek.value = String(Math.round(ratio * 1000));
  seek.style.setProperty('--progress', `${ratio * 100}%`);
  timeCurrent.textContent = formatDuration(current);
  if (duration > 0) timeTotal.textContent = formatDuration(duration);
  else if (activeSong?.duration) timeTotal.textContent = formatDuration(activeSong.duration);
}

// queueProgress: legacy Muify client behavior used by the previous single-file interface.
function queueProgress() {
  if (!raf) raf = requestAnimationFrame(updateProgress);
}

// tickProgress: legacy Muify client behavior used by the previous single-file interface.
function tickProgress() {
  queueProgress();
}

// refreshLibrary: legacy Muify client behavior used by the previous single-file interface.
async function refreshLibrary({quiet = false} = {}) {
  const data = await api('/api/songs');
  songs = data.songs || [];
  cacheLibrary(songs);
  libraryCount.textContent = `${data.stored ?? songs.length} / ${data.limit || 1000}`;
  renderLibrary({animate: !quiet});
}

// byMostPlayed: legacy Muify client behavior used by the previous single-file interface.
function byMostPlayed(a, b) {
  const plays = (b.playCount || 0) - (a.playCount || 0);
  if (plays) return plays;
  const site = (b.sitePlays || 0) - (a.sitePlays || 0);
  if (site) return site;
  return (b.lastPlayed || 0) - (a.lastPlayed || 0);
}

// setSearchHint: legacy Muify client behavior used by the previous single-file interface.
function setSearchHint(message, kind = '') {
  if (!searchHint) return;
  searchHint.textContent = message || '';
  searchHint.classList.toggle('is-miss', kind === 'miss');
  searchHint.classList.toggle('is-hit', kind === 'hit');
}

// visibleSongs: legacy Muify client behavior used by the previous single-file interface.
function visibleSongs() {
  if (searchResults) return searchResults;
  return [...songs].sort(byMostPlayed);
}

// renderLibrary: legacy Muify client behavior used by the previous single-file interface.
function renderLibrary({animate = false} = {}) {
  const fragment = document.createDocumentFragment();
  const ordered = visibleSongs();
  const searching = Boolean(searchQuery.trim());
  const canAnimate = animate && !window.matchMedia('(pointer: coarse)').matches;
  if (!ordered.length) {
    const empty = document.createElement('li');
    empty.className = 'library-empty';
    const copy = document.createElement('div');
    copy.className = 'song-copy';
    const title = document.createElement('strong');
    const meta = document.createElement('span');
    if (searching) {
      title.textContent = 'Not available in the database';
      meta.textContent = 'No stored song matched that search. Keep it from a YouTube link to add it.';
    } else {
      title.textContent = 'No songs yet';
      meta.textContent = 'Songs you hear stay here, most played first.';
    }
    copy.append(title, meta);
    empty.append(copy);
    fragment.appendChild(empty);
  } else {
    ordered.forEach((song, index) => {
      const item = document.createElement('li');
      item.dataset.id = song.id;
      if (song.id === activeId) item.classList.add('active');
      const needsClaim = searching && song.available && !song.onShelf;
      // openDetail: legacy Muify client behavior used by the previous single-file interface.
      const openDetail = () => openSongDetail(song);
      item.classList.add('song-row');
      if (canAnimate && index < 8) {
        item.classList.add('is-entering');
        item.style.animationDelay = `${index * 24}ms`;
        item.addEventListener('animationend', () => {
          item.classList.remove('is-entering');
          item.style.animationDelay = '';
        }, {once: true});
      }
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute('aria-label', `Song details for ${song.title}`);
      item.addEventListener('click', openDetail);
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDetail();
        }
      });
      const copy = document.createElement('div');
      copy.className = 'song-copy';
      const title = document.createElement('strong');
      title.textContent = song.title;
      const meta = document.createElement('span');
      const plays = song.playCount || 0;
      const detail = searching
        ? (song.onShelf ? 'On your shelf' : 'In database')
        : [
            song.uploader || 'YouTube',
            plays ? (plays === 1 ? '1 play' : `${plays} plays`) : 'New',
          ].join(' · ');
      meta.textContent = detail;
      copy.append(title, meta);
      const hint = document.createElement('span');
      hint.className = 'song-open-hint';
      hint.textContent = song.id === activeId && !player.paused ? 'Playing · details' : 'Details';
      item.append(copy, hint);
      fragment.appendChild(item);
    });
  }
  libraryEl.replaceChildren(fragment);
}

// syncSearchClear: legacy Muify client behavior used by the previous single-file interface.
function syncSearchClear() {
  if (!searchClear) return;
  searchClear.hidden = !(songSearch?.value || '').trim();
}

// isTouchUi: legacy Muify client behavior used by the previous single-file interface.
function isTouchUi() {
  return window.matchMedia('(pointer: coarse)').matches
    || window.matchMedia('(hover: none)').matches;
}

// loadSongInner: legacy Muify client behavior used by the previous single-file interface.
function loadSongInner() {
  return loadSongBody?.querySelector?.('.load-song-inner') || null;
}

// setLoadSongHeight: legacy Muify client behavior used by the previous single-file interface.
function setLoadSongHeight(px, {animate = true} = {}) {
  if (!loadSongBody) return;
  if (!animate || prefersReducedMotion()) {
    const prev = loadSongBody.style.transition;
    loadSongBody.style.transition = 'none';
    loadSongBody.style.maxHeight = px;
    // Force reflow so the next animated change still works.
    void loadSongBody.offsetHeight;
    loadSongBody.style.transition = prev;
    return;
  }
  loadSongBody.style.maxHeight = px;
}

// setLoadSongOpen: legacy Muify client behavior used by the previous single-file interface.
function setLoadSongOpen(open, {focus = false} = {}) {
  const next = Boolean(open);
  if (next === loadSongOpen && (next ? heroPanel?.classList.contains('is-open') : !heroPanel?.classList.contains('is-open'))) {
    return;
  }
  loadSongOpen = next;
  const token = ++loadSongAnimToken;
  window.clearTimeout(loadSongFocusTimer);
  if (loadSongToggle) loadSongToggle.setAttribute('aria-expanded', loadSongOpen ? 'true' : 'false');
  if (loadSongBody) loadSongBody.setAttribute('aria-hidden', loadSongOpen ? 'false' : 'true');

  // Closing: blur first so the keyboard never fights the collapse animation.
  if (!loadSongOpen && urlInput && document.activeElement === urlInput) {
    urlInput.blur();
  }

  if (!loadSongBody || !heroPanel) return;

  if (loadSongOpen) {
    heroPanel.classList.add('is-open');
    const inner = loadSongInner();
    const from = Math.ceil(loadSongBody.getBoundingClientRect().height);
    // Start from the visible height, then animate to the real content height.
    setLoadSongHeight(`${Math.max(from, 0)}px`, {animate: false});
    const height = Math.ceil((inner?.scrollHeight || 0) + 1);
    requestAnimationFrame(() => {
      if (token !== loadSongAnimToken || !loadSongOpen) return;
      setLoadSongHeight(`${Math.max(height, 1)}px`);
    });
    // unlock: legacy Muify client behavior used by the previous single-file interface.
    const unlock = (event) => {
      if (token !== loadSongAnimToken || !loadSongOpen) return;
      if (event && event.propertyName && event.propertyName !== 'max-height') return;
      loadSongBody.style.maxHeight = 'none';
    };
    loadSongBody.addEventListener('transitionend', unlock, {once: true});
    window.setTimeout(unlock, 480);
  } else {
    // Capture the visible height, then collapse to 0 so close is smooth too.
    const current = Math.ceil(loadSongBody.getBoundingClientRect().height)
      || loadSongBody.scrollHeight;
    setLoadSongHeight(`${Math.max(current, 1)}px`, {animate: false});
    heroPanel.classList.remove('is-open');
    requestAnimationFrame(() => {
      if (token !== loadSongAnimToken || loadSongOpen) return;
      setLoadSongHeight('0px');
    });
  }

  // Opening: never auto-focus on phones — keyboard resize makes the expand jump.
  if (loadSongOpen && focus && urlInput && !isTouchUi()) {
    const delay = prefersReducedMotion() ? 0 : 420;
    loadSongFocusTimer = window.setTimeout(() => {
      if (!loadSongOpen) return;
      urlInput.focus({preventScroll: true});
    }, delay);
  }
}

// setSearchingMode: legacy Muify client behavior used by the previous single-file interface.
function setSearchingMode(active) {
  if (homeView) homeView.classList.toggle('is-searching', active);
  if (libraryHeading) {
    libraryHeading.textContent = active ? 'Search results' : 'Songs available to hear';
  }
  if (libraryCount) libraryCount.hidden = active;
  if (heroPanel) heroPanel.setAttribute('aria-hidden', active ? 'true' : 'false');
  if (active) setLoadSongOpen(false);
}

// clearSongSearch: legacy Muify client behavior used by the previous single-file interface.
function clearSongSearch() {
  searchQuery = '';
  searchResults = null;
  if (songSearch) songSearch.value = '';
  setSearchHint('');
  syncSearchClear();
  setSearchingMode(false);
  renderLibrary();
}

// extractYoutubeId: legacy Muify client behavior used by the previous single-file interface.
function extractYoutubeId(raw) {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return value;
  try {
    // url: legacy Muify client behavior used by the previous single-file interface.
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be' || host === 'm.youtu.be') {
      const id = decodeURIComponent(url.pathname.split('/').filter(Boolean)[0] || '');
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (host.endsWith('youtube.com') || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0]) && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) {
        return parts[1];
      }
    }
  } catch (_) { /* ignore */ }
  return '';
}

// loadCachedCatalog: legacy Muify client behavior used by the previous single-file interface.
function loadCachedCatalog() {
  if (catalogSongs.length) return;
  const cached = readCachedCatalog();
  if (cached?.length) catalogSongs = cached;
}

// ensureCatalog: legacy Muify client behavior used by the previous single-file interface.
async function ensureCatalog({force = false} = {}) {
  loadCachedCatalog();
  // Phone already has the database list: show that immediately and refresh behind it.
  if (!force && catalogSongs.length) {
    if (!catalogPromise) refreshCatalog();
    return catalogSongs;
  }
  if (catalogPromise) return catalogPromise;
  return refreshCatalog();
}

// refreshCatalog: legacy Muify client behavior used by the previous single-file interface.
function refreshCatalog() {
  catalogPromise = api('/api/songs/catalog')
    .then((data) => {
      catalogSongs = data.songs || [];
      cacheCatalog(catalogSongs);
      return catalogSongs;
    })
    .catch((error) => {
      if (!catalogSongs.length) throw error;
      return catalogSongs;
    })
    .finally(() => {
      catalogPromise = null;
    });
  return catalogPromise;
}

// filterCatalogLocal: legacy Muify client behavior used by the previous single-file interface.
function filterCatalogLocal(query, list) {
  const raw = (query || '').trim();
  if (!raw) return [];
  const youtubeId = extractYoutubeId(raw);
  if (youtubeId) return list.filter((song) => song.youtubeId === youtubeId).slice(0, 20);
  const needle = raw.toLocaleLowerCase();
  return list
    .filter((song) => {
      const title = (song.title || '').toLocaleLowerCase();
      const uploader = (song.uploader || '').toLocaleLowerCase();
      return title.includes(needle) || uploader.includes(needle);
    })
    .slice(0, 20);
}

// applySearchResults: legacy Muify client behavior used by the previous single-file interface.
function applySearchResults(query, matches) {
  searchResults = matches;
  if (!matches.length) {
    setSearchHint('Not available in the database.', 'miss');
  } else {
    // mine: legacy Muify client behavior used by the previous single-file interface.
    const mine = matches.filter((song) => song.onShelf).length;
    setSearchHint(
      mine === matches.length
        ? `${matches.length} available to hear.`
        : `${matches.length} found in the database.`,
      'hit',
    );
  }
  renderLibrary({animate: false});
}

// runSongSearch: legacy Muify client behavior used by the previous single-file interface.
async function runSongSearch(raw) {
  const query = (raw || '').trim();
  searchQuery = query;
  if (!query) {
    searchResults = null;
    setSearchHint('');
    setSearchingMode(false);
    renderLibrary();
    return;
  }
  setSearchingMode(true);
  try {
    const list = catalogSongs.length ? catalogSongs : await ensureCatalog();
    applySearchResults(query, filterCatalogLocal(query, list));
    // Refresh catalog in the background so results stay current without blocking typing.
    if (catalogSongs.length) ensureCatalog({force: true}).then((fresh) => {
      if (searchQuery === query) applySearchResults(query, filterCatalogLocal(query, fresh));
    }).catch(() => {});
  } catch (error) {
    searchResults = [];
    setSearchHint(error.message || 'Search failed.', 'miss');
    renderLibrary();
  }
}

// scheduleSongSearch: legacy Muify client behavior used by the previous single-file interface.
function scheduleSongSearch() {
  const value = songSearch?.value || '';
  syncSearchClear();
  window.clearTimeout(searchTimer);
  // Local catalog search is instant; only wait a frame so rapid typing stays smooth.
  searchTimer = window.setTimeout(() => runSongSearch(value), 16);
}

// claimAndPlay: legacy Muify client behavior used by the previous single-file interface.
async function claimAndPlay(song) {
  setStatus('Opening song from the database…');
  try {
    // data: legacy Muify client behavior used by the previous single-file interface.
    const data = await api('/api/songs/claim', {
      method: 'POST',
      body: JSON.stringify({youtubeId: song.youtubeId}),
    });
    setStatus('Available to hear — playing now.', 'ok');
    // The track is already in the database — start it before refreshing the shelf.
    const playing = loadAndPlay(data.song, {allowGestureLoss: true});
    refreshLibrary({quiet: true}).catch(() => {});
    if (searchQuery) runSongSearch(searchQuery).catch(() => {});
    await playing;
  } catch (error) {
    setStatus(error.message || 'Could not open that song.', 'error');
  }
}

// markActiveRow: legacy Muify client behavior used by the previous single-file interface.
function markActiveRow() {
  for (const item of libraryEl.children) {
    const on = item.dataset.id === activeId;
    item.classList.toggle('active', on);
    const hint = item.querySelector?.('.song-open-hint');
    if (hint) hint.textContent = on && !player.paused ? 'Playing · details' : 'Details';
  }
  if (detailOpen && detailSong) paintSongDetail(detailSong);
}

// clearIdleTimer: legacy Muify client behavior used by the previous single-file interface.
function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

// scheduleUnload: legacy Muify client behavior used by the previous single-file interface.
function scheduleUnload() {
  // Never auto-clear while the app is in the background — keep the song going.
  if (document.hidden) return;
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    if (document.hidden) return;
    unloadFromPhone('Cleared from this phone after 30 minutes of silence.');
  }, IDLE_MS);
}

// audioResponse: legacy Muify client behavior used by the previous single-file interface.
function audioResponse(song, blob) {
  return new Response(blob, {
    status: 200,
    headers: {
      'Content-Type': song.mime || blob.type || 'audio/mp4',
      'Cache-Control': 'private',
      'X-Senak-Id': song.id,
    },
  });
}

// putInNamedCache: legacy Muify client behavior used by the previous single-file interface.
async function putInNamedCache(name, song, blob) {
  if (!('caches' in window)) return;
  const cache = await caches.open(name);
  await cache.put(song.audioUrl, audioResponse(song, blob));
}

// readNamedCache: legacy Muify client behavior used by the previous single-file interface.
async function readNamedCache(name, song) {
  if (!('caches' in window)) return null;
  const cache = await caches.open(name);
  const hit = await cache.match(song.audioUrl);
  return hit ? hit.blob() : null;
}

// hasNamedCache: legacy Muify client behavior used by the previous single-file interface.
async function hasNamedCache(name, song) {
  if (!('caches' in window) || !song?.audioUrl) return false;
  try {
    const cache = await caches.open(name);
    const hit = await cache.match(song.audioUrl);
    return Boolean(hit);
  } catch (_) {
    return false;
  }
}

// dropNamedCache: legacy Muify client behavior used by the previous single-file interface.
async function dropNamedCache(name, songId) {
  if (!('caches' in window)) return;
  const cache = await caches.open(name);
  const keys = await cache.keys();
  await Promise.all(keys.map(async (request) => {
    if (!songId) return cache.delete(request);
    if (request.url.includes(songId)) return cache.delete(request);
    const response = await cache.match(request);
    if (response?.headers.get('X-Senak-Id') === songId) await cache.delete(request);
  }));
}

// readBestLocalCopy: legacy Muify client behavior used by the previous single-file interface.
async function readBestLocalCopy(song) {
  return await readNamedCache(OFFLINE_CACHE, song) || await readNamedCache(SESSION_CACHE, song);
}

// setDownloadUi: legacy Muify client behavior used by the previous single-file interface.
function setDownloadUi({saved = false, busy = false} = {}) {
  offlineSaved = saved;
  downloadBusy = busy;
  if (!downloadBtn) return;
  if (!('caches' in window)) {
    downloadBtn.disabled = true;
    downloadBtn.classList.remove('is-saved', 'is-busy');
    downloadBtn.setAttribute('aria-label', 'Offline saving is unavailable');
    return;
  }
  downloadBtn.disabled = busy || !activeSong;
  downloadBtn.classList.toggle('is-saved', saved && !busy);
  downloadBtn.classList.toggle('is-busy', busy);
  downloadBtn.setAttribute('aria-label', busy ? 'Saving offline' : saved ? 'Remove offline copy' : 'Keep this song offline');
}

// refreshDownloadState: legacy Muify client behavior used by the previous single-file interface.
async function refreshDownloadState(song = activeSong) {
  if (!song) {
    setDownloadUi({saved: false, note: 'Open a song to download it for offline.'});
    return false;
  }
  const saved = await hasNamedCache(OFFLINE_CACHE, song);
  setDownloadUi({
    saved,
    note: saved
      ? 'Saved on this phone for offline listening.'
      : 'Save this song on your phone to play without data.',
  });
  return saved;
}

// downloadForOffline: legacy Muify client behavior used by the previous single-file interface.
async function downloadForOffline() {
  if (!activeSong || downloadBusy) return;
  if (offlineSaved) {
    await removeOfflineSong(activeSong.id, activeSong.title);
    return;
  }
  setDownloadUi({saved: false, busy: true, note: 'Downloading for offline listen…'});
  try {
    let blob = await readBestLocalCopy(activeSong);
    if (!blob) {
      // response: legacy Muify client behavior used by the previous single-file interface.
      const response = await fetch(activeSong.audioUrl, {credentials: 'same-origin'});
      if (!response.ok) throw new Error('Could not download this song.');
      blob = await response.blob();
    }
    await putInNamedCache(OFFLINE_CACHE, activeSong, blob);
    rememberOfflineMeta(activeSong);
    setDownloadUi({saved: true, note: 'Saved on this phone for offline listening.'});
    cacheNote.textContent = 'Offline download ready. It stays until you remove it.';
    setStatus('Song saved for offline listening.', 'ok');
    if (menuIsOpen()) await renderOfflineList();
  } catch (error) {
    setDownloadUi({saved: false, note: error.message || 'Download failed.'});
    setStatus(error.message || 'Download failed.', 'error');
  }
}

// revokeObjectUrl: legacy Muify client behavior used by the previous single-file interface.
function revokeObjectUrl() {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
}

// warmCache: legacy Muify client behavior used by the previous single-file interface.
function warmCache(song) {
  // iPhone: a second full-file fetch while streaming can stall/pause audio in background.
  if (IS_IOS) return;
  if (cacheWarm) cacheWarm.abort();
  const controller = new AbortController();
  cacheWarm = controller;
  (async () => {
    try {
      if (await hasNamedCache(OFFLINE_CACHE, song) || await hasNamedCache(SESSION_CACHE, song)) {
        if (activeId === song.id) {
          cacheNote.textContent = offlineSaved
            ? 'Playing with offline copy available.'
            : 'Session copy ready. Silence for 30 minutes clears the temporary load.';
        }
        return;
      }
      // response: legacy Muify client behavior used by the previous single-file interface.
      const response = await fetch(song.audioUrl, {credentials: 'same-origin', signal: controller.signal});
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      await putInNamedCache(SESSION_CACHE, song, blob);
      if (activeId === song.id) {
        cacheNote.textContent = 'Session copy ready. Silence for 30 minutes clears the temporary load.';
      }
    } catch (_) {
      /* ignore abort/network while streaming */
    }
  })();
}

// loadAndPlay: legacy Muify client behavior used by the previous single-file interface.
async function loadAndPlay(song, {allowGestureLoss = false} = {}) {
  if (!song?.id) {
    setStatus('That song could not be loaded.', 'error');
    return;
  }
  if (/webm/i.test(song.mime || '') && IS_IOS) {
    setStatus('This file format may not play on iPhone. Keep an m4a copy instead.', 'error');
  }

  if (activeId === song.id && player.src) {
    showExpandedPlayer();
    userPaused = false;
    wantResume = true;
    notePlayIntent();
    player.muted = false;
    try {
      await player.play();
      setPlayingUi(!player.paused);
      if (player.paused) setStatus('Tap play to hear this song.', 'ok');
      else setStatus('Playing.', 'ok');
    } catch (_) {
      setPlayingUi(false);
      setStatus('Tap play to hear this song.', 'ok');
    }
    return;
  }

  const token = ++playToken;
  setStatus(`Starting “${song.title}”…`);
  activeId = song.id;
  activeSong = song;
  nowTitle.textContent = song.title;
  nowMeta.textContent = `${song.uploader || 'YouTube'} · ${formatDuration(song.duration)} · ${formatBytes(song.bytes)}`;
  miniTitle.textContent = song.title;
  miniMeta.textContent = song.uploader || 'Now playing';
  timeTotal.textContent = formatDuration(song.duration);
  cacheNote.textContent = 'Starting playback…';
  setDownloadUi({saved: false, busy: true, note: 'Checking offline copy…'});
  showExpandedPlayer();
  markActiveRow();

  // Start play() immediately in this turn (required for iPhone sound).
  let playPromise = beginSong(song);
  try {
    offlineSaved = await hasNamedCache(OFFLINE_CACHE, song);
    setDownloadUi({saved: offlineSaved});
    cacheNote.textContent = offlineSaved
      ? 'Playing from offline download.'
      : 'Streaming — use Download below to keep it offline.';
    try {
      await playPromise;
    } catch (_) {
      // Refresh signed URL / cookie path and retry once.
      const fresh = await refreshSongForPlay(song);
      if (token !== playToken) return;
      activeSong = fresh;
      song = fresh;
      playPromise = beginSong(fresh);
      await playPromise;
    }
    if (token !== playToken) return;
    if (player.paused) {
      setPlayingUi(false);
      setStatus(allowGestureLoss
        ? 'Song loaded — tap play to hear it.'
        : 'Song ready — tap play if it is silent.', 'ok');
    } else {
      setPlayingUi(true);
      setStatus('Playing.', 'ok');
    }
    bindMediaSession(song);
    queueProgress();
    refreshDownloadState(song).catch(() => {});
    savePlaybackState();
    // Mint a fresh audio token for background / lock-screen playback on iPhone.
    api(`/api/songs/${song.id}/play`, {method: 'POST', body: '{}'})
      .then((data) => {
        // index: legacy Muify client behavior used by the previous single-file interface.
        const index = songs.findIndex((row) => row.id === song.id);
        if (index >= 0 && data.song) {
          songs[index] = data.song;
          if (activeId === song.id) {
            activeSong = {...activeSong, ...data.song};
            // Keep the playing src stable; store the fresh token for later attaches.
          }
          songs.sort(byMostPlayed);
          cacheLibrary(songs);
          renderLibrary();
          savePlaybackState();
        }
      })
      .catch(() => {});
  } catch (error) {
    if (token !== playToken) return;
    setStatus(error.message || 'Could not start playback on this phone.', 'error');
    setPlayingUi(false);
  }
}

// paintSongUi: legacy Muify client behavior used by the previous single-file interface.
function paintSongUi(song, {expanded = false} = {}) {
  activeId = song.id;
  activeSong = song;
  nowTitle.textContent = song.title;
  nowMeta.textContent = `${song.uploader || 'YouTube'} · ${formatDuration(song.duration)} · ${formatBytes(song.bytes || 0)}`;
  miniTitle.textContent = song.title;
  miniMeta.textContent = song.uploader || 'Now playing';
  timeTotal.textContent = formatDuration(song.duration || 0);
  if (expanded) showExpandedPlayer();
  else showShelfWithMini();
  markActiveRow();
}

// attachSongSource: legacy Muify client behavior used by the previous single-file interface.
function attachSongSource(song, position = 0) {
  const url = playbackUrl(song);
  const already = player.getAttribute('src') === url
    || (player.currentSrc && player.currentSrc.includes(`/api/songs/${song.id}/audio`));
  if (!already) {
    revokeObjectUrl();
    player.preload = 'metadata';
    player.playsInline = true;
    player.muted = false;
    player.src = url;
  }
  if (position > 0) {
    // seekTo: legacy Muify client behavior used by the previous single-file interface.
    const seekTo = () => {
      try { player.currentTime = position; } catch (_) { /* ignore */ }
      tickProgress();
      updateMediaPosition();
    };
    if (player.readyState >= 1) seekTo();
    else player.addEventListener('loadedmetadata', seekTo, {once: true});
  }
}

// restorePlayback: legacy Muify client behavior used by the previous single-file interface.
async function restorePlayback() {
  const saved = readPlaybackState();
  if (!saved?.song?.id) return false;
  const forcePaused = consumeForcePausedResume();
  const shouldPlay = Boolean(saved.playing) && !forcePaused && !player.ended;
  if (activeSong?.id === saved.song.id && player.src) {
    if (shouldPlay && player.paused) {
      wantResume = true;
      userPaused = false;
      await player.play().catch(() => {});
      setPlayingUi(!player.paused);
    } else {
      wantResume = false;
      userPaused = true;
      try { player.pause(); } catch (_) { /* ignore */ }
      setPlayingUi(false);
      if (forcePaused || !saved.playing) setStatus('Ready to continue.', 'ok');
    }
    return true;
  }
  const song = saved.song;
  paintSongUi(song, {expanded: Boolean(saved.expanded) && !forcePaused});
  try {
    attachSongSource(song, saved.position || 0);
    bindMediaSession(song);
    hasNamedCache(OFFLINE_CACHE, song).then((savedOffline) => {
      if (activeId !== song.id) return;
      offlineSaved = savedOffline;
      setDownloadUi({saved: savedOffline});
    }).catch(() => {});
    if (shouldPlay) {
      wantResume = true;
      userPaused = false;
      await player.play().catch(() => {});
      setPlayingUi(!player.paused);
      setStatus(player.paused ? 'Tap play to continue.' : 'Continuing your song.', 'ok');
    } else {
      wantResume = false;
      userPaused = true;
      try { player.pause(); } catch (_) { /* ignore */ }
      setPlayingUi(false);
      setStatus('Ready to continue.', 'ok');
    }
    return true;
  } catch (_) {
    showShelfWithMini();
    return false;
  }
}

// unloadFromPhone: legacy Muify client behavior used by the previous single-file interface.
async function unloadFromPhone(message) {
  clearIdleTimer();
  if (cacheWarm) cacheWarm.abort();
  playToken += 1;
  const previous = activeId;
  wantResume = false;
  player.pause();
  activeId = null;
  activeSong = null;
  storageClear(playbackStorageKey());
  setPlayingUi(false);
  revokeObjectUrl();
  player.removeAttribute('src');
  player.load();
  playerAnimToken += 1;
  clearSheetInline();
  playerPanel.classList.remove('is-open');
  playerPanel.hidden = true;
  miniPlayer.classList.remove('is-visible');
  miniPlayer.hidden = true;
  document.body.classList.remove('has-mini', 'player-open');
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  playerExpanded = false;
  seek.value = '0';
  seek.style.setProperty('--progress', '0%');
  timeCurrent.textContent = '0:00';
  timeTotal.textContent = '0:00';
  if (navView() === 'player') {
    replaceNav(downloadsView && !downloadsView.hidden ? 'downloads' : 'home');
  }
  await dropNamedCache(SESSION_CACHE, previous);
  setDownloadUi({saved: false, note: 'Open a song to download it for offline.'});
  markActiveRow();
  if (message) setStatus(message, 'ok');
}

// deleteSong: legacy Muify client behavior used by the previous single-file interface.
async function deleteSong(song) {
  if (!confirm(`Delete “${song.title}” from Muify?`)) return;
  try {
    if (activeId === song.id) await unloadFromPhone();
    await api(`/api/songs/${song.id}`, {method: 'DELETE'});
    await refreshLibrary();
    setStatus('Removed from your library.', 'ok');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

let pauseFromUser = false;
let routePauseTimer = 0;
let audioOutputIds = new Set();
let audioRouteTimer = 0;
let routePollTimer = 0;
let routeChangeEpoch = 0;
let hiddenAt = 0;
let playIntentAt = 0;
let playRequested = false;
let heardAudio = false;
let heardTimer = 0;
let startupResumeTimer = 0;
let startupResumes = 0;
let wirelessTarget = false;

// notePlayIntent: legacy Muify client behavior used by the previous single-file interface.
function notePlayIntent() {
  playIntentAt = Date.now();
  startupResumes = 0;
  playRequested = true;
}

// clearHeardTimer: legacy Muify client behavior used by the previous single-file interface.
function clearHeardTimer() {
  if (heardTimer) {
    window.clearTimeout(heardTimer);
    heardTimer = 0;
  }
}

// resetHeardAudio: legacy Muify client behavior used by the previous single-file interface.
function resetHeardAudio() {
  heardAudio = false;
  clearHeardTimer();
}

// armHeardAudio: legacy Muify client behavior used by the previous single-file interface.
function armHeardAudio() {
  if (heardAudio || userPaused || !wantResume) return;
  clearHeardTimer();
  // Wait until sound has actually been going. The first pause/devicechange
  // after play() is the phone opening an audio route, not headphones unplugging.
  heardTimer = window.setTimeout(() => {
    heardTimer = 0;
    if (!player.paused && !player.ended && wantResume && !userPaused) heardAudio = true;
  }, 800);
}

// playbackJustStarted: legacy Muify client behavior used by the previous single-file interface.
function playbackJustStarted() {
  if (!heardAudio) return true;
  return Date.now() - playIntentAt < 1800;
}

// resumeIfStartupPause: legacy Muify client behavior used by the previous single-file interface.
function resumeIfStartupPause() {
  if (userPaused || !wantResume || player.ended || !playbackJustStarted()) return false;
  if (startupResumes >= 6) return true;
  startupResumes += 1;
  window.clearTimeout(startupResumeTimer);
  // Leave the pause handler before calling play(), or pause/play recurse.
  startupResumeTimer = window.setTimeout(() => {
    startupResumeTimer = 0;
    if (userPaused || !wantResume || player.ended || !player.paused || !playbackJustStarted()) return;
    const started = player.play();
    if (started && typeof started.catch === 'function') started.catch(() => {});
  }, 40);
  return true;
}

// pauseForDisconnectedAudio: legacy Muify client behavior used by the previous single-file interface.
function pauseForDisconnectedAudio(reason = 'Bluetooth disconnected — paused.') {
  // Still buffering when the app was backgrounded. That is not headphones unplugging.
  if (!heardAudio) return;
  if (player.paused && userPaused && !wantResume) return;
  playRequested = false;
  routeChangeEpoch += 1;
  pauseFromUser = true;
  userPaused = true;
  wantResume = false;
  bgPauseStreak = 0;
  clearKeepAlive();
  clearIdleTimer();
  stopRoutePoll();
  try { player.pause(); } catch (_) { /* ignore */ }
  setPlayingUi(false);
  markActiveRow();
  releaseStayDepth();
  savePlaybackState();
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.playbackState = 'paused'; } catch (_) { /* ignore */ }
  }
  setStatus(reason, 'ok');
}

// isBluetoothishLabel: legacy Muify client behavior used by the previous single-file interface.
function isBluetoothishLabel(label) {
  return /airpod|headphone|headset|bluetooth|buds|earphone|galaxy buds|pixel buds|wh-?\d|efar|bt\b|a2dp|hands-?free|hfp|avrcp/.test(
    (label || '').toLowerCase()
  );
}

// isPhantomPhoneInput: legacy Muify client behavior used by the previous single-file interface.
function isPhantomPhoneInput(label) {
  const t = (label || '').toLowerCase();
  return !t || t === 'default' || /speakerphone|headset earpiece|communications/.test(t);
}

// snapshotAudioOutputs: legacy Muify client behavior used by the previous single-file interface.
async function snapshotAudioOutputs() {
  if (!navigator.mediaDevices?.enumerateDevices) return new Set();
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const ids = new Set();
    for (const device of devices) {
      if (device.kind === 'audiooutput') {
        ids.add(`out:${device.deviceId || device.label || 'default'}`);
        if (isBluetoothishLabel(device.label)) ids.add(`bt:${device.deviceId || device.label}`);
        continue;
      }
      // Android Chrome exposes Bluetooth headphones as audioinput ("Bluetooth headset").
      if (device.kind === 'audioinput') {
        const key = device.deviceId || device.label || '';
        if (!key) continue;
        ids.add(`in:${key}`);
        if (isBluetoothishLabel(device.label) || (!isPhantomPhoneInput(device.label) && /head|bud|ear|bt/i.test(device.label))) {
          ids.add(`bt:${key}`);
        }
      }
    }
    return ids;
  } catch (_) {
    return new Set();
  }
}

// refreshAudioRouteSnapshot: legacy Muify client behavior used by the previous single-file interface.
async function refreshAudioRouteSnapshot() {
  audioOutputIds = await snapshotAudioOutputs();
}

// outputsLookDisconnected: legacy Muify client behavior used by the previous single-file interface.
function outputsLookDisconnected(previous, next) {
  if (!previous?.size || !next) return false;
  // prevBt: legacy Muify client behavior used by the previous single-file interface.
  const prevBt = [...previous].filter((id) => id.startsWith('bt:'));
  if (!prevBt.length) return false;
  // Speaker and mic ids change whenever playback starts. Only a headset
  // route that fully disappears should pause.
  if ([...next].some((id) => id.startsWith('bt:'))) return false;
  return prevBt.some((id) => !next.has(id));
}

// onAudioDevicesChanged: legacy Muify client behavior used by the previous single-file interface.
async function onAudioDevicesChanged() {
  const previous = audioOutputIds;
  const next = await snapshotAudioOutputs();
  audioOutputIds = next;
  if (userPaused || !wantResume || !player.src || player.ended) return;
  if (playbackJustStarted() || !heardAudio) return;
  if (outputsLookDisconnected(previous, next)) {
    pauseForDisconnectedAudio('Bluetooth disconnected — paused.');
  }
}

// stopRoutePoll: legacy Muify client behavior used by the previous single-file interface.
function stopRoutePoll() {
  if (routePollTimer) {
    window.clearInterval(routePollTimer);
    routePollTimer = 0;
  }
}

// startRoutePoll: legacy Muify client behavior used by the previous single-file interface.
function startRoutePoll() {
  stopRoutePoll();
  if (!navigator.mediaDevices?.enumerateDevices) return;
  routePollTimer = window.setInterval(() => {
    if (userPaused || !wantResume || !player.src || player.ended) {
      stopRoutePoll();
      return;
    }
    onAudioDevicesChanged().catch(() => {});
  }, 800);
}

// watchAudioRoute: legacy Muify client behavior used by the previous single-file interface.
function watchAudioRoute() {
  if (navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      // Starting playback also fires devicechange. Compare snapshots instead
      // of pausing on the event itself.
      window.clearTimeout(audioRouteTimer);
      audioRouteTimer = window.setTimeout(() => {
        onAudioDevicesChanged().catch(() => {});
      }, 200);
    });
  }
  // Safari AirPlay: pause only when a wireless target drops after sound started.
  try {
    player.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
      const wireless = Boolean(player.webkitCurrentPlaybackTargetIsWireless);
      const wasWireless = wirelessTarget;
      wirelessTarget = wireless;
      if (!wasWireless || wireless) return;
      if (playbackJustStarted() || !heardAudio || userPaused || !wantResume || !player.src || player.ended) return;
      pauseForDisconnectedAudio('Audio output changed — paused.');
    });
  } catch (_) { /* ignore */ }
  refreshAudioRouteSnapshot().catch(() => {});
}

// togglePlayback: legacy Muify client behavior used by the previous single-file interface.
async function togglePlayback() {
  if (!player.src && activeSong?.id) {
    player.src = playbackUrl(activeSong);
  }
  if (!player.src) return;
  if (player.paused) {
    userPaused = false;
    wantResume = true;
    notePlayIntent();
    player.muted = false;
    player.playsInline = true;
    try {
      await player.play();
    } catch (_) {
      if (activeSong?.id) {
        const fresh = await refreshSongForPlay(activeSong);
        activeSong = fresh;
        player.src = playbackUrl(fresh, {withToken: true});
        try {
          await player.play();
        } catch (__) {
          player.src = playbackUrl(fresh, {withToken: false});
          await player.play().catch(() => {});
        }
      }
    }
    setPlayingUi(!player.paused);
    if (player.paused) setStatus('Could not start sound — tap play again.', 'error');
    else {
      setStatus('Playing.', 'ok');
      refreshAudioRouteSnapshot().catch(() => {});
    }
  } else {
    pauseFromUser = true;
    userPaused = true;
    playRequested = false;
    stopRoutePoll();
    wantResume = false;
    player.pause();
    releaseStayDepth();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const url = urlInput.value.trim();
  if (!url) return;
  addBtn.disabled = true;
  unlockAudioElement();
  setStatus('Checking songs available to hear…');
  try {
    // data: legacy Muify client behavior used by the previous single-file interface.
    const data = await api('/api/songs', {method: 'POST', body: JSON.stringify({url})});
    urlInput.value = '';
    setStatus(data.cached ? 'Already available — playing now.' : 'Saved — playing now.', 'ok');
    // playing: legacy Muify client behavior used by the previous single-file interface.
    const playing = loadAndPlay(data.song, {allowGestureLoss: true});
    refreshLibrary().catch(() => {});
    if (searchQuery) runSongSearch(searchQuery).catch(() => {});
    await playing;
  } catch (error) {
    setStatus(error.message, 'error');
  } finally {
    addBtn.disabled = false;
  }
});

songSearch?.addEventListener('input', scheduleSongSearch);
songSearch?.addEventListener('focus', () => ensureCatalog().catch(() => {}));
songSearch?.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (songSearch.value || '').trim()) {
    clearSongSearch();
  }
});
searchClear?.addEventListener('click', () => {
  clearSongSearch();
  songSearch?.focus();
});

loadSongToggle?.addEventListener('click', () => {
  setLoadSongOpen(!loadSongOpen, {focus: !loadSongOpen});
});

detailClose?.addEventListener('click', () => closeSongDetail());
songDetailScrim?.addEventListener('click', () => closeSongDetail());
detailPlay?.addEventListener('click', () => {
  playFromDetail().catch(() => {});
});

collapseBtn.addEventListener('click', () => {
  showShelfWithMini();
  setStatus('Browse songs available to hear — tap the bar below to reopen the player.', 'ok');
});
playerPanel.addEventListener('pointerdown', onSheetPointerDown);
playerPanel.addEventListener('pointermove', onSheetPointerMove, {passive: false});
playerPanel.addEventListener('pointerup', onSheetPointerUp);
playerPanel.addEventListener('pointercancel', onSheetPointerCancel);
miniOpen.addEventListener('click', () => showExpandedPlayer());
miniToggle.addEventListener('click', (event) => {
  event.stopPropagation();
  togglePlayback();
});
toggleBtn.addEventListener('click', togglePlayback);
// recommendedSongs: legacy Muify client behavior used by the previous single-file interface.
function recommendedSongs() {
  if (songs.length) return [...songs].sort(byMostPlayed);
  return [];
}

// pickNextRecommended: legacy Muify client behavior used by the previous single-file interface.
function pickNextRecommended(currentId = activeId) {
  const ordered = recommendedSongs();
  if (!ordered.length) return null;
  if (ordered.length === 1) return ordered[0];
  // index: legacy Muify client behavior used by the previous single-file interface.
  const index = ordered.findIndex((song) => song.id === currentId);
  if (index < 0) return ordered[0];
  return ordered[(index + 1) % ordered.length];
}

// pickPreviousRecommended: legacy Muify client behavior used by the previous single-file interface.
function pickPreviousRecommended(currentId = activeId) {
  const ordered = recommendedSongs();
  if (!ordered.length) return null;
  if (ordered.length === 1) return ordered[0];
  // index: legacy Muify client behavior used by the previous single-file interface.
  const index = ordered.findIndex((song) => song.id === currentId);
  if (index < 0) return ordered[0];
  return ordered[(index - 1 + ordered.length) % ordered.length];
}

// playNextFromShelf: legacy Muify client behavior used by the previous single-file interface.
function playNextFromShelf({auto = false} = {}) {
  const next = pickNextRecommended();
  if (!next) return false;
  if (!auto && next.id === activeId && recommendedSongs().length < 2) return false;
  // Keep continuous-play flags alive so the notification does not drop.
  userPaused = false;
  wantResume = true;
  clearIdleTimer();
  clearKeepAlive();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'playing';
  }
  loadAndPlay(next, {allowGestureLoss: true}).catch(() => {});
  if (auto) setStatus(`Next · ${next.title}`, 'ok');
  return true;
}

// playPreviousFromShelf: legacy Muify client behavior used by the previous single-file interface.
function playPreviousFromShelf() {
  if ((player.currentTime || 0) > 3) {
    player.currentTime = 0;
    queueProgress();
    return true;
  }
  const previous = pickPreviousRecommended();
  if (!previous) return false;
  userPaused = false;
  wantResume = true;
  loadAndPlay(previous, {allowGestureLoss: true}).catch(() => {});
  return true;
}

fwdBtn.addEventListener('click', () => playNextFromShelf());
backBtn.addEventListener('click', () => {
  if ((player.currentTime || 0) > 3) {
    player.currentTime = Math.max(0, player.currentTime - 10);
    queueProgress();
    return;
  }
  playPreviousFromShelf();
});
seek.addEventListener('pointerdown', () => { seeking = true; });
seek.addEventListener('pointerup', () => { seeking = false; queueProgress(); });
seek.addEventListener('pointercancel', () => { seeking = false; queueProgress(); });
seek.addEventListener('input', () => {
  const duration = Number.isFinite(player.duration) && player.duration > 0
    ? player.duration
    : (Number(activeSong?.duration) || 0);
  const ratio = Number(seek.value) / 1000;
  seek.style.setProperty('--progress', `${ratio * 100}%`);
  timeCurrent.textContent = formatDuration(duration * ratio);
});
seek.addEventListener('change', () => {
  const duration = Number.isFinite(player.duration) && player.duration > 0
    ? player.duration
    : (Number(activeSong?.duration) || 0);
  if (duration > 0) player.currentTime = duration * (Number(seek.value) / 1000);
  seeking = false;
  queueProgress();
});
volume.addEventListener('input', () => {
  player.volume = Number(volume.value);
  volume.style.setProperty('--progress', `${Number(volume.value) * 100}%`);
});
volume.style.setProperty('--progress', '100%');
if (window.matchMedia('(pointer: coarse), (max-width: 800px)').matches) {
  player.volume = 1;
}

let lastPersist = 0;
player.addEventListener('timeupdate', () => {
  tickProgress();
  updateMediaPosition();
  const now = Date.now();
  if (!seeking && now - lastPersist > 2000) {
    lastPersist = now;
    savePlaybackState();
  }
});
player.addEventListener('loadedmetadata', () => {
  queueProgress();
  updateMediaPosition();
});
player.addEventListener('playing', () => {
  if (userPaused || !wantResume) {
    try { player.pause(); } catch (_) { /* ignore */ }
    return;
  }
  clearIdleTimer();
  clearKeepAlive();
  audioRetry = 0;
  bgPauseStreak = 0;
  setPlayingUi(true);
  markActiveRow();
  ensureStayDepth();
  armHeardAudio();
  refreshAudioRouteSnapshot().then(() => startRoutePoll()).catch(() => startRoutePoll());
});
player.addEventListener('error', () => {
  if (!activeSong || userPaused) return;
  recoverAudio();
});
player.addEventListener('stalled', () => {
  if (!activeSong || userPaused || !wantResume || player.ended) return;
  // A slow link looks stalled. Do not replace src — that throws away the bytes already received.
  setStatus('Still buffering — the connection is slow.', 'ok');
});
player.addEventListener('waiting', () => {
  if (!activeSong || userPaused || player.ended || player.readyState >= 3) return;
  setStatus('Still buffering — the connection is slow.', 'ok');
});
player.addEventListener('play', () => {
  if (userPaused || !wantResume) return;
  clearIdleTimer();
  clearKeepAlive();
  bgPauseStreak = 0;
  setPlayingUi(true);
  markActiveRow();
  ensureStayDepth();
  armHeardAudio();
});
// pauseForAudioInterruption: legacy Muify client behavior used by the previous single-file interface.
function pauseForAudioInterruption(reason = 'Paused — another app started playing.') {
  if (userPaused && player.paused) return;
  pauseFromUser = true;
  userPaused = true;
  wantResume = false;
  bgPauseStreak = 0;
  clearKeepAlive();
  clearIdleTimer();
  stopRoutePoll();
  try { player.pause(); } catch (_) { /* ignore */ }
  setPlayingUi(false);
  markActiveRow();
  releaseStayDepth();
  savePlaybackState();
  setStatus(reason, 'ok');
}

player.addEventListener('pause', () => {
  setPlayingUi(false);
  markActiveRow();
  const fromUser = pauseFromUser;
  pauseFromUser = false;
  // Background system pause: if we've been hidden for a bit, this is almost
  // always Bluetooth disconnect or another app taking audio — stay paused.
  // Only keep-alive when the pause is part of the just-went-to-background flicker.
  if ((document.hidden || document.visibilityState === 'hidden')
      && !fromUser && wantResume && !userPaused && !player.ended && player.src) {
    if (!heardAudio) {
      // The file had not started yet. Keep the play request and reload on return.
      savePlaybackState();
      return;
    }
    const now = Date.now();
    bgPauseStreak = (now - lastBgPauseAt < 2200) ? bgPauseStreak + 1 : 1;
    lastBgPauseAt = now;
    if (bgPauseStreak >= 2) {
      pauseForAudioInterruption('Paused — another app started playing.');
      return;
    }
    clearIdleTimer();
    const epoch = routeChangeEpoch;
    const hiddenFor = hiddenAt ? now - hiddenAt : 99999;
    window.clearTimeout(routePauseTimer);
    routePauseTimer = window.setTimeout(() => {
      if (epoch !== routeChangeEpoch || userPaused || !wantResume || player.ended) return;
      if (!player.paused) return; // browser already recovered
      // Already listening in background: buds unplug / audio focus → stay paused.
      if (hiddenFor > 1200) {
        pauseForDisconnectedAudio('Bluetooth disconnected — paused.');
        return;
      }
      snapshotAudioOutputs().then((next) => {
        if (epoch !== routeChangeEpoch || userPaused || !wantResume) return;
        if (outputsLookDisconnected(audioOutputIds, next) || (audioOutputIds.size > 0 && next.size !== audioOutputIds.size)) {
          audioOutputIds = next;
          pauseForDisconnectedAudio('Bluetooth disconnected — paused.');
          return;
        }
        audioOutputIds = next;
        // Freshly backgrounded — fight the lock-screen flicker only.
        keepPlayingInBackground();
      }).catch(() => {
        if (epoch !== routeChangeEpoch || userPaused || !wantResume) return;
        if (hiddenFor > 1200) {
          pauseForDisconnectedAudio('Bluetooth disconnected — paused.');
          return;
        }
        keepPlayingInBackground();
      });
    }, 280);
    savePlaybackState();
    return;
  }
  // A pause in the first moments of play() is the phone attaching audio.
  // Resume it. After sound has been going, a visible pause is a headset unplug.
  if (!fromUser && !document.hidden && wantResume && !userPaused && !player.ended && player.src && !seeking) {
    if (playbackJustStarted()) {
      resumeIfStartupPause();
      return;
    }
    window.clearTimeout(routePauseTimer);
    routePauseTimer = window.setTimeout(() => {
      if (!player.paused || userPaused || player.ended || document.hidden || seeking) return;
      if (playbackJustStarted() || player.readyState < 2) return;
      pauseForDisconnectedAudio('Bluetooth disconnected — paused.');
    }, 350);
    return;
  }
  if (!player.ended && !document.hidden) scheduleUnload();
  else clearIdleTimer();
  if (userPaused || player.ended) releaseStayDepth();
  savePlaybackState();
});
player.addEventListener('ended', () => {
  clearKeepAlive();
  queueProgress();
  // Continuous play: jump to the next recommended shelf song and keep the
  // lock-screen / notification session alive.
  const next = pickNextRecommended();
  if (next) {
    userPaused = false;
    wantResume = true;
    clearIdleTimer();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    ensureStayDepth();
    playNextFromShelf({auto: true});
    return;
  }
  wantResume = false;
  userPaused = false;
  setPlayingUi(false);
  markActiveRow();
  releaseStayDepth();
  if (!document.hidden) scheduleUnload();
  savePlaybackState();
  setStatus('End of shelf.', 'ok');
});
downloadBtn?.addEventListener('click', () => downloadForOffline());

// mediaNeedsReload: legacy Muify client behavior used by the previous single-file interface.
function mediaNeedsReload() {
  if (!player.getAttribute('src') || player.error) return true;
  if (player.networkState === HTMLMediaElement.NETWORK_EMPTY) return true;
  if (player.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) return true;
  if (player.readyState < 2) return true;
  return false;
}

// resumeInterruptedPlayback: legacy Muify client behavior used by the previous single-file interface.
function resumeInterruptedPlayback() {
  const song = activeSong || readPlaybackState()?.song;
  if (!song?.id || !playRequested) return;
  // A real pause after the song was already playing stays paused.
  if (heardAudio && (userPaused || !wantResume)) return;
  userPaused = false;
  wantResume = true;
  if (!activeSong) paintSongUi(song, {expanded: false});
  if (mediaNeedsReload()) {
    notePlayIntent();
    resetHeardAudio();
    beginSong(activeSong || song).catch(() => {});
    return;
  }
  if (player.paused && !player.ended) {
    notePlayIntent();
    const started = player.play();
    if (started && typeof started.catch === 'function') {
      started.catch(() => beginSong(activeSong || song).catch(() => {}));
    }
  }
}

let foregroundTimer = 0;
let leftApp = false;
// onAppForeground: legacy Muify client behavior used by the previous single-file interface.
function onAppForeground() {
  // The first pageshow is the initial open. Only recover after a real leave.
  if (!leftApp) return;
  leftApp = false;
  hiddenAt = 0;
  clearKeepAlive();
  bgPauseStreak = 0;
  // Drop fetches the phone froze while Muify was in the background.
  renewApiController();
  window.clearTimeout(foregroundTimer);
  foregroundTimer = window.setTimeout(() => {
    const user = currentUser || readLastUser();
    if (!user?.id) return;
    if (!currentUser) currentUser = user;
    showSignedIn(user);
    if (menu) menu.hidden = false;
    bootDone = true;
    const cached = readCachedLibrary(user);
    if (!songs.length && cached?.length) {
      songs = cached;
      libraryCount.textContent = `${songs.length} / 1000`;
      renderLibrary();
    }
    refreshLibrary({quiet: Boolean(songs.length)}).catch((error) => {
      if (isAbortError(error) || songs.length) return;
      setStatus(error.message, 'error');
    });
    ensureCatalog().catch(() => {});
    resumeInterruptedPlayback();
    checkForAppUpdate();
  }, 60);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || document.visibilityState === 'hidden') {
    leftApp = true;
    hiddenAt = Date.now();
    clearIdleTimer();
    savePlaybackState();
    updateMediaPosition();
    // Keep lock-screen / background playback alive when the user leaves Muify.
    if (wantResume && !userPaused && player.src && !player.ended && heardAudio) {
      keepPlayingInBackground();
    }
    return;
  }
  onAppForeground();
});

document.addEventListener('freeze', () => {
  savePlaybackState();
  if (wantResume && !userPaused && player.src && !player.ended) keepPlayingInBackground();
});

window.addEventListener('pagehide', (event) => {
  leftApp = true;
  savePlaybackState();
  if (wantResume && !userPaused && player.src && !player.ended) keepPlayingInBackground();
  if (event.persisted && 'mediaSession' in navigator) {
    navigator.mediaSession.playbackState = (player.paused || userPaused) ? 'paused' : 'playing';
  }
});

window.addEventListener('pageshow', () => {
  if (document.hidden) return;
  onAppForeground();
});

// Prefer a playback audio session on Safari so lock-screen audio can continue.
try {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
} catch (_) { /* ignore */ }

window.addEventListener('popstate', () => {
  // Device back closes the player with the same downward slide as a swipe.
  if (playerExpanded) {
    showShelfWithMini({ fromHistory: true });
    // Never reopen song details after leaving the player.
    if (navView() === 'detail') {
      replaceNav(downloadsView && !downloadsView.hidden ? 'downloads' : 'home');
    }
    if (navView() === 'downloads') {
      if (homeView) homeView.hidden = true;
      if (downloadsView) downloadsView.hidden = false;
    } else {
      if (homeView) homeView.hidden = false;
      if (downloadsView) downloadsView.hidden = true;
    }
    return;
  }
  if (detailOpen) {
    closeSongDetail({ fromHistory: true });
    if (navView() === 'downloads') {
      if (homeView) homeView.hidden = true;
      if (downloadsView) downloadsView.hidden = false;
    } else {
      if (homeView) homeView.hidden = false;
      if (downloadsView) downloadsView.hidden = true;
    }
    return;
  }
  applyNavFromHistory();
  if (isActivelyPlaying()) {
    queueMicrotask(() => ensureStayDepth());
  }
});

window.addEventListener('keydown', (event) => {
  // Soft-block accidental reloads only while a song is actively playing.
  if ((event.key === 'F5') || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')) {
    if (isActivelyPlaying()) {
      event.preventDefault();
      return;
    }
  }
  if (event.key !== 'Escape') return;
  if (logoutDialogOpen) {
    closeLogoutDialog();
    return;
  }
  if (menuIsOpen()) {
    setMenuOpen(false);
    return;
  }
  if (playerExpanded) {
    showShelfWithMini();
    return;
  }
  if (detailOpen) {
    closeSongDetail();
    return;
  }
  if (loadSongOpen) {
    setLoadSongOpen(false);
    return;
  }
  if (downloadsView && !downloadsView.hidden) {
    if (navView() === 'downloads') history.back();
    else showHomeView({ fromHistory: true });
  }
});

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => {
    userPaused = false;
    wantResume = true;
    notePlayIntent();
    startRoutePoll();
    player.play().catch(() => {});
  });
  // Android often routes headset unplug through the Media Session pause action.
  // The same action also fires while play() is still starting — ignore that one.
  navigator.mediaSession.setActionHandler('pause', () => {
    if (playbackJustStarted()) {
      resumeIfStartupPause();
      return;
    }
    pauseForDisconnectedAudio('Paused.');
  });
  navigator.mediaSession.setActionHandler('seekbackward', () => {
    player.currentTime = Math.max(0, player.currentTime - 10);
  });
  navigator.mediaSession.setActionHandler('seekforward', () => {
    player.currentTime = Math.min(player.duration || player.currentTime + 10, player.currentTime + 10);
  });
  try {
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      playNextFromShelf({auto: false});
    });
  } catch (_) { /* some browsers reject nexttrack */ }
  try {
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      playPreviousFromShelf();
    });
  } catch (_) { /* some browsers reject previoustrack */ }
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstall = event;
  installBtn.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  installBtn.hidden = true;
});

if ('serviceWorker' in navigator) {
  // Caching only — update banner is driven by BUILD_ID, not SW waiting state.
  navigator.serviceWorker.getRegistrations().then(async (regs) => {
    for (const reg of regs) {
      const script = reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
      if (script.includes('sw.js?')) {
        try { await reg.unregister(); } catch (_) { /* ignore */ }
      }
    }
    return navigator.serviceWorker.register('/sw.js');
  }).catch(() => {});
}

// Soft-block pull/accidental reloads while audio is active; Refresh uses allowUnload.
window.addEventListener('beforeunload', (event) => {
  if (allowUnload) return;
  if (!activeId || player.paused) return;
  event.preventDefault();
  event.returnValue = '';
});


// enterApp: legacy Muify client behavior used by the previous single-file interface.
async function enterApp(user, {restore = true} = {}) {
  writeLastUser(user);
  showSignedIn(user);
  if (menu) menu.hidden = false;
  const cached = readCachedLibrary(user);
  if (cached?.length) {
    songs = cached;
    libraryCount.textContent = `${songs.length} / 1000`;
    renderLibrary();
  } else if (!songs.length) {
    songs = [];
    libraryCount.textContent = '0 / 1000';
    renderLibrary();
  }
  loadCachedCatalog();
  // Ask for the shelf before opening any audio file. A song download was
  // holding the phone connection so the list arrived late.
  const libraryPromise = refreshLibrary({quiet: Boolean(cached?.length || songs.length)}).catch((error) => {
    if (isAbortError(error) || songs.length) return;
    setStatus(error.message, 'error');
  });
  ensureCatalog().catch(() => {});
  bootDone = true;
  if (restore) {
    libraryPromise.finally(() => {
      restorePlayback().catch(() => {});
    });
  } else if (!statusEl.textContent || statusEl.textContent.startsWith('Restoring')) setIdleStatus();
}

// resetPlayerLocal: legacy Muify client behavior used by the previous single-file interface.
function resetPlayerLocal() {
  clearIdleTimer();
  if (cacheWarm) cacheWarm.abort();
  playToken += 1;
  const previous = activeId;
  wantResume = false;
  userPaused = true;
  try { player.pause(); } catch (_) { /* ignore */ }
  activeId = null;
  activeSong = null;
  storageClear(playbackStorageKey());
  setPlayingUi(false);
  revokeObjectUrl();
  player.removeAttribute('src');
  try { player.load(); } catch (_) { /* ignore */ }
  playerAnimToken += 1;
  clearSheetInline();
  playerPanel.classList.remove('is-open');
  playerPanel.hidden = true;
  miniPlayer.classList.remove('is-visible');
  miniPlayer.hidden = true;
  document.body.classList.remove('has-mini', 'player-open');
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  playerExpanded = false;
  seek.value = '0';
  seek.style.setProperty('--progress', '0%');
  timeCurrent.textContent = '0:00';
  timeTotal.textContent = '0:00';
  setDownloadUi({saved: false});
  if (previous) dropNamedCache(SESSION_CACHE, previous).catch(() => {});
  return previous;
}

// logout: legacy Muify client behavior used by the previous single-file interface.
function logout() {
  // Switch to sign-in immediately; network + cache cleanup run in the background.
  setMenuOpen(false);
  closeLogoutDialog({instant: true});
  resetPlayerLocal();
  storageClear(playbackStorageKey());
  writeLastUser(null);
  songs = [];
  renderLibrary();
  if (menu) menu.hidden = true;
  showAuth();
  bootDone = false;
  fetch('/api/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {'Content-Type': 'application/json'},
    body: '{}',
  }).catch(() => {});
}

// openLogoutDialog: legacy Muify client behavior used by the previous single-file interface.
function openLogoutDialog() {
  if (!logoutDialog) return;
  const token = ++logoutDialogToken;
  setMenuOpen(false);
  const name = currentUser?.displayName || currentUser?.username;
  if (logoutDialogCopy) {
    logoutDialogCopy.textContent = name
      ? `Sign out of @${currentUser.username || name}? Your shelf stays saved — just sign in again to hear it.`
      : 'You’ll leave your private shelf on this phone. Songs stay saved — just sign in again to hear them.';
  }
  logoutDialogOpen = true;
  logoutDialog.hidden = false;
  logoutDialog.classList.remove('is-open');
  document.body.classList.add('confirm-open');
  afterPaint(() => {
    if (token !== logoutDialogToken) return;
    logoutDialog.classList.add('is-open');
    logoutNo?.focus();
  });
}

// closeLogoutDialog: legacy Muify client behavior used by the previous single-file interface.
function closeLogoutDialog({instant = false} = {}) {
  if (!logoutDialog || (!logoutDialogOpen && logoutDialog.hidden)) return;
  const token = ++logoutDialogToken;
  logoutDialogOpen = false;
  logoutDialog.classList.remove('is-open');
  document.body.classList.remove('confirm-open');
  // finish: legacy Muify client behavior used by the previous single-file interface.
  const finish = () => {
    if (token !== logoutDialogToken || logoutDialogOpen) return;
    logoutDialog.hidden = true;
  };
  if (instant || prefersReducedMotion()) finish();
  else setTimeout(finish, 360);
}

authTabLogin?.addEventListener('click', () => setAuthMode('login'));
authTabSignup?.addEventListener('click', () => setAuthMode('signup'));
logoutBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  openLogoutDialog();
});
logoutNo?.addEventListener('click', () => closeLogoutDialog());
logoutDialogScrim?.addEventListener('click', () => closeLogoutDialog());
logoutYes?.addEventListener('click', () => logout());
authForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (authSubmit) authSubmit.disabled = true;
  setAuthStatus(authMode === 'signup' ? 'Creating your account…' : 'Signing in…');
  try {
    // body: legacy Muify client behavior used by the previous single-file interface.
    const body = {
      username: authUsername.value.trim(),
      password: authPassword.value,
    };
    const path = authMode === 'signup' ? '/api/signup' : '/api/login';
    // data: legacy Muify client behavior used by the previous single-file interface.
    const data = await api(path, {method: 'POST', body: JSON.stringify(body)});
    authPassword.value = '';
    await enterApp(data.user);
  } catch (error) {
    setAuthStatus(error.message, 'error');
  } finally {
    if (authSubmit) authSubmit.disabled = false;
  }
});

// boot: legacy Muify client behavior used by the previous single-file interface.
async function boot() {
  if (!history.state?.senak) replaceNav('home');
  if (menu) menu.hidden = true;
  player.setAttribute('playsinline', '');
  player.setAttribute('webkit-playsinline', '');
  player.setAttribute('x-webkit-airplay', 'allow');
  player.playsInline = true;
  player.preload = 'none';
  player.muted = false;
  player.volume = 1;
  watchAudioRoute();
  try { player.defaultMuted = false; } catch (_) { /* ignore */ }
  try { player.disableRemotePlayback = false; } catch (_) { /* ignore */ }
  // Help iOS keep the Now Playing session attached to this element.
  try { player.setAttribute('aria-hidden', 'true'); } catch (_) { /* ignore */ }

  // Paint shelf + last song from phone storage immediately — do not wait on /api/me.
  const lastUser = readLastUser();
  let paintedEarly = false;
  if (lastUser?.id) {
    currentUser = lastUser;
    showSignedIn(lastUser);
    if (menu) menu.hidden = false;
    const cached = readCachedLibrary(lastUser);
    if (cached?.length) {
      songs = cached;
      libraryCount.textContent = `${songs.length} / 1000`;
      renderLibrary();
    }
    const saved = readPlaybackState(lastUser);
    if (saved?.song?.id) {
      paintSongUi(saved.song, {expanded: false});
      wantResume = false;
      userPaused = true;
      setPlayingUi(false);
    } else {
      setIdleStatus();
    }
    paintedEarly = true;
  }

  try {
    const data = await api('/api/me');
    await enterApp(data.user, {restore: true});
  } catch (error) {
    if (isAbortError(error)) return;
    if (paintedEarly) {
      // Network blip: keep the local shelf/song. Real 401 already opened auth.
      bootDone = true;
      if (!activeSong) setIdleStatus();
    } else {
      showAuth();
    }
  }
  checkForAppUpdate();
}

boot();
