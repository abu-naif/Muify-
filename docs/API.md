# HTTP API

The browser calls the same origin. Cookies are included. JSON errors look like `{ "error": "message" }`.

Unless noted, `/api/*` routes require a valid session. Music routes also require Premium (or an admin role). A missing session is 401. A signed-in account without music access is 403 `Premium subscription required.`

Writes from another site are rejected: a non-GET request whose `Origin` host differs from `Host`, or whose `Sec-Fetch-Site` is `cross-site`, returns 403. Most API calls are also rate-limited per client address (`api_requests_per_minute`, default 300). `/api/updates`, `/api/stream/`, and `/api/artwork/` skip that budget. Stream and artwork can be authorized by the session cookie or by a signed `t` query token.

## Session and account

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/signup` | Creates a `user`. Body: `username` (3–24 letters, numbers, underscores), `password` (8–200), optional `displayName`, `email`, `avatarUrl`, `invitation`. Applies registration policy. Sets the session cookie. 201. |
| `POST` | `/api/login` | Checks the password in constant time even when the user is missing. If TOTP is enrolled, requires `otp`. Rate-limited by `login_attempts` per 15 minutes. Sets the cookie. |
| `POST` | `/api/logout` | Deletes the hashed session and clears the cookie. |
| `GET` | `/api/me` | Current user, settings, and stats when the account may hear music. Seeds the shelf on first access. |
| `GET` | `/api/account` | Profile fields. |
| `PATCH` | `/api/account` | Updates display name, email, and avatar URL after validation. |
| `GET` | `/api/settings` | `{ autoDownload, volume }`. |
| `PATCH` | `/api/settings` | Updates those two preferences. |

## Health, version, push

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/health` | Build, worker state, track cap. Does not require a useful body from the client. Still sits on the user router, so the usual gates apply. |
| `GET` | `/api/version` | `{ build, revision }`. `revision` is the hashed JS filename in `frontend/dist/index.html`. |
| `GET` | `/api/updates` | Server-sent events. Sends the revision when it changes, otherwise a ping every two seconds. |
| `GET` | `/api/push/key` | VAPID public key for push subscription. |
| `POST` | `/api/push/subscribe` | Stores a browser push subscription (`endpoint`, `keys.p256dh`, `keys.auth`). |

## Home, library, search

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/home` | Greeting, hero, weekly groups, daily mix, recent plays, playlists, stats, download counts, storage. |
| `GET` | `/api/explore` | Stored-catalog rows for the Explore page. |
| `GET` | `/api/search?q=&scope=` | Local matches plus YouTube Music songs, artists, and albums. `scope=local` skips the external call. A YouTube URL or id returns that one song. |
| `GET` | `/api/tracks?scope=&limit=&offset=` | `scope=library` (default) is the caller’s shelf. `scope=all` is ready tracks in the shared catalog. Page size is capped by `api_page_size`. |
| `GET` | `/api/tracks/{id}` | One track, including a fresh `streamUrl` token. |
| `DELETE` | `/api/tracks/{id}` | Removes the caller’s library row. Deletes the file only when no library, playlist, or favourite still references it. |
| `POST` | `/api/tracks/{id}/play` | Counts a play and returns a history id. |
| `GET` | `/api/history` | Recent listening events. |
| `POST` | `/api/history/{id}` | Adds listened seconds onto that event. |
| `GET` | `/api/artists/{name}` | Tracks whose artist matches, plus follow state. |
| `GET` | `/api/albums/{name}` | Tracks whose album matches. |
| `GET` | `/api/follows` | Followed artists. |
| `POST` | `/api/follows` | Body `{ name }`. Follows that artist string. |
| `DELETE` | `/api/follows/{name}` | Unfollows. |

## Recommendations and listening events

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/recommendations/home?limit=20&exclude=` | Multi-seed personalized Home feed blending recent mood, rediscoveries (unplayed ≥5 days), acoustic/taste clusters, and YouTube Music radio. |
| `GET` | `/api/recommendations/next?trackId=&videoId=&limit=8&exclude=` | Session-aware next-song ranking combining time-decayed transitions, 45-minute session context, acoustic cosine similarity, collaborative co-listens, metadata, and YTMusic radio/related tracks. |
| `POST` | `/api/listening-events` | Records `play`, `skip`, `complete`, `like`, `unlike`, or `transition` with `position`, `duration`, and `source`; invalidates the caller’s recommendation cache. |
| `GET` | `/api/listening-events?limit=50` | Recent listening events for the signed-in listener. |

## Favourites and playlists

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/favourites` | The caller’s favourites. |
| `POST` | `/api/favourites` | Body includes a track id. Adds a favourite, enforcing the quota. |
| `POST` | `/api/favourites/{id}` | Toggles. Returns whether it is now a favourite. |
| `DELETE` | `/api/favourites/{id}` | Removes it. |
| `GET` | `/api/playlists` | Summaries for the caller. |
| `POST` | `/api/playlists` | Body `name`, optional `description`. Enforces the playlist cap. |
| `GET` | `/api/playlists/{id}` | One playlist and its tracks. Only the owner. |
| `PATCH` | `/api/playlists/{id}` | Renames or edits the description. |
| `DELETE` | `/api/playlists/{id}` | Deletes the playlist and its links. |
| `POST` | `/api/playlists/{id}/tracks` | Appends a track the caller can hear. |
| `DELETE` | `/api/playlists/{id}/tracks/{track_id}` | Removes that track from the playlist. |

## Downloads

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/downloads` | The caller’s jobs and a summary of active and queued counts, plus worker health. |
| `POST` | `/api/downloads` | Body is a video id, a YouTube URL, or search metadata. Enqueues. Returns the track, job, and whether a new job was created. |
| `DELETE` | `/api/downloads/{id}` | Cancels the caller’s job. |
| `POST` | `/api/downloads/{id}/retry` | Puts a failed or cancelled job back to `queued` when policy allows. |

Import admission checks maintenance mode, the import switch, daily quota, duration, disk reserve, library cap, and queue length before a new job is inserted.

## Audio

| Method | Path | What it does |
| --- | --- | --- |
| `GET`, `HEAD` | `/api/stream/{id}?t=` | The audio file. Cookie or token. Honors Range. Sets stream lease and byte-rate hints consumed by the bandwidth middleware. Header `X-Muify-Offline: 1` is rejected when offline saves are disabled. |
| `GET` | `/api/artwork/{id}?t=` | JPEG cover, or 404. |
| `GET` | `/api/playback-settings` | `prefetch_enabled`, `prefetch_bytes`, `offline_enabled`, `announcement`. |

## Live Jam sessions

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/jam` | Creates a 6-character Jam room (optionally seeded with current queue, index, position, play state, and `guestsCanControl`). |
| `GET` | `/api/jam/{code}` | Validates and returns the live room snapshot with per-recipient signed `streamUrl` tokens. |
| `POST` | `/api/jam/{code}/leave` | Leaves the Jam room (transfers host if another participant remains, or closes when empty). |
| `DELETE` | `/api/jam/{code}` | Host/admin ends the Jam immediately and notifies all connected participants. |
| `WS` | `/api/jam/{code}/ws?client=web\|android` | Real-time Jam sync socket. Broadcasts `state` with `serverTimeMs` for drift-compensated sync; accepts `play`, `pause`, `seek`, `next`, `previous`, `set_track`, `set_queue`, `add_track`, `remove_track`, `set_permissions`, `sync`, and `end`. |

## Membership

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/subscription/status` | Effective status, whether a request is allowed, expiry, and the public message. |
| `POST` | `/api/subscription/request` | Opens one pending request when policy allows. 201. |
| `GET` | `/api/subscription/history` | The caller’s membership events. Private admin notes stay hidden. |
| `PATCH` | `/api/subscription/notifications/{id}/read` | Marks that notice read. |

## Administration

Every path below is under `/api/admin` and requires an admin session. `require_admin` loads the user and checks the role. Several destructive calls also require the body or query `confirm` to match an expected phrase, and user deletion protects the last administrator.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/settings` | All typed settings with current values. |
| `PATCH` | `/settings` | Validates and stores a partial update. Writes an audit row. |
| `GET` | `/overview` | Counts, storage, worker, and host snapshot. |
| `GET` | `/analytics` | Series for the requested day window. |
| `GET` | `/tracks` | Searchable, paged catalog. |
| `PATCH` | `/tracks/{id}` | Metadata, hidden, featured, artwork URL. |
| `POST` | `/tracks/delete` | Bulk delete of tracks. |
| `POST` | `/tracks/{id}/reimport` | Queues the video again. |
| `POST` | `/imports` | Admin bulk import of individual video URLs (up to 50). |
| `GET` | `/jobs` | Paged jobs, optional status filter. |
| `POST` | `/jobs/{id}/{action}` | `cancel`, `retry`, or priority change, depending on the action the panel sends. |
| `GET` | `/users` | Paged accounts. |
| `POST` | `/users` | Creates an account. |
| `PATCH` | `/users/{id}` | Role, status, suspension, quotas. |
| `DELETE` | `/users/{id}` | Deletes the account when `confirm` matches and the account is not the last admin. |
| `GET` | `/users/{id}/sessions` | Sessions for that account. Tokens are not returned in raw form. |
| `DELETE` | `/users/{id}/sessions` | Revokes one session or all of them. Also bumps `audio_revoked_at` so old stream tokens die. |
| `GET` | `/invitations` | Outstanding invites. |
| `POST` | `/invitations` | Creates a single-use invitation. The raw code is returned once. Only its digest is stored. |
| `DELETE` | `/invitations/{digest}` | Revokes it. |
| `GET` | `/catalog` | Artist and album groups. |
| `POST` | `/catalog/rename` | Renames an artist or album string on matching tracks. |
| `GET` | `/playlists` | Platform playlist list. |
| `DELETE` | `/playlists/{id}` | Deletes one, with confirmation. |
| `GET` | `/logs` | Paged audit events. |
| `GET` | `/notifications` | Alerts. |
| `PATCH` | `/notifications/{id}` | Updates alert state. |
| `GET` | `/notifications/summary` | Unread alerts and pending membership requests. |
| `PATCH` | `/notifications/{id}/read` | Marks an alert read. |
| `GET` | `/storage` | Disk and directory sizes. |
| `POST` | `/storage/{action}` | Cleanup, integrity check, or related maintenance action. |
| `GET` | `/backups` | Backup rows. |
| `POST` | `/backups` | Queues a SQLite backup. |
| `GET` | `/backups/{id}/download` | Downloads that backup file. Admin only. |
| `POST` | `/backups/{id}/verify` | Recomputes the checksum and SQLite integrity. |
| `GET` | `/security/totp` | Whether this admin has TOTP. |
| `POST` | `/security/totp/{action}` | Begin enrollment, confirm, or disable. |
| `GET` | `/storage-scans` | Recent scans. |
| `POST` | `/storage-scans` | Starts a scan. |
| `GET` | `/subscribers` | Regular accounts with membership status, filters, and counts. |
| `GET` | `/subscribers/{id}` | One member. |
| `GET` | `/subscribers/{id}/history` | Events, including private notes. |
| `POST` | `/subscribers/bulk-grant` | Grants many accounts. Body must include `confirm: "CONFIRM"` and 1–100 ids. |
| `POST` | `/subscribers/bulk-revoke` | Revokes many accounts, same confirmation rules. |
| `POST` | `/subscribers/{id}/{action}` | `grant`, `approve`, `reject`, `revoke`, `restore`, or `extend`. |
| `PATCH` | `/subscribers/{id}` | Updates expiry or the private note through the `update` transition. |
| `GET` | `/subscription-requests` | Requests filtered by status. |
| `GET` | `/subscription-settings` | Membership settings only. |
| `PATCH` | `/subscription-settings` | Updates those settings. |

Membership actions go through `subscriptions.transition`, which locks the writer, checks the expected version when one was sent, and records an event.

## Static site

| Path | What it does |
| --- | --- |
| `/assets/*` | Built JS and CSS. Cached as immutable. |
| `/sw.js`, `/manifest.webmanifest`, `/icons/*` | Files from `frontend/dist` with a short or no-cache policy. |
| any other non-API path | The file if it exists inside `frontend/dist`, otherwise `index.html`. |
