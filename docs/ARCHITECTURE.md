# Architecture

Muify is one website and one API process. The browser talks only to that process. The process owns SQLite, the audio files, and the background threads that download and watch the host.

```
Browser (React in frontend/dist)
        │  cookie senak_session, JSON /api/*, audio Range requests
        ▼
Uvicorn  →  FastAPI app (backend/app/main.py)
        │
        ├── /api/*            user, admin, and membership routes
        ├── /assets/*         hashed frontend bundles
        └── everything else   index.html or a file from frontend/dist
        │
        ├── SQLite            data/senak.sqlite3
        ├── data/audio        finished songs
        ├── data/artwork      cover images
        └── data/temporary    a download while it is running
```

`start.py` prints the URL and runs `backend.app.main:app`. The first import builds the app through `create_app()`.

## Startup

`create_app()` does this, in order:

1. Takes a shared runtime lock (`data/senak.runtime.lock`) so a database restore cannot run while the server is up.
2. `init_db()` creates directories, migrates columns, creates missing tables, imports any leftover legacy songs, finishes interrupted deletions, and applies the one-time Premium migration.
3. Starts daemon threads:
   - `muify-downloads` when `MUIFY_EMBED_WORKER` is not `0`
   - `muify-monitor` for host samples, alerts, temporary cleanup, and backups
   - `muify-scan` for audio container checks
   - `muify-updates` unless `MUIFY_UPDATE_WATCH=0`
4. Mounts the user router, the admin router, and the subscription routers.
5. Adds middleware: API rate limit and cross-site checks, session-cookie refresh, security headers, bandwidth pacing on `/api/stream/`, and gzip that skips audio, artwork, backups, and the update stream.
6. Serves `frontend/dist` when that folder exists. Hashed files under `/assets` are cached for a year. HTML, the web manifest, and `sw.js` are `no-cache`.

Unknown paths that are not `/api/...` return `index.html`, so React Router can handle `/library`, `/now`, and `/admin`.

## Sign-in

Passwords are PBKDF2-SHA256, compatible with accounts created by the previous server. A successful login stores only the SHA-256 of the session token. The raw token goes into the `senak_session` cookie. Each authenticated response refreshes that cookie, so an app that is opened regularly stays signed in.

`GET /api/me` is the first call after the page loads. The React session store keeps the last user in `localStorage` so the shell can paint immediately, then replaces it with the server answer. A 401 clears that cache.

Roles are `user`, `admin`, and `superadmin`. The public signup form always creates a `user`. Promotion happens only through `python -m backend.admin USERNAME` on the machine.

## Who can hear music

An account and a membership are separate.

- Administrators always have access.
- A regular account needs a subscription row whose effective status is `active`.
- `expired` is computed when `expires_at` is in the past, even if the stored status is still `active`.
- Routes that play or browse the library sit behind that check. Account, subscription, and sign-in routes stay available so a person without Premium can still request it.

The React app sends anyone without access to `/subscription`.

## A page load

1. `frontend/src/main.tsx` mounts React and, in production, registers `/sw.js`.
2. `App` calls `useSession.boot()`, which hits `/api/me`.
3. `RequireAuth` sends guests to `/welcome`. `RequirePremium` sends inactive members to `/subscription`.
4. `Shell` draws the sidebar or bottom navigation and keeps Home, Explore, Search, Library, and Downloads mounted after the first visit so switching tabs does not throw away scroll position.
5. Pages read through `useCachedQuery`. The cache lives in memory, `localStorage`, and IndexedDB. A stale value is shown at once and then replaced.

## A play

1. A track row calls `usePlayer.playSong` or `playTracks`.
2. If the song is only a search hit, the player asks the server to enqueue it and waits until `status` is `ready` and `streamUrl` exists.
3. One hidden `<audio id="muify-audio">` element lives on `document.body` for the life of the tab. It is zero-size, not `display: none`, so iOS will actually play it.
4. The element loads `/api/stream/{id}` with the session cookie, or with a signed `t` token when the cookie is not sent (media session, some mobile loads).
5. The stream route checks the user, the file, offline-save policy, and a playback lease, then returns the file with `Range` support and `Cache-Control: private, max-age=86400`. That cache policy is what lets the browser seek without restarting at zero.
6. `BandwidthMiddleware` delays each audio chunk so the aggregate and per-account byte rates stay inside the admin settings.
7. The player records a history row on start and posts listened seconds as time advances. Media Session actions map to play, pause, next, and previous.

Shuffle builds an order that starts at the current song. Repeat cycles off → all → one. Previous restarts the song after three seconds, otherwise it steps back.

## A download

1. Search, a pasted YouTube link, or an admin import calls `library.enqueue`.
2. The server accepts only an 11-character YouTube id, or a YouTube URL that parses to one. Other hosts are rejected.
3. One `tracks` row and one `jobs` row exist per video id. A second request for a song that is already ready just adds it to that user's library.
4. The worker claims the oldest highest-priority `queued` job inside `BEGIN IMMEDIATE`, so two workers cannot take the same job.
5. yt-dlp writes into `data/temporary/{job id}`. Progress heartbeats land on the job row. After ninety seconds without a heartbeat, `recover_stale` requeues or fails the job.
6. The file is remuxed or transcoded according to the `audio_format` setting, checked, and moved into `data/audio`. Artwork is saved beside it.
7. The track becomes `ready`. The player, which has been polling the track, starts streaming.

Queue pause, maintenance mode, resource protection, and `download_concurrency` all stop new claims. A job already downloading is allowed to finish.

## Data model, in one pass

| Table | Holds |
| --- | --- |
| `users`, `sessions`, `user_settings` | Accounts, hashed sessions, volume and auto-download |
| `tracks`, `library_items` | The shared song catalog and each person's shelf |
| `jobs` | Download queue |
| `playlists`, `playlist_tracks`, `favourites`, `follows`, `listening_history` | Personal collections |
| `subscriptions` and related tables | Premium state, requests, events, notices |
| `admin_settings`, `audit_events`, `admin_alerts` | Runtime limits, audit, alerts |
| `stream_leases`, `usage_days`, `rate_buckets` | Who is playing, bytes, login and API budgets |
| `admin_backups`, `admin_storage_scans`, `worker_heartbeats` | Operations |

Artist and album pages are groupings of track metadata. There is no separate artist or album table.

## What the root HTML files are

`index.html`, `app.js`, `styles.css`, and `sw.js` at the repository root are the previous client. After `npm run build --prefix frontend`, the server reads `frontend/dist` only. Keep the root files as history. Do not expect a change there to appear on the website.
