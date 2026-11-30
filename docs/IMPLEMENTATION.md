# Implementation status

This is a substantial working admin implementation, not a claim that every item in
the original specification is complete. Unimplemented capabilities are not presented
as working switches or fabricated telemetry.

## Implemented

- Additive migrations with pre-migration SQLite snapshots; preserve accounts/media.
- Explicit local super-administrator setup; three server-enforced roles; last-admin protection.
- Typed database settings, validation, resets, audit records, and transaction-local caching.
- Responsive admin shell, drawer, all 18 sidebar destinations, lazy-loaded admin bundle.
- Live counters, Ubuntu metrics, service diagnostics, empty/error/loading states.
- Library search, metadata/artwork URL edits, hide/feature flags, preview, bulk deletion, reimport.
- Artist/album metadata groups and renaming; platform playlist listing/deletion.
- Authorized video URL imports, bulk individual URLs, deduplication, persistent workers.
- Download progress/speed/ETA, history, priority, cancellation, retry, stale-job recovery.
- Download and conversion concurrency; storage, queue, file-size, duration, temp-space limits.
- Public/invitation registration policies; account caps; per-user import/playlists/favourites quotas.
- User creation, role/status/suspension/ban/restoration, deletion, quotas, session revocation.
- Daily/monthly streaming byte reservations; concurrent distinct-song/account/listener limits.
- Aggregate/per-account chunk pacing in one API process; offline-save and prefetch policy.
- Preserve global playback, routing, caching, file Range responses; recover broken seeking.
- Host sampling, sustained resource protection and recovery delay, deduplicated alerts.
- Storage inventory, duplicate candidates, missing/orphan reports, background container checks.
- Temporary/cache cleanup, database integrity checks and query-planner optimization.
- Private database backups, daily scheduling, daily/weekly retention, integrity verification.
- Offline confirmed restoration with recovery snapshots and running-process guards.
- Period charts for streams, users, storage, bandwidth, download outcomes, artists/albums, hours.
- Maintenance mode, registration/import/stream policy, queue pause, announcement.
- Searchable paginated audit events and configurable analytics/log retention.
- Login/API budgets, origin checks, secure cookie behavior, hashed new session tokens.
- Optional TOTP enrollment/login/replay prevention and local recovery.
- Renamed project/service/launch paths, preserving compatibility identifiers for existing data.

## Remaining work / limits

- Playlist URL expansion is not implemented. Bulk import accepts up to 50 individual video URLs.
- Pause applies between jobs; resumable partial downloads are not exposed as a per-job switch.
- MP3/source import format and MP3 target bitrate are configurable. There are no stored multi-quality
  renditions or on-demand quality negotiation. Existing source files retain their original quality.
- Prefetch is a bounded byte range, not a time-duration buffer. It counts against streaming leases.
- Streaming leases count distinct songs per account, not browser tabs/physical devices. Physical
  device categories, exact live connections, and per-device play accounting are not implemented.
- Bandwidth analytics measure reserved response bytes; early disconnects can overcount. Host
  network telemetry covers all services. Monthly quotas use UTC calendar days.
- Per-user storage quotas and normalized artist/album entities are not implemented. The shared
  library has a platform storage quota; artist/album management edits track metadata.
- Analytics do not reconstruct activity predating telemetry. DAU is derived from plays, not all
  authenticated page views. Listening duration uses client playback progress, not proof of listening.
- Container checks are not full-file decode verification. The ffmpeg subprocess timeout is bounded;
  cancellation during a running conversion can take until that subprocess returns.
- Resource protection primarily defers new work. Critical changes during an active download or
  conversion do not preempt that process. Standalone-worker protection can lag the sampler.
- The server cannot independently determine copyright ownership. Import checkboxes and
  permission-attestation API requirements have been removed at the owner’s request. Only approved YouTube IDs are accepted; no bypass mechanisms.
- The application validates source hosts and refuses artwork redirects. DNS/third-party extractor
  behavior is not a network sandbox. Strict SSRF isolation needs host-level egress rules or an
  isolated download service; the admin panel does not configure that firewall.
- Media backups remain a separate documented filesystem operation. UI backups contain the database.
- Restoration requires the offline command, not an in-browser operating-system service controller.
- Alerts cover sampled resource/storage conditions and observed download/backup failures. Dedicated
  anomaly detection, outbound alert delivery, and complete OS service supervision are not implemented.
- General Settings reports architecture capabilities. It does not offer unimplemented global branding
  controls. Featured flags are persisted; the existing public home ranking is preserved.
- Artwork changes accept approved HTTPS image URLs; arbitrary artwork upload/crop is not implemented.
- Rate budgets use the client identity presented by Uvicorn. Configure trusted reverse proxies
  correctly; several clients behind an unconfigured proxy may share a budget.
- Run a single API process. Horizontal scaling, distributed pacing, and shared storage are out of scope.
- Responsive CSS and TypeScript builds passed static checks. Real desktop/Android/iOS/PWA workflows,
  browser responsiveness, and live yt-dlp downloads could not be verified in this sandbox.
- The host service still requires activation. The existing service was not restarted here because the
  execution sandbox denies the systemd user bus. Use `scripts/activate-muify.sh` on Ubuntu.

## Verification

The backend tests use temporary directories/databases and fake acquisition, never the
real music library. Coverage includes existing auth/library/playlists/favourites/history,
legacy migration, range streaming, unsafe URLs, queue recovery, admin authorization,
last-admin protection, settings validation/persistence/reset/audit, cross-site requests,
login rate limiting, invitations, deduplication, metadata/deletion, quota enforcement,
queue concurrency/pause/retry/cancel, maintenance, byte quotas, backup integrity,
resource hysteresis, TOTP/replay/secret redaction, session/audio-token revocation,
individual playlist/favourite limits, offline restoration, staged-file recovery, and chunk pacing.

The Node player test bundles the actual player module with controlled API/media boundaries.
It verifies coalesced slider input, playback state, invalid seek handling, clamping, and
failed-source recovery at the prior playback position. It is not a real-browser playback test.

On this Python 3.14 host, Starlette's TestClient portal hung even for an empty FastAPI
application. Tests were run with a test-only 20 ms selector-loop heartbeat in
`/tmp/muify-test-runner.py`. This does not patch application behavior. Ordinary host
commands remain `python -m pytest tests -q`, `npm test --prefix frontend`, and
`npm run build --prefix frontend`.

Final verification: 27 backend tests passed in 58.19 seconds; the Node player
regression test passed; TypeScript checking and the Vite production build passed.
A read-only integrity check of the existing database returned ok, with 4 accounts,
22 tracks, and 23 audio files preserved. Chromium was present but failed to launch in the
restricted environment. The existing Starlette/httpx compatibility deprecation warning
remains; no dependency upgrades were introduced during this change.
