# Files

This is the project source. Installed trees (`.venv`, `frontend/node_modules`) and runtime data (`data/`, `frontend/dist`) are omitted.

## Repository root

| File | Role |
| --- | --- |
| `README.md` | How to run Muify and where the rest of the docs live |
| `start.py` | Process entry. Parses `--host` and `--port`, then runs Uvicorn on `backend.app.main:app`. `--origin` and `--no-browser` are accepted and ignored so older service files still start. |
| `requirements.txt` | Python packages: yt-dlp, FastAPI, Uvicorn, SQLAlchemy, ytmusicapi, httpx, python-multipart, pywebpush, pytest |
| `muify.service` | systemd user unit. Working directory is this repo. Starts `start.py` on `127.0.0.1:8200`. |
| `setup-tailscale.sh` | Host helper for the Tailscale path used in front of port 8200 |
| `.gitignore` | Ignores `.venv`, caches, `data/`, and `frontend/node_modules` |
| `index.html` | Previous client markup. Not served once `frontend/dist` exists. |
| `app.js` | Previous client, about three thousand lines, one global script. Not served by the current app. |
| `styles.css` | Styles for that previous client |
| `sw.js` | Service worker for that previous client |
| `manifest.webmanifest` | Web app manifest for the previous client |
| `icons/` | Source PNG icons (`icon-192`, `icon-512`, apple touch, logo). The React app copies the sizes it needs into `frontend/public/icons`. |

## `backend/`

| File | Role |
| --- | --- |
| `backend/__init__.py` | Package marker |
| `backend/admin.py` | `python -m backend.admin USERNAME`. Promotes an existing account to superadmin, or clears TOTP with `--reset-mfa`. |
| `backend/worker.py` | `python -m backend.worker`. Initializes the database and runs the download loop under the shared runtime lock. Use with `MUIFY_EMBED_WORKER=0` on the API. |
| `backend/restore.py` | Offline database restore. Refuses to run while the API lock is held. |
| `backend/subscription_migrate.py` | One-shot membership migration helper used before or beside normal startup. |

## `backend/app/` — the server

| File | Role |
| --- | --- |
| `__init__.py` | Package marker |
| `main.py` | App factory, startup threads, middleware, static files, SPA fallback |
| `config.py` | Paths and environment limits. `get_settings()` is cached. |
| `db.py` | SQLite engine, WAL, foreign keys, request sessions |
| `models.py` | Users, sessions, tracks, jobs, playlists, favourites, history, follows, settings, search cache, push subscriptions |
| `admin_models.py` | Settings, audit, alerts, leases, usage, backups, invitations, metrics, rate buckets, scans, worker heartbeats |
| `subscription_models.py` | Membership, request, event, and notice tables |
| `routes.py` | Listener API under `/api` |
| `admin_api.py` | Admin API under `/api/admin` |
| `jam.py` | Live collaborative Jam rooms over REST + WebSockets (`/api/jam`) |
| `subscription_api.py` | Member and admin membership routes |
| `library.py` | Library, queue, playlist, favourite, and stats rules |
| `recommend.py` | Personalized server-side recommendation engine (multi-seed Home, session-aware queue, time-decayed Markov, collaborative filtering, acoustic similarity, MMR diversity, YTMusic radio) |
| `audio_features.py` | Pure-stdlib + `ffmpeg` 8-float acoustic vector extraction and cosine similarity |
| `search.py` | Local search and cached YouTube Music search |
| `youtube.py` | yt-dlp download, remux, transcode, thumbnail save |
| `conversions.py` | Cross-worker slot for ffmpeg work |
| `worker.py` | Claim, run, retry, and recover download jobs |
| `worker_health.py` | Heartbeat rows the health endpoint reads |
| `security.py` | Passwords, sessions, stream tokens, YouTube id checks |
| `admin_auth.py` | Admin dependency, login and API rate budgets |
| `admin_limits.py` | Registration, import, and stream admission |
| `admin_settings.py` | Typed setting catalog, reads, writes, audit rows |
| `admin_ops.py` | Health sample, alerts, backups, temp cleanup, monitor loop |
| `admin_migrate.py` | Additive column and table migration |
| `migrate.py` | Import of songs left by the previous schema |
| `subscriptions.py` | Membership transitions |
| `bandwidth.py` | Per-chunk delay on audio responses |
| `compression.py` | Gzip that leaves media and event streams alone |
| `deletion.py` | Puts back or finishes files staged as `.delete-*` after a crash |
| `storage_scan.py` | Background scan of audio files |
| `runtime_lock.py` | `flock` so restore and the live server do not overlap |
| `totp.py` | Authenticator codes |
| `updates.py` | Frontend revision, VAPID key, web push, revision watcher |

Function-level notes for each of these are in [FUNCTIONS.md](FUNCTIONS.md).

## `frontend/`

| File | Role |
| --- | --- |
| `package.json` | Scripts: `dev`, `build` (`tsc` then Vite), `preview`, `test` |
| `package-lock.json` | Locked npm tree |
| `index.html` | Vite shell. The production build emits the `index.html` the API serves. |
| `vite.config.ts` | Vite and React plugin, build output |
| `tsconfig.json` | TypeScript project |
| `tailwind.config.js` | Theme tokens used by the music UI |
| `postcss.config.js` | Tailwind and Autoprefixer |
| `public/manifest.webmanifest` | Installable app metadata for the React build |
| `public/sw.js` | Production service worker: shell cache, update notification, launch URL |
| `public/icons/` | Icons shipped with the build |
| `src/main.tsx` | React root, pull-to-refresh lock, service worker registration |
| `src/App.tsx` | Routes, auth gates, the single audio element |
| `src/index.css` | Global styles |
| `src/admin.css` | Administration layout |
| `src/api.ts` | `fetch` wrapper and `ApiError` |
| `src/session.ts` | Signed-in user store |
| `src/cache.ts` | Query cache |
| `src/useCachedQuery.ts` | React hook over that cache |
| `src/player.ts` | Playback store |
| `src/jam.ts` | Live Jam WebSocket store and playback sync |
| `src/jamBridge.ts` | Lightweight bridge connecting `player.ts` transport controls to active Jam sessions |
| `src/offline.ts` | Device copies of songs |
| `src/premium.ts` | Access checks and menu placement |
| `src/types.ts` | Shared TypeScript types |
| `src/format.ts` | Time and byte formatting |
| `src/nav.ts` | Which routes stay mounted, search URL, keyboard detection |
| `src/version.ts` | Page revision and reload |
| `src/notifyChoice.ts` | Whether to ask for update notifications |
| `src/vite-env.d.ts` | Vite client types |
| `src/components/Shell.tsx` | Navigation frame |
| `src/components/PlayerBar.tsx` | Seek bar, full bar, mini player |
| `src/components/music.tsx` | Logo, artwork, track row, empty state, pills |
| `src/components/Premium.tsx` | Membership, account, profile menu, access monitor |
| `src/components/UpdateBar.tsx` | New-build banner and push subscribe |
| `src/pages/Auth.tsx` | Welcome, login, signup |
| `src/pages/Home.tsx` | Home shelf |
| `src/pages/Library.tsx` | Library and favourites |
| `src/pages/Search.tsx` | Explore and search |
| `src/pages/Downloads.tsx` | Server download queue |
| `src/pages/Jam.tsx` | Live collaborative Jam room UI (`/jam` and `/jam/:code`) |
| `src/pages/More.tsx` | Album, artist, playlist, now playing, queue, stats, settings, profile |
| `src/pages/Admin.tsx` | Administration panels |
| `src/pages/Subscribers.tsx` | Subscriber table and membership actions |
| `tests/*.test.mjs` | Node tests for format, nav, player helpers, premium placement, shell, and the service worker |

## `scripts/`

| File | Role |
| --- | --- |
| `activate-muify.sh` | Install and start the user systemd unit. Disables `senak.service` when that unit file exists. Removes a `~/Senak` symlink that points at `Muify`. |
| `activate-premium.sh` | Host activation checks for the membership migration and the Premium routes |
| `generate_function_docs.py` | Writes `docs/Muify_Function_Reference.md` and the roff/PDF companions |

## `tests/`

| File | Role |
| --- | --- |
| `conftest.py` | Temporary database and app fixture. Downloads are faked. |
| `test_muify.py` | Auth, library, playlists, favourites, history, streaming ranges |
| `test_admin.py` | Admin authorization, settings, users, backups, cross-site rejection |
| `test_subscriptions.py` | Requests, grants, expiry, capacity, history |
| `test_activation.py` | Premium activation expectations |
| `test_download_recovery.py` | Worker claim and stale-job recovery |
| `test_legacy.py` | Guard that the legacy import path still loads |

## `docs/`

| File | Role |
| --- | --- |
| `README.md` | This documentation index |
| `ARCHITECTURE.md` | Runtime picture |
| `WEBSITE.md` | Screens |
| `API.md` | HTTP routes |
| `FUNCTIONS.md` | Function behavior |
| `FILES.md` | This file |
| `ADMIN.md` | Operator notes |
| `SUBSCRIPTIONS.md` | Membership notes |
| `DOWNLOAD_RECOVERY.md` | Queue recovery notes |
| `IMPLEMENTATION.md` | Scope and limits |
| `Muify_Function_Reference.md` | Generated symbol list |

## `data/` at runtime

Created by `init_db()`. Not source.

| Path | Role |
| --- | --- |
| `senak.sqlite3` | Database |
| `senak.runtime.lock` | Live-process lock |
| `audio/` | Song files. Names are checked by `safe_file_name` before they are served. |
| `artwork/` | JPEG covers |
| `temporary/` | Per-job working directories, removed after success or by the 24-hour cleanup |
| `audio_secret` | Stream-token HMAC key, mode `0600` when the OS allows it |
| `vapid_private.pem` | Web Push signing key, created on first use |
| `backups/` | Database backup files recorded in `admin_backups` |
