# Muify administration and operations

## Delivery and verification

The implementation adds a responsive control centre at `/admin` using the existing
Outfit font, amber accent, plum surfaces, Lucide icons, and persistent audio engine.
The sidebar includes all 18 requested destinations. Pages connect to protected APIs;
General Settings exposes architecture diagnostics instead of unsupported switches.

The project directory is `/home/naif_siam/Muify`. The original `Senak` path is a
compatibility symlink until `scripts/activate-muify.sh` successfully switches services.
Both the old installed unit and new unit point to Muify during that transition.
No accounts were automatically granted administrative privileges.

The original service could not be restarted from this environment: access to the
systemd user bus is denied. The built frontend is ready on disk; server changes
become active after host activation/restart. Live playback was not tested here.

## Migration

Startup automatically performs idempotent additive migrations before ORM queries.
On existing databases, before adding columns, it creates a consistent SQLite backup
using `sqlite3.Connection.backup`, under `data/backups/pre-admin-*.sqlite3` with mode
0600. It does not copy a live WAL database using ordinary file copying.

Added user columns: role, account_status, suspended_until, last_activity, quotas,
audio_revoked_at, totp_secret, totp_pending, totp_pending_at, totp_last_step.
Added track columns: genre, hidden, featured.
Added job columns: priority, download_speed, eta_seconds.
New tables: admin_settings, audit_events, admin_alerts, stream_leases, usage_days,
admin_backups, admin_invitations, metric_samples, rate_buckets, admin_storage_scans.
New indexes cover history timestamps and job creation dates, in addition to ORM
indexes on operational tables. Existing users begin as regular users.

Before rollout, stop the old service, keep the pre-migration snapshot, and run:

```sh
cd ~/Muify
.venv/bin/python -m backend.admin YOUR_USERNAME
npm run build --prefix frontend
./scripts/activate-muify.sh
```

Only choose a trusted existing account. The command promotes that named account
and records a local-console audit event. No database replacement or audio migration
is needed. For a new installation, register the intended account first.

## Roles and sessions

Regular users cannot access `/api/admin/*`, including direct API calls.
Administrators can operate music, downloads, playlists, diagnostics, and alerts.
Super administrators additionally manage settings, accounts, invitations, sessions,
and database backup downloads. Last-active-super-administrator protection is
transactional and applies to deletion, suspension, disabling, banning, and demotion.

New session tokens are hashed before storage; existing sessions remain compatible.
Cookies are HttpOnly, SameSite=Lax, and Secure for HTTPS/nonlocal hostnames.
Admin endpoints additionally enforce maximum session age (default eight hours).
Role/account changes revoke sessions. Session revocation invalidates previously
issued signed audio URLs for the account; already transmitted data cannot be recalled.

Security offers optional TOTP two-factor enrollment. Enter the current password,
copy the setup key into an authenticator, and verify a code. Enrollment expires in
10 minutes. Login then requires the code; replayed time steps are rejected.
Losing the authenticator requires local recovery:

```sh
cd ~/Muify
.venv/bin/python -m backend.admin YOUR_USERNAME --reset-mfa
```

TOTP seeds live in the protected database and its backups. Protect those backups
as credentials. Do not expose `data/` through a web server. Use HTTPS/Tailscale.
CSRF origin checks, cross-site Fetch Metadata checks, request budgets, login
budgets, parameterized SQL, filename validation, and source host allowlists are
applied on the backend. Forwarded client headers are not directly trusted by
application rate limiting; configure Uvicorn/reverse-proxy trust deliberately.

## Settings semantics

`GET /api/admin/settings` returns every setting's key, type, default, valid range,
choices, explanation, group, and current value. PATCH accepts a JSON map. Unknown
keys, invalid types, invalid ranges, and inconsistent warning/critical pairs fail
without partially saving changes. Set a value to null to restore its default.
Transaction-local caching avoids repeated settings queries and workers read new
committed settings on subsequent operations. Every edit creates an audit record.

Zero means unlimited only where the setting's help says so. Per-account quota
JSON supports daily_imports, daily_stream_bytes, monthly_stream_bytes,
streams_per_user, max_playlists, max_playlist_songs, and max_favourites. Omitted
keys inherit the platform value. Trusted accounts can receive explicit exemptions
by setting supported quotas to zero. streams_per_user requires at least one.
Reducing limits leaves existing data and playback leases intact.

Initial quotas are admission limits, not a reason to remove existing media. Import
admission reserves a maximum-song-size allowance per outstanding job under a SQLite
writer lock. Existing-ready duplicates do not download again. A legacy deployment
with `MUIFY_MIN_FREE_BYTES` set retains that explicit environment override; remove
it to let the database reserve govern imports fully.

## Download and storage behavior

Only validated YouTube video IDs reach yt-dlp; raw user URLs never reach a shell.
Bulk admin imports accept up to 50 individual URLs. Permission checkboxes and
confirmation prompts are not required for imports. Imports must be authorized by the source owner and applicable terms.
The implementation does not bypass DRM, private videos, or access restrictions.

Downloads and conversions run outside API requests. Jobs persist across restarts.
Atomic claims enforce global concurrency. Separate conversion admission enforces
its own concurrency. Pause prevents new claims; active jobs may finish. Cancellation
is cooperative, and temporary job directories are cleaned in finally blocks.
Interrupted jobs recover through heartbeat/attempt tracking. Rate-limited jobs
back off. Final files are checked against configured size/duration limits.
MP3 conversion uses the selected target bitrate and one encoder thread; preserving
playable source audio remains the default format policy. Higher target bitrates do
not restore quality absent from the source.

Deleting songs requires explicit confirmation, stages files on their own filesystem,
removes related records transactionally, and retains shared files referenced by
other tracks. Startup recovers staged files when a database deletion did not commit,
or finishes deletion when a corresponding committed audit record exists. No
unrelated permanent audio file is cleaned automatically. Active jobs must stop first.

Storage tools find missing files, orphan candidates, and duplicate title/artist
candidates. Audio scans run serially in a separate background thread, use ffprobe
with bounded timeouts, and pause between files during sustained resource pressure.
They validate containers, not every audio frame. Temporary cleanup affects inactive
files older than 24 hours, never permanent music. Cache cleanup removes expired
external search entries.

## Playback, analytics, and monitoring

Persistent audio and client-side navigation are retained. Streaming uses file
responses with HTTP Range support; gzip and server path-send shortcuts are bypassed
for audio so seeking and chunk pacing operate on original bytes. Slider updates are
coalesced, seek positions are clamped, and Play can refresh/reload a failed source
at the previous position. The service worker never caches admin APIs or audio streams.

Aggregate and per-account pacing operates on outgoing chunks in one API process.
Daily/monthly quotas reserve the requested response bytes once, not per audio chunk;
disconnections and failed/conditional responses can conservatively overcount.
Playback leases represent distinct songs per account, not physical browser devices.
Listening progress renews leases. Inactive leases expire without killing audio.
Prefetch is off initially; enabling it consumes quotas and a lease for the next song.
Offline policy governs new application saves; already saved device files remain.
Audio already sent to an authorized browser can always be recorded by that browser.

Analytics use stored play events, listening duration, response-byte reservations,
job outcomes, and minute resource/storage samples. UTC periods and custom ranges
up to 366 days are supported. Data before telemetry was installed is unavailable;
charts show empty states. Network measurements are system-wide, including other
services on the laptop. CPU and network require successive samples. Unsupported
hardware temperature sensors return unavailable.

Resource protection uses sustained critical thresholds and a recovery delay.
Downloads and conversions wait when protection is active; existing playback remains
available. Standalone workers see the last persisted resource sample, so reaction
may lag by one sampling interval. Keep one API/sampler process.

## Backups and restore

Default scheduling is daily. Daily backups are retained seven days; one sample per
calendar week is retained for four weeks. The first sampler run also schedules a
backup if no history exists. Backups use SQLite's backup API, private staging files,
SHA-256 checksums, integrity checks, and atomic rename. Downloads and verification
require a super administrator. Migration and recovery snapshots are retained until
an administrator removes them manually. Keep a second copy on another disk.

Database backups do not include audio or artwork. Optional media backup is separate:

```sh
# Select a private mounted backup destination with enough space.
rsync -a --protect-args ~/Muify/data/audio/ /YOUR_BACKUP_DISK/muify/audio/
rsync -a --protect-args ~/Muify/data/artwork/ /YOUR_BACKUP_DISK/muify/artwork/
```

Stop imports/deletions while coordinating a database/media snapshot. No media backup
switch is shown in the UI because automatic media backup is not implemented.

Restoration intentionally requires an offline, confirmed procedure:

```sh
systemctl --user stop muify
# Stop any separately configured download worker too.
cd ~/Muify
.venv/bin/python -m backend.restore BACKUP_ID --confirm-restore senak.sqlite3
systemctl --user start muify
journalctl --user -u muify -n 100 --no-pager
```

The ID is the 32-character backup ID in history, not an arbitrary filesystem path.
The command checks integrity, requires the exact destination filename, takes an
exclusive runtime lock, creates/verifies a pre-restore snapshot, then uses SQLite's
transactional backup API to restore. Upgraded API/worker processes hold shared locks
and block restoration. Stop legacy services manually too; they predate this lock.
Keep the printed recovery snapshot and verify library references after restoration.
Restore matching audio/artwork separately if needed. To recover from a bad restore,
stop services and use SQLite's backup API on the printed pre-restore snapshot.

## API reference

All endpoints below are prefixed `/api/admin` and require an unexpired admin session.
Super administrator restrictions are described above. JSON failures use `{ "error": "…" }`.
The full typed route schema is available in the application's OpenAPI document.

| Method | Path | Behavior |
|---|---|---|
| GET | /overview | Live platform counters and host measurements |
| GET | /analytics?days=30&start=EPOCH&end=EPOCH | Period aggregates and sampled charts |
| GET, PATCH | /settings | Typed settings, runtime values, diagnostics; persist validated changes |
| GET | /tracks?q=&status=&offset=0&limit=50 | Paginated metadata, source, size, estimated bitrate, play counts |
| PATCH | /tracks/{id} | title, artist, album, genre, thumbnail_url, hidden, featured |
| POST | /tracks/delete | `{ids:[…],confirm:"DELETE"}`; up to 100 IDs |
| POST | /tracks/{id}/reimport | `{}` |
| POST | /imports | `{urls:[…]}` |
| GET | /jobs?status=&offset=0&limit=50 | Queue and download history |
| POST | /jobs/{id}/cancel, /retry, /prioritize | Validated job transitions |
| GET, POST | /users | Search/paginate; create regular account with 12+ character password |
| PATCH | /users/{id} | role, account_status, suspended_until (UTC epoch), quotas |
| DELETE | /users/{id}?confirm=USERNAME | Delete account and its related private records; retain music |
| GET, DELETE | /users/{id}/sessions?session_id=FINGERPRINT | Usage/session summaries; revoke one or all sessions |
| GET, POST | /invitations | History; generate single-use seven-day invitation, code returned once |
| DELETE | /invitations/{digest} | Revoke invitation |
| GET | /catalog | Artist/album groups derived from track metadata |
| POST | /catalog/rename | `{kind:"artist"\|"album",old:"…",name:"…"}` |
| GET | /playlists?offset=0 | Platform playlists |
| DELETE | /playlists/{id}?confirm=DELETE | Confirmed removal |
| GET | /logs?q=&result=&offset=0 | Search/filter/page audit events |
| GET | /notifications?offset=0 | Deduplicated operational alerts |
| PATCH | /notifications/{id} | `{state:"read"\|"resolved"}` |
| GET | /storage | Storage totals, missing/orphan/duplicate candidates |
| POST | /storage/{action} | `{confirm:"CONFIRM"}`; integrity, optimize, cleanup-temporary, cleanup-cache |
| GET, POST | /storage-scans | Audio scan history; request background scan |
| GET, POST | /backups | Backup history; enqueue safe database backup |
| GET | /backups/{id}/download | Private database export |
| POST | /backups/{id}/verify | SHA-256 and SQLite integrity verification |
| GET | /security/totp | Current administrator's enrollment status |
| POST | /security/totp/setup | Current password; returns enrollment secret once |
| POST | /security/totp/enable, /disable | Current password and current code |

Existing auth APIs retain their contracts. Login additionally accepts `otp` and
signup accepts `invitation`. `/api/playback-settings` returns authenticated playback
policy. `/api/stream/{id}` enforces account status, visibility, leases, quotas, and
pacing. `/api/docs` is not the documentation route; FastAPI defaults are `/docs` and
`/openapi.json`. Do not expose the source/data directory via your reverse proxy.

## Dependency and file inventory

No dependencies were added. The frontend gains an npm test script using its existing
Rolldown dependency and Node's test runner.

Created: backend/admin.py, backend/restore.py; backend/app/admin_models.py,
admin_migrate.py, admin_settings.py, admin_auth.py, admin_api.py, admin_limits.py,
admin_ops.py, bandwidth.py, compression.py, conversions.py, deletion.py,
runtime_lock.py, storage_scan.py, totp.py; frontend/src/pages/Admin.tsx,
frontend/src/admin.css; frontend/tests/player.test.mjs; tests/test_admin.py;
scripts/activate-muify.sh; muify.service; docs/ADMIN.md; docs/IMPLEMENTATION.md.

Modified: backend/app/models.py, main.py, routes.py, library.py, worker.py,
youtube.py, search.py; backend/worker.py; frontend/src/App.tsx, types.ts, player.ts,
offline.ts, pages/Auth.tsx, components/Shell.tsx; frontend/package.json; README.md;
start.py, setup-tailscale.sh, backend/app/__init__.py, legacy index.html,
manifest.webmanifest and app.js branding. tests/test_muify.py now verifies rejection
rather than automatic eviction at library capacity. The obsolete test_senak.py
marker was renamed test_legacy.py. Virtual-environment launcher paths were repaired
from both earlier Senak and Songkeep paths. Installed user-service definitions now
point at Muify; activating them remains a host operation.

Final automated checks: 27 backend tests passed, the Node player regression test
passed, and TypeScript/Vite production compilation passed. Browser and live-server
verification remain unavailable here.
