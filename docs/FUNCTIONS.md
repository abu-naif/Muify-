# Functions

Every function in the running server and the React website, grouped by file. Each line says what the function does when it runs.

HTTP handlers and the paths they serve are also listed in [API.md](API.md). Screen components are also listed in [WEBSITE.md](WEBSITE.md).

The previous single-file client (`app.js`) is indexed at the end. The server does not serve it.

## Server entry

### `start.py`

| Function | How it works |
| --- | --- |
| `main` | Reads `--host` (default `127.0.0.1`) and `--port` (default `8200`), drops the unused origin and browser flags, and starts Uvicorn on `backend.app.main:app`. |

### `backend/admin.py`

| Function | How it works |
| --- | --- |
| `main` | Loads the database, finds the username, optionally clears TOTP, sets `role` to `superadmin` and `account_status` to `active`, and writes an audit row. |

### `backend/worker.py`

| Function | How it works |
| --- | --- |
| `main` | Initializes the database, takes the shared runtime lock, and runs `worker_loop` until Ctrl-C. |

### `backend/restore.py`

| Function | How it works |
| --- | --- |
| `restore` | Requires the confirmation text to equal the database filename. Verifies the backup, takes the exclusive runtime lock, writes a `pre-restore-*.sqlite3` snapshot, replaces the live database with the SQLite backup API, and verifies the result. Audio files are left alone. |
| `main` | Reads `backup_id` and `--confirm-restore`, calls `restore`, and prints the recovery snapshot path. |

### `backend/subscription_migrate.py`

| Function | How it works |
| --- | --- |
| `main` | Sets `MUIFY_EXISTING_SUBSCRIPTIONS` to `retain` or `require-approval`. `--dry-run` only prints how many regular accounts exist and whether the migration already ran. Without it, the command takes the exclusive lock, calls `init_db`, and prints the resulting membership counts. The choice is applied once. |

## Application core

### `backend/app/main.py`

| Function | How it works |
| --- | --- |
| `init_db` | Rejects an unknown `MUIFY_EXISTING_SUBSCRIPTIONS` value. Creates data directories at mode `0700`. Migrates existing tables, creates missing ones, imports legacy songs, recovers staged deletions, and runs the Premium migration once. Tightens the database file to `0600` when the OS allows it. |
| `_frontend_dir` | Returns `frontend/dist`. |
| `HashedAssets.get_response` | Serves built assets and marks successful responses cacheable for a year. |
| `create_app` | Builds FastAPI, starts the worker, monitor, scanner, and update threads, installs error handlers and middleware, mounts routers and `/assets`, and falls back to `index.html` for non-API paths. |
| `__getattr__` | Builds the app the first time something imports `backend.app.main:app`. |

Inside `create_app`, the nested handlers do this:

| Nested function | How it works |
| --- | --- |
| `lifespan` | Holds the runtime lock for the life of the process and joins the background threads on shutdown. |
| `http_error` | Turns `HTTPException.detail` into `{ "error" }`. |
| `database_error` | Returns 503 with `Retry-After` when SQLite reports locked or busy. Other database errors are 500. |
| `private_api` | Blocks cross-site writes, applies the API rate budget off the event loop, refreshes the session cookie, and sets nosniff, referrer, frame, and cache headers. |
| `spa` | Serves a file inside `frontend/dist` or `index.html`. Rejects paths that escape the directory. `/api` is never treated as a page. |

### `backend/app/config.py`

| Function | How it works |
| --- | --- |
| `_path` | Uses the environment variable when it is set, otherwise the default path. |
| `get_settings` | Builds the cached `Settings` object: database, media directories, track cap, job delay, worker flag, and related numbers. |
| `clear_settings` | Drops that cache so tests can change the environment. |

### `backend/app/db.py`

| Function | How it works |
| --- | --- |
| `_on_connect` | Enables foreign keys, WAL, and a 5 second busy timeout on every SQLite connection. |
| `get_engine` | Creates the engine once. `check_same_thread` is off because workers and the API share it. |
| `get_sessionmaker` | Returns the session factory bound to that engine. |
| `session_scope` | Commits on success, rolls back on failure, always closes. Used by background threads. |
| `get_db` | Same commit behavior as a FastAPI dependency, one session per request. |
| `reset_db` | Disposes the engine. Tests call this between cases. |

## Security and admission

### `backend/app/security.py`

| Function | How it works |
| --- | --- |
| `normalize_username` | Lowercases and accepts only 3–24 characters of `a-z`, `0-9`, and `_`. |
| `hash_password` | PBKDF2-SHA256, 200,000 rounds, random salt, stored as `pbkdf2$rounds$salt$digest`. |
| `verify_password` | Recomputes the digest and compares it in constant time. A malformed stored hash returns false. |
| `new_session_token` | 32 bytes of URL-safe randomness. Only its SHA-256 is stored. |
| `audio_secret` | Reads or creates `data/audio_secret`. |
| `make_audio_token` | HMAC of `track:user:expiry`, valid for 14 days. |
| `verify_audio_token` | Checks signature, expiry, account status, and `audio_revoked_at`. Returns the user id or nothing. |
| `parse_youtube_id` | Accepts a bare 11-character id or an `http(s)` URL on youtube.com, music.youtube.com, youtu.be, or youtube-nocookie.com. Rejects credentials, odd ports, and other hosts. |
| `watch_url` | Builds `https://www.youtube.com/watch?v=` plus a validated id. |
| `allowed_image_url` | Keeps only `https` URLs on the known YouTube image hosts. |
| `safe_file_name` | Rejects empty names, `.`, `..`, slashes, NUL, and hidden names. |
| `artist_key` | Casefolds and collapses whitespace so follow matching is stable. |

### `backend/app/admin_auth.py`

| Function | How it works |
| --- | --- |
| `allowed_account` | True when the account is active, or a suspension has expired. Banned and suspended accounts fail. |
| `require_admin` | FastAPI dependency. 401 without a session, 403 unless the role is `admin` or `superadmin`. |
| `superadmin` | True only for `superadmin`. Used where a normal admin must not demote the last owner. |
| `take_rate` | Increments a `rate_buckets` row and returns false once `maximum` is hit inside the window. |
| `client_key` | Identity string from the request client address, used as the rate-limit key. |
| `login_event` | Records a successful or failed login for the audit log. |
| `api_rate_allowed` | Applies `api_requests_per_minute` through `take_rate`. |

### `backend/app/admin_limits.py`

| Function | How it works |
| --- | --- |
| `lock` | Upgrades the current transaction with `BEGIN IMMEDIATE` once, so quota checks and the following writes are atomic. |
| `quota` | Per-user override from the `quotas` JSON, otherwise the global admin setting. |
| `registration` | Refuses closed registration, maintenance, a full user cap, and a missing or used invitation. Marks a valid invitation used. |
| `import_admission` | Refuses paused imports, regular users when imports are disabled, the daily import cap, a full queue, storage quota, disk reserve, temporary-space cap, and overlong duration. |
| `stream_admission` | Refuses hidden tracks for regular users, expired leases are deleted, then a new lease is created only when listener and per-user caps, maintenance, and daily or monthly byte quotas allow it. Prefetch requests are marked and still consume a lease. |

### `backend/app/totp.py`

| Function | How it works |
| --- | --- |
| `new_secret` | 20 random bytes, base32, for an authenticator app. |
| `code_at` | RFC 6238 code for one 30-second step. |
| `verify` | Accepts the current step and one step either side, rejects a code already used (`last_step`), and returns the accepted step. |

### `backend/app/admin_settings.py`

| Function | How it works |
| --- | --- |
| `s` | Builds one `Spec`: default, group, help, min, max, choices. |
| `group` | Registers a block of specs into `SPECS`. The groups are limits, streaming, server health, maintenance, backups, security, and subscriptions. |
| `value` | Reads a setting from the transaction cache, then the `admin_settings` table, then the spec default. |
| `audit` | Inserts an `audit_events` row. |
| `set_values` | Validates each change against its spec and writes the JSON value plus an audit record. Unknown keys and out-of-range values are rejected. |

## Library and search

### `backend/app/library.py`

| Function | How it works |
| --- | --- |
| `http_error` | Builds an `HTTPException` the route layer turns into JSON. |
| `music_path` | Joins a safe file name onto the music directory. Unsafe names do not resolve. |
| `artwork_file` | Resolves the track’s artwork path the same way. |
| `artwork_url` | Public `/api/artwork/{id}` URL when a cover file exists. |
| `user_context` | The caller’s library ids, favourite ids, and library rows, loaded once for a response. |
| `track_dict` | JSON shape the website expects: title, artist, status, counts, favourite flag, stream URL. |
| `dump_tracks` | Maps `track_dict` over a list. |
| `playlist_summaries` | Name, count, and cover for each of the caller’s playlists. |
| `job_dict` | JSON shape for a download job, including progress, speed, and ETA. |
| `ensure_settings` | Creates the default volume and auto-download row if the user has none. |
| `seed_shelf` | Gives a brand-new member a starting library entry when the catalog already has music, so Home is not empty. |
| `ready_count` | Number of tracks whose status is `ready`. |
| `_delete_track_files` | Unlinks the audio file and the artwork file when the names are safe. Admin deletion uses a `.delete-*` staging name instead; `deletion.recover_deletions` finishes those. |
| `_purge_track` | Deletes the track row and its files when nothing references it. |
| `enforce_cap` | Raises 507 when `ready_count` plus the requested room would pass `MUIFY_MAX_TRACKS`. |
| `free_disk` | Free bytes on the music volume. |
| `resolve_video_id` | Parses the payload and rejects anything that is not a YouTube id. |
| `_fill_track_meta` | Fills empty or placeholder title, artist, album, and thumbnail without overwriting a finished song’s title with a worse one. |
| `add_to_library` | Inserts a `library_items` row, or returns the one that already exists. |
| `enqueue` | One track and at most one active job per video. Adds the song to the caller’s library. If the file is already ready, no new job is created. Otherwise it runs import admission, checks the user’s pending limit, disk space, and the library cap, then queues the job and marks the track `pending`. |
| `_is_number` | True when the value can be parsed as a float. |
| `remove_from_library` | Deletes the caller’s shelf row. Purges the shared track only when no library, playlist, favourite, or active job remains. |
| `mark_play` | Increments play count and inserts a history row. |
| `add_listen_time` | Adds seconds onto a history row the caller owns. |
| `toggle_favourite` | Adds or removes a favourite and returns the new state. Checks the favourite quota on add. |
| `follow_artist` | Stores a follow keyed by `artist_key`. |
| `unfollow_artist` | Deletes that follow. |
| `is_following` | True when the follow row exists. |
| `playlist_dict` | One playlist plus its ordered tracks. |
| `create_playlist` | Inserts a playlist after the per-user cap. |
| `add_playlist_track` | Appends a track the caller can hear, after the per-playlist cap. |
| `remove_playlist_track` | Deletes one playlist link. |
| `library_tracks` | The caller’s tracks, newest library membership first, with limit and offset. |
| `greeting` | Morning, afternoon, or evening from the local hour. |
| `stats_for` | Plays, listened seconds, library size, favourites, and playlists for one user. |
| `download_counts` | Active, queued, and failed counts for that user. |
| `storage_summary` | Byte sizes of audio, artwork, and temporary directories. |
| `_dir_size` | Walks a directory and sums file sizes, skipping names that are unsafe. |
| `check_favourite_quota` | Raises when the user is already at `max_favourites`. |

### `backend/app/routes.py`

Helpers used by every listener route:

| Function | How it works |
| --- | --- |
| `visible_tracks` | Hides tracks an administrator marked hidden, for regular users. |
| `subscription_access` | Lets account and subscription calls through, and requires Premium for the music routes. |
| `load_user` | Reads the cookie, hashes it, and loads a non-expired session. Also accepts a legacy raw token row. |
| `require_user` | `load_user` or 401. Also requires `allowed_account`. |
| `_cookie_secure` | Secure cookie when the request is HTTPS. |
| `_attach_session` | Sets `senak_session` on the response. |
| `refresh_session_cookie` | Slides the cookie expiry on authenticated responses. |
| `_user_payload` | Public user JSON, including role and membership summary. |
| `_check_id` | Rejects an id that is not 32 hex characters. |
| `_present_hits` | Marks each external hit with whether it is already stored and whether this user has it. |
| `_can_hear` | True when the track is in the user’s library, favourites, or a playlist they own. |
| `_issue` | Stores `sha256:` plus the hex digest and returns the raw token for the cookie. |
| `_settings_payload` | `{ autoDownload, volume }`. |
| `_weekly` | Groups library tracks into up to eight album or artist cards. |
| `_first_art` | First artwork URL in a group. |
| `_audio_type` | MIME from the track, otherwise from the file extension. |
| `free_or_raise` | Disk-space check shared by retry. |
| `_own_job` | The job or 404 when it is missing or belongs to someone else. |
| `_own_playlist` | The playlist or 404 when the caller does not own it. |

Route functions (`health`, `version`, `updates`, `signup`, `login`, `home`, `search`, `stream`, and the rest) are the handlers in [API.md](API.md). Each one checks the caller, calls the matching library or search function, and returns JSON or a file.

### `backend/app/search.py`

| Function | How it works |
| --- | --- |
| `_like` | Escapes a query for a SQL `LIKE` pattern. |
| `search_local` | Matches title, artist, and album on stored tracks. |
| `_seconds` | Parses a duration that may be a number or `m:ss`. |
| `_thumb` | First allowed image URL on a YouTube Music result. |
| `_names` | Artist display name and id from the result’s artist list. |
| `_norm_song` | One external song in the shape `_present_hits` expects, or nothing when the video id is missing. |
| `_norm_artist` | Same for an artist result. |
| `_norm_album` | Same for an album result. |
| `external_search` | Asks YouTube Music for songs, artists, and albums in parallel and normalizes them. |
| `_shared_external` | Single-flight cache so identical searches share one upstream call. |
| `_call_with_timeout` | Runs that search with a 12 second limit. |
| `cached_external` | Returns a `search_cache` row younger than the metadata TTL, otherwise refreshes it. A failed cache write does not fail the search. |
| `song_from_link` | A one-song result for a pasted video id, without a catalogue query. |

## Downloads

### `backend/app/youtube.py`

| Function | How it works |
| --- | --- |
| `Cancelled` | Raised when the job row is cancelled mid-download. |
| `RateLimited` | Raised when YouTube asks the worker to back off. |
| `AcquireError` | A failure the user can be shown: bad file, timeout, over the size cap. |
| `AcquireResult` | Path, MIME, title, artist, album, duration, and thumbnail of a finished acquire. |
| `_ffmpeg` | Locates the `ffmpeg` binary. |
| `_run_ffmpeg` | Runs a command and treats a missing output as failure. |
| `remux_progressive` | Copies the audio stream into a playable container without re-encoding. |
| `transcode_mp3` | Encodes MP3 at the admin bitrate. |
| `_public_message` | Short text safe to store on the job. |
| `_is_rate_limit` | True when the extractor error is a rate limit. |
| `_caused_by_cancel` | True when a cancel is the root of an exception chain. |
| `_move_into_place` | Moves the finished file onto the destination path. |
| `normalize_audio` | Public wrapper around the format setting. |
| `_normalize_audio` | Keeps the source container or transcodes to MP3, then checks the result with ffprobe. |
| `acquire` | Runs yt-dlp into the job directory, reports progress, honours cancel, and returns an `AcquireResult`. |
| `save_thumbnail` | Downloads an allowed image URL into the artwork directory and returns the file name. |

### `backend/app/conversions.py`

| Function | How it works |
| --- | --- |
| `conversion_slot` | Waits until the number of jobs in `processing` is under `conversion_concurrency` and the host is not resource-paused, then marks this job `processing`. On the way out it returns the job to `downloading` if it is still processing. |

### `backend/app/worker.py`

| Function | How it works |
| --- | --- |
| `recover_stale` | Jobs in `downloading` or `processing` with no heartbeat for 90 seconds are requeued, or failed once `download_retries` is exhausted. |
| `claim_job` | Under `BEGIN IMMEDIATE`, returns nothing when the queue is paused, maintenance is on, resources are paused, or `download_concurrency` is full. Otherwise claims the highest-priority oldest `queued` job. |
| `_touch` | Writes fields and a heartbeat. |
| `_fail` | Marks the job and the track failed, audits, and raises an alert. |
| `_rate_limit` | Requeues until retries run out, then fails. |
| `_run` | Acquires the video, enforces size and duration, moves the file into `data/audio` through a `.part` name, saves artwork, and marks the track `ready`. Cancellation, rate limits, and acquire errors take their own branches. The temp directory is always removed. |
| `process_next` | Recovers stale jobs, claims one, runs it, and returns how long to wait. |
| `worker_loop` | Heartbeats every 5 seconds, recovers every 30, and submits claimed jobs to a pool of eight. A SQLite error backs off and retries instead of killing the thread. |

### `backend/app/worker_health.py`

| Function | How it works |
| --- | --- |
| `heartbeat` | Upserts `worker_heartbeats` for this process id with state `running`, `retrying`, or `stopped`. |
| `status` | Looks at heartbeats from the last 45 seconds. Reports running, retrying, unavailable, or paused when an admin pause or maintenance is on. |

## Membership

### `backend/app/subscriptions.py`

| Function | How it works |
| --- | --- |
| `now` | `time.time()`. |
| `effective_status` | `inactive` when there is no row. `expired` when an active row’s `expires_at` has passed. Otherwise the stored status. |
| `has_access` | True for admins, or when the effective status is `active`. |
| `require_access` | 403 `Premium subscription required.` otherwise. |
| `ensure` | Creates an `inactive` membership row. |
| `record` | Inserts a `subscription_events` row and an audit row. |
| `notify` | Inserts a notice the member can mark read. |
| `migrate_existing` | Once per database. `retain` marks existing regular users active. `require-approval` leaves them inactive. |
| `request_policy` | Whether this user may submit a request, plus the reason and the next allowed time. |
| `public_payload` | Status JSON safe to show the member. |
| `request_subscription` | Creates one pending request and sets the membership to `pending`. |
| `resolve_request` | Closes the open request as approved, rejected, or fulfilled. |
| `target` | Regular user plus membership row, or 404. |
| `text_field` | Trims a string field and enforces the maximum length. |
| `expiration` | Computes `expires_at` from `duration_days` or an explicit timestamp. Zero days means lifetime (`null`). |
| `enforce_capacity` | When the subscriber cap is enabled, refuses a new active member past `subscription_max_active`. |
| `transition` | The only writer for grant, approve, reject, revoke, restore, extend, and update. Checks `expected_version`, updates the row, clears stream leases on revoke, notifies the user, and records the event. |
| `expire_due` | Flips due active rows to `expired` and notifies them. |
| `status_expression` | SQL expression that reports `expired` for lapsed active rows, used by the subscriber list. |
| `admin_payload` | Membership fields plus username, email, and activity for the admin table. |

### `backend/app/subscription_api.py`

| Function | How it works |
| --- | --- |
| `account_fields` | Validates email and avatar URL from a signup or profile payload. |
| `status` | `public_payload` for the caller. |
| `request_subscription` | Calls the service to open a request. |
| `history` | Paged events. `private=False` strips admin notes. |
| `own_history` | The member’s history. |
| `read_notice` | Sets `read_at` on the caller’s notice. |
| `account` | Current profile. |
| `edit_account` | Patches the allowed profile fields. |
| `subscribers` | Filtered, sorted, paged regular users with status counts. |
| `subscriber` | One regular user. |
| `subscriber_history` | Events including private notes. |
| `bulk_grant` / `bulk_revoke` | Delegate to `bulk`. |
| `bulk` | Requires `confirm: CONFIRM` and 1–100 distinct ids, then calls `transition` for each. |
| `action` | One of grant, approve, reject, revoke, restore, extend. |
| `update` | The `update` transition (expiry or note). |
| `requests` | Paged membership requests. |
| `settings` / `settings_update` | Read or write the subscription setting group. |
| `enrich_notification` | Adds username and whether a linked request can still be approved. |
| `summary` | Unread alert count and pending request count. |
| `read_admin_notice` | Marks an alert read unless it is already resolved. |

## Operations

### `backend/app/admin_api.py`

| Function | How it works |
| --- | --- |
| `row_dict` | Column dictionary, minus any excluded fields. |
| `page` | `{ items, total, offset, limit }` for an admin table. |
| `settings` / `update_settings` | Read or write `SPECS` through `value` and `set_values`. |
| `overview` | Counts plus `admin_ops.health`. |
| `analytics` | Daily series between the requested bounds. |
| `tracks` / `edit_track` / `delete_tracks` | Search, edit, and bulk-delete catalog rows. |
| `imports` | Enqueues each submitted video URL for the admin. |
| `jobs` / `job_action` | List jobs and cancel, retry, or reprioritize one. |
| `users` / `create_user` / `edit_user` / `delete_user` | Account administration. Delete requires confirmation and will not remove the last admin. |
| `sessions` / `revoke_sessions` | List or delete sessions and revoke outstanding audio tokens. |
| `invitations` / `invite` / `revoke_invite` | Create a code, store only its digest, or revoke it. |
| `catalog` / `rename_catalog` | Group tracks by artist or album text and rename that text. |
| `playlists` / `remove_playlist` | Platform-wide playlist list and confirmed deletion. |
| `logs` | Paged audit search. |
| `notifications` / `notification` | List alerts and change state. |
| `storage` / `storage_action` | Disk report, temporary cleanup, and integrity actions. |
| `backups` / `backup` / `download_backup` / `check_backup` | List, queue, download, and verify database backups. |
| `totp_status` / `totp_action` | Enrollment status, start, confirm, and disable for the signed-in admin. |
| `reimport` | Puts an existing video back on the queue. |
| `scans` / `start_scan` | List storage scans and insert a queued scan the scanner thread will pick up. |

### `backend/app/admin_ops.py`

| Function | How it works |
| --- | --- |
| `dir_size` | Total bytes under a directory. |
| `health` | CPU, RAM, temperature, and disk sample stored as a `metric_samples` row. |
| `alert` | Upserts an `admin_alerts` row by key so the same condition does not spam. |
| `protect` | After a sustained critical sample, sets `resource_paused` so new downloads and conversions wait. Clears it after the recovery delay. |
| `backup_dir` / `backup_path` | Directory and file path for a backup id. |
| `digest_file` | SHA-256 of a file. |
| `verify_backup` | Checks the checksum and opens the SQLite file for an integrity check. |
| `run_backup` | Copies the database with the SQLite backup API and records size, digest, and status. |
| `queue_backup` | Inserts a pending backup row and audits the actor. |
| `cleanup_temporary` | Deletes inactive temp directories older than 24 hours when cleanup is enabled. |
| `monitor_loop` | Samples the host, runs protection, expires memberships, cleans temp files, and queues the daily backup. |
| `retain_backups` | Deletes daily and weekly backups past the configured retention. |

### `backend/app/admin_migrate.py`

| Function | How it works |
| --- | --- |
| `migrate` | Adds missing columns and indexes with `ALTER TABLE` and records the migration id. Safe to run on every startup. Does not drop user data. |

### `backend/app/migrate.py`

| Function | How it works |
| --- | --- |
| `_table_exists` | True when that SQLite table is already present. |
| `import_legacy_songs` | Copies songs from the previous schema into `tracks` when they are not already imported. |

### `backend/app/storage_scan.py`

| Function | How it works |
| --- | --- |
| `run_scan` | Walks ready tracks. Records missing, empty, or ffprobe-invalid files. Waits while the host is resource-paused. Status is `partial` when `ffprobe` is not installed. |
| `scan_loop` | Requeues scans that were `running` when the process died, then runs queued scans one at a time. |

### `backend/app/deletion.py`

| Function | How it works |
| --- | --- |
| `recover_deletions` | For each `.delete-*` file: renames it back when the track still expects that name, or unlinks it when the deletion was already committed. |

### `backend/app/bandwidth.py`

| Function | How it works |
| --- | --- |
| `BandwidthMiddleware.__call__` | For `/api/stream/` only, delays each body chunk so the aggregate Mbps and the per-user kbps captured by the stream route are respected. Other responses pass through. |

### `backend/app/compression.py`

| Function | How it works |
| --- | --- |
| `MetadataGZipMiddleware.__call__` | Skips gzip for streams, artwork, backups, range requests, and `/api/updates`, because those bytes are addressed or already framed. |

### `backend/app/runtime_lock.py`

| Function | How it works |
| --- | --- |
| `runtime_lock` | Shared `flock` for the API and workers. Exclusive lock for restore. A conflict raises “Stop the API and all download workers before restoring the database.” |

### `backend/app/updates.py`

| Function | How it works |
| --- | --- |
| `frontend_revision` | Hash embedded in `frontend/dist/index.html`, or the `MUIFY_BUILD` value when the file is missing. |
| `vapid_public_key` | Uncompressed public key, base64url, for the browser push subscription. |
| `_vapid` | Loads or creates `data/vapid_private.pem`. |
| `send_update_pushes` | Sends `{ app: "muify", title, body, revision }` to every push subscription. Deletes subscriptions that return 404 or 410. |
| `_drop` | Deletes one subscription by endpoint. |
| `watch_updates` | Compares the revision with `data/revision` every two seconds and pushes when it changes. |

## Website

### `frontend/src/main.tsx`

The module registers touch listeners that cancel a downward pull at the top of the page, so the browser does not rubber-band the whole app. It then mounts `App` inside `BrowserRouter`. In production it registers `/sw.js` after load.

### `frontend/src/App.tsx`

| Function | How it works |
| --- | --- |
| `App` | Calls `boot` once. Shows the opening mark until the session request settles, then renders routes. |
| `Routed` | Declares welcome, login, signup, admin, subscription, account, and the music shell. Now Playing can render on top of the previous route. |
| `RequireAuth` | Redirects to `/welcome` when there is no user. |
| `RequirePremium` | Redirects to `/subscription` when `musicAccess` is false. |
| `persistentAudio` | Creates or reuses `<audio id="muify-audio">` on `document.body`. |
| `AudioEngine` | Binds that element to the player store for the life of the page. |

### `frontend/src/api.ts`

| Function | How it works |
| --- | --- |
| `ApiError` | Error with the HTTP status. Status `0` means the network failed. |
| `api` | `fetch` with credentials. Sends JSON content type when there is a body. On the Premium 403, fires `muify-subscription-required`. Throws `ApiError` with the server’s `error` string. |

### `frontend/src/session.ts`

| Function | How it works |
| --- | --- |
| `storedSession` | Reads `muify-session-v1` from `localStorage`. |
| `writeSession` / `clearSession` | Persist or remove that snapshot. |
| `useSession.boot` | `GET /api/me`. A 401 drops the account cache. Other failures still mark the app booted so a blip does not trap the user on the splash screen. |
| `useSession.setUser` | Saves a user just returned by login or signup. |
| `useSession.logout` | `POST /api/logout`, drops the query cache, clears storage. |

`bindUser` at the bottom of the file tells the query cache which account the cached rows belong to.

### `frontend/src/cache.ts`

| Function | How it works |
| --- | --- |
| `cacheKey` | `userId + path`, so two accounts never share rows. |
| `alive` / `isFresh` | A row is usable, and a row is still inside the stale window. |
| `hydrateLocal` / `persistSoon` | Load and debounce-save the memory cache to `localStorage`. |
| `openDb` / `persistIdb` / `hydrateIdb` | The same rows in IndexedDB, which holds more than `localStorage`. |
| `bindUser` | Supplies the current user id to later calls. |
| `peek` | Synchronous cached value, if any. |
| `remember` | Writes a value the next reader can show immediately. |
| `fetchQuery` | Network read that updates the cache. |
| `query` | Returns the cached value and a promise for the fresh one. In-flight calls for the same key share one request. |
| `prefetch` | Warms a list of paths. |
| `subscribe` | Notifies a listener when that path changes. |
| `invalidate` | Drops paths so the next read refetches. Used after a playlist or library edit. |
| `dropAccount` | Removes every row for a user on logout. |

### `frontend/src/useCachedQuery.ts`

| Function | How it works |
| --- | --- |
| `useCachedQuery` | Subscribes to one path and re-renders when the cache updates. A null path means “not signed in” and skips the request. |

### `frontend/src/player.ts`

Internal helpers:

| Function | How it works |
| --- | --- |
| `errorName` / `interrupted` | Classifies a play() rejection, including the browser’s interruption errors. |
| `armEndedSoon` | Ignores a spurious `ended` event that fires immediately after a new source starts. |
| `sequenceOf` | Playback order: the shuffle order, or 0..n-1. |
| `shuffled` | A permutation that keeps the current index first. |
| `resolveTrack` | If the song is not ready, enqueues it and polls `/api/tracks/{id}` until it has a stream URL or the job fails. |
| `rememberPlay` | `POST /api/tracks/{id}/play` and keeps the history id. |
| `sendProgress` | Throttled `POST /api/history/{id}` with listened seconds. |
| `upcomingIndex` | Next index, or the start when repeat is `all`, or null when playback should stop. |
| `absoluteUrl` | Makes a stream URL absolute for Media Session. |
| `readRanges` | Buffered ranges from the audio element as pairs of seconds. |
| `clearSeek` / `clampSeek` | Drop a pending seek, and keep a seek inside the duration. |
| `releaseSource` / `commitSource` | Detach the old media URL without a layout glitch, then set the new one. |
| `elementMatchesSelection` | Ignores events from an element that is no longer playing the selected queue index. |
| `artworkType` | MIME guess for Media Session artwork. |
| `publishSession` | Sets Media Session metadata and playback state. |
| `bindMediaActions` | Play, pause, next, and previous from the lock screen. |
| `retryPlayback` | Reloads the current index after a failure. |
| `armResume` / `noteInterruption` | Remember that playback should continue after the OS pauses the element. |
| `prime` | Starts a short fetch of the next file when prefetch is enabled. |
| `prepareAhead` | Decides whether `prime` should run. |
| `playNow` | If the element already has this source, just plays it. |
| `skipFailed` | Advances past a track that cannot load, with a small skip budget so a bad queue cannot loop forever. |
| `onEnded` | Repeat-one replays. Otherwise advances or stops. |
| `load` | Resolves the track, commits the source, seeks to the recovery position, and plays when asked. |
| `playSong` | Replaces the queue when given a list, or inserts a single track, then loads it. |

Store methods on `usePlayer`:

| Method | How it works |
| --- | --- |
| `bind` | Attaches the listeners described above to the page’s audio element, once. |
| `playSong` / `playTracks` | Public entry from track rows. |
| `toggle` | Plays, pauses, or recovers by refetching the track when the element has an error. |
| `next` / `previous` | Step using the shuffle order. Previous restarts the song after three seconds. |
| `seek` | Coalesces slider movement for 100 ms, and remembers a seek that arrives before metadata. |
| `setVolume` | Clamps 0–1 and applies it to the element. |
| `toggleShuffle` / `cycleRepeat` | Flip shuffle, or cycle off → all → one. |
| `removeAt` | Drops a queue item and reloads if it was the current one. |
| `stopForAccess` | Stops and clears the element when Premium access is lost. |
| `clearError` | Clears the error string. |
| `currentTrack` | The queue item at `index`, or null. |

Queue, index, shuffle, repeat, and volume are persisted under `muify-player`.

### `frontend/src/offline.ts`

| Function | How it works |
| --- | --- |
| `savedTracks` | Metadata list from `localStorage`. |
| `write` | Persists that list. |
| `isSavedOnDevice` | True when the id is in the list. |
| `saveOnDevice` | Fetches the stream with `X-Muify-Offline: 1` and stores the blob in the device cache. |
| `removeFromDevice` | Drops the cache entry and the metadata. |
| `deviceAudioUrl` | A blob URL for a saved song, or null. |

### `frontend/src/premium.ts`

| Function | How it works |
| --- | --- |
| `musicAccess` | True for admins and for a subscription that is active and not past `expires_at`. |
| `premiumMember` | True when the status is active, used for the badge. |
| `placeProfileMenu` | Computes top, left, width, and max height so the menu stays inside the viewport. |
| `membershipDate` | Formats an expiry timestamp. |
| `membershipLabel` | Human label for inactive, pending, active, rejected, revoked, and expired. |

### `frontend/src/nav.ts`

| Function | How it works |
| --- | --- |
| `isKeptPath` | True for `/`, `/explore`, `/search`, `/library`, and `/downloads`, the routes the shell keeps mounted. |
| `searchHref` | `/search` plus an optional query string. |
| `pageQueries` | The API paths that should be prefetched for a route. |
| `keyboardOpen` | True when the visible height has shrunk by at least 120 px while a field is focused. The shell hides the bottom bar in that case. |

### `frontend/src/format.ts`

| Function | How it works |
| --- | --- |
| `formatTime` | `m:ss` or `h:mm:ss`. |
| `formatBytes` | B, KB, MB, GB. |
| `formatHours` | Listened time as hours and minutes. |
| `swatch` | A stable accent color from a string, used when a song has no artwork. |

### `frontend/src/version.ts` and `notifyChoice.ts`

| Function | How it works |
| --- | --- |
| `pageRevision` | Revision baked into the loaded page. |
| `reloadApp` | Reloads the document so the new build replaces the shell. |
| `shouldAskForUpdateNotices` | True when notification permission is `default` and the user has not already chosen. |

### `frontend/src/components/Shell.tsx`

| Function | How it works |
| --- | --- |
| `Shell` | Frame: sidebar or bottom nav, playlist list, search overlay, announcement, offline banner, download badge, scroll restoration, and the outlet. Space toggles playback. |
| `BottomNav` | The four phone tabs and the download count. |

### `frontend/src/components/PlayerBar.tsx`

| Function | How it works |
| --- | --- |
| `SeekBar` | Range input plus a buffered-range track. Calls `seek` on the store. |
| `PlayerBar` | Desktop bar: artwork, title, transport, volume. |
| `MiniPlayer` | Phone bar above the tab bar. |
| `IconButton` | Accessible icon button used by both bars. |

### `frontend/src/components/music.tsx`

| Function | How it works |
| --- | --- |
| `Mark` | The Muify logo. |
| `Artwork` | Cover image, or the generated swatch when there is no image. |
| `hitToTrack` | Turns a search hit into the `Track` shape the player accepts. |
| `TrackRow` | One song: play, favourite, artist link, duration, status. |
| `Empty` | Empty-state title, body, and optional action. |
| `Pill` | Filter chip. |

### `frontend/src/components/Premium.tsx`

| Function | How it works |
| --- | --- |
| `PremiumBadge` | Small membership label. |
| `MembershipInfo` | Explains the current status. |
| `SubscriptionMonitor` | On the Premium-required event, refreshes `/api/me` and calls `stopForAccess` when music access is gone. |
| `SubscriptionPage` | Status, request button, history. |
| `AccountPage` | Profile form. |
| `readSafeInsets` | Reads safe-area insets for the profile menu on a phone. |
| `ProfileMenu` | Header menu with account, subscription, and log out. |

### `frontend/src/components/UpdateBar.tsx`

| Function | How it works |
| --- | --- |
| `launchUrl` | `/?app=muify`, the URL the service worker opens from a notification. |
| `showNotice` | Asks to reload when the server revision differs. |
| `keyBytes` | Decodes the VAPID public key for `pushManager.subscribe`. |
| `subscribe` | `GET /api/push/key`, then `POST /api/push/subscribe`. |
| `UpdateBar` | Listens to `/api/updates` and renders the banner. |

### Pages

| Function | File | How it works |
| --- | --- | --- |
| `Welcome`, `Auth`, `Field` | `pages/Auth.tsx` | Landing, login, and signup forms. `Auth` posts to `/api/login` or `/api/signup` and stores the user. |
| `Home`, `Stat` | `pages/Home.tsx` | Renders `/api/home`. |
| `LibraryPage`, `group`, `FavouritesPage` | `pages/Library.tsx` | Shelf and favourites. `group` buckets tracks by artist or album. |
| `looksLikeVideoLink`, `SearchPage`, `Explore` | `pages/Search.tsx` | Explore catalog and live search. A YouTube-looking string is sent as the query. |
| `DownloadsPage`, `label` | `pages/Downloads.tsx` | Polls the queue and maps status codes to words. |
| `AlbumPage`, `ArtistPage`, `PlaylistPage`, `Collection` | `pages/More.tsx` | Collection screens that share one list layout. |
| `PlayerSheet`, `SheetHandle`, `NowPlaying`, `Round` | `pages/More.tsx` | The full-screen player and its drag handle. |
| `QueuePage` | `pages/More.tsx` | Editable queue. |
| `StatsPage`, `Tile` | `pages/More.tsx` | Listening numbers. |
| `SettingsPage` | `pages/More.tsx` | Volume and auto-download. |
| `ProfilePage` | `pages/More.tsx` | Account summary inside the shell. |
| `useLive`, `AdminPage`, and the panel functions (`Overview`, `Analytics`, `Settings`, `Imports`, `Library`, `Records`, `Invitations`, `Catalog`, `Storage`, `TwoFactor`, `AudioScan`, `Chart`, `Pager`, `Panel`) | `pages/Admin.tsx` | One admin shell. `useLive` polls a path. Each panel renders one section and calls the admin API through `run`. |
| `title`, `useRemote`, `Avatar`, `Subscribers`, `MembershipHistory`, `SubscriptionSettings`, `SubscriptionNotifications`, `useAdminNotificationCounts` | `pages/Subscribers.tsx` | Subscriber table, bulk actions, per-user history, and the notification badges in the admin sidebar. |

## Tests

Backend tests live in `tests/` and call the real FastAPI app against a temporary database. They do not call YouTube.

| File | What it locks in |
| --- | --- |
| `tests/conftest.py` | Temporary directories, schema, and a downloader that pretends to finish. |
| `tests/test_muify.py` | Signup, login, library, playlists, favourites, history, range streaming. |
| `tests/test_admin.py` | Admin-only routes, settings validation, last-admin protection, cross-site rejection. |
| `tests/test_subscriptions.py` | Request, approve, grant, revoke, expiry, capacity, history privacy. |
| `tests/test_activation.py` | The activation script’s expectations. |
| `tests/test_download_recovery.py` | Stale jobs return to the queue and a claim failure does not kill the worker. |
| `tests/test_legacy.py` | The legacy import module still imports. |

Frontend tests in `frontend/tests/` exercise pure helpers: `format`, `nav`, player ordering, premium menu placement, shell path keeping, and service-worker cache names. They run with `node --test` and do not need a browser.

## Previous client (`app.js`)

`app.js` at the repository root is the client that shipped before the React app. `index.html` loads it directly. The API serves `frontend/dist` instead, so these functions do not run on the current website. They are listed so the file is not a mystery.

**Status, theme, menu:** `setStatus`, `setIdleStatus`, `isDark`, `applyTheme`, `menuIsOpen`, `setMenuOpen`.

**Device copies:** `readOfflineMeta`, `writeOfflineMeta`, `rememberOfflineMeta`, `forgetOfflineMeta`, `listOfflineSongIds`, `renderOfflineList`, `removeOfflineSong`, `putInNamedCache`, `readNamedCache`, `hasNamedCache`, `dropNamedCache`, `readBestLocalCopy`, `setDownloadUi`, `refreshDownloadState`, `downloadForOffline`, `revokeObjectUrl`, `warmCache`.

**Navigation:** `navView`, `pushNav`, `replaceNav`, `showHomeView`, `showDownloadsView`, `applyNavFromHistory`.

**Updates:** `showUpdateBanner`, `hideUpdateBanner`, `paintVersionMenu`, `fetchBuildId`, `checkForAppUpdate`, `clearAppShellCaches`, `applyWaitingUpdate`.

**Formatting and HTTP:** `formatBytes`, `formatDuration`, `renewApiController`, `isAbortError`, `api`.

**Local storage:** `libraryStorageKey`, `playbackStorageKey`, `readLastUser`, `writeLastUser`, `storageRead`, `storageWrite`, `storageClear`, `cacheLibrary`, `catalogStorageKey`, `cacheCatalog`, `readCachedCatalog`, `readCachedLibrary`, `savePlaybackState`, `readPlaybackState`.

**Auth screens:** `setAuthStatus`, `setAuthMode`, `showAuth`, `showSignedIn`, `enterApp`, `logout`, `openLogoutDialog`, `closeLogoutDialog`, `boot`.

**Player UI:** `syncTransportIcons`, `setPlayingUi`, `bindMediaSession`, `prefersReducedMotion`, `isActivelyPlaying`, `clearKeepAlive`, `keepPlayingInBackground`, `updateMediaPosition`, `playbackUrl`, `unlockAudioElement`, `beginSong`, `refreshSongForPlay`, `recoverAudio`, `paintSongDetail`, `primeSong`, `openSongDetail`, `dismissSongDetailInstant`, `closeSongDetail`, `playFromDetail`, `updateProgress`, `queueProgress`, `tickProgress`, `paintSongUi`, `attachSongSource`, `restorePlayback`, `loadAndPlay`, `togglePlayback`, `resetPlayerLocal`.

**Player sheet gestures:** `ensureStayDepth`, `releaseStayDepth`, `afterPaint`, `clearSheetInline`, `setSheetDragOffset`, `showExpandedPlayer`, `showShelfWithMini`, `snapSheetOpen`, `sheetDragIgnoreTarget`, `onSheetPointerDown`, `onSheetPointerMove`, `onSheetPointerUp`, `onSheetPointerCancel`.

**Library and search:** `refreshLibrary`, `byMostPlayed`, `setSearchHint`, `visibleSongs`, `renderLibrary`, `syncSearchClear`, `isTouchUi`, `loadSongInner`, `setLoadSongHeight`, `setLoadSongOpen`, `setSearchingMode`, `clearSongSearch`, `extractYoutubeId`, `loadCachedCatalog`, `ensureCatalog`, `refreshCatalog`, `filterCatalogLocal`, `applySearchResults`, `runSongSearch`, `scheduleSongSearch`, `claimAndPlay`, `markActiveRow`.

**Shelf playback:** `clearIdleTimer`, `scheduleUnload`, `unloadFromPhone`, `deleteSong`, `recommendedSongs`, `pickNextRecommended`, `pickPreviousRecommended`, `playNextFromShelf`, `playPreviousFromShelf`.

**Interruptions and audio route:** `notePlayIntent`, `clearHeardTimer`, `resetHeardAudio`, `armHeardAudio`, `playbackJustStarted`, `resumeIfStartupPause`, `pauseForDisconnectedAudio`, `isBluetoothishLabel`, `isPhantomPhoneInput`, `snapshotAudioOutputs`, `refreshAudioRouteSnapshot`, `outputsLookDisconnected`, `onAudioDevicesChanged`, `stopRoutePoll`, `startRoutePoll`, `watchAudioRoute`, `pauseForAudioInterruption`, `mediaNeedsReload`, `resumeInterruptedPlayback`, `onAppForeground`, `markPlaybackPausedForReload`, `consumeForcePausedResume`, `audioResponse`.

The React player in `frontend/src/player.ts` is the implementation those behaviors moved into.
