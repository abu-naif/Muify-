# Download queue recovery

The reported pasted-link failure was traced to the live service journal. The
`muify-downloads` thread terminated at `claim_job()` after SQLite returned
`database is locked` for `BEGIN IMMEDIATE`. The API and host sampler remained
running, so new jobs were successfully queued at 0% but no consumer started them.
The inspected host had sufficient free disk space and no resource pause; the
recorded stuck job had no start time, heartbeat or extraction error. This failure
occurred before YouTube acquisition began.

The repair changes:

- Rate-limit database work runs in a thread pool. SQLite waits no longer block the
  ASGI event loop that other requests need to commit and release their transactions.
- The worker scheduler catches startup/claim/recovery failures, backs off, and
  retries rather than terminating. Stale-job recovery runs periodically too.
- Search-cache writes use a separate connection with a non-waiting SQLite timeout
  and an upsert. Contention skips the optional cache write without poisoning the
  request session or failing otherwise valid search results.
- `worker_heartbeats` is an additive table used by the download list and server
  health diagnostics. A scheduler retry, an administrator pause, and an unavailable
  worker produce distinct status messages.
- The player reports an unavailable queue consumer after repeated confirmed
  liveness failures, leaving the import queued instead of spinning indefinitely.
- Temporary database contention returns a retryable JSON 503 response.
- Activation now verifies embedded-worker liveness as well as the Premium routes.

No queued jobs, permanent music files, accounts or playlists are deleted by the
repair. The additive table is created by the existing startup migration flow.

Load the new backend from the Ubuntu host terminal:

```sh
cd ~/Muify
./scripts/activate-premium.sh --existing-users retain
```

This also finishes the still-pending Premium activation detected on the server.
Existing users retain access; new accounts start inactive. Stop any separate worker
first if you use one. After activation, refresh Muify and inspect Downloads. Existing
queued songs can be processed without pasting their links again.

The coding sandbox cannot restart the host's user service or perform a live network
download. Regression tests exercise real SQLite contention, scheduler recovery,
queue processing with controlled acquisition, liveness states, foreground API error
handling, and event-loop offloading. They do not claim that every remote YouTube
source is available or downloadable.

Changed files: `backend/app/main.py`, `admin_auth.py`, `search.py`, `worker.py`,
`worker_health.py` (new), `admin_models.py`, `routes.py`, `admin_api.py`;
`frontend/src/player.ts`, `frontend/src/pages/Downloads.tsx`,
`frontend/tests/player.test.mjs`; `scripts/activate-premium.sh`;
`tests/test_download_recovery.py` (new). No dependencies were added.

Verification: the full backend suite passed **54 tests** in 136.10 seconds, including
worker recovery under contention. All **3 frontend test files** and the TypeScript/
Vite production build passed. One existing Starlette/httpx deprecation warning
remains. The live queue was not altered by these tests; service activation is
still required on the host.
