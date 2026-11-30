# Muify Premium memberships

Muify now separates registration/authentication from permission to use music.
Memberships are controlled manually by administrators. There are no payment,
billing, Stripe, or external subscription services and no new dependencies.

## Activate on Ubuntu

If the Premium buttons do nothing and Subscribers never loads, check whether the
running backend has been restarted since the Premium code was installed. The
frontend build alone cannot register backend routes or apply the database migration.
A single host command now handles that transition and verifies readiness:

```sh
cd ~/Muify
./scripts/activate-premium.sh --existing-users retain
```

This preserves existing regular users' access; choose `require-approval` instead
only if you want existing regular users to request fresh approval. It stops Muify,
creates the migration backup, applies the one-time migration, builds the frontend,
starts the service, and checks the live Premium API/list/grant routes without acting
on any account. Stop a separately managed download worker first if you have one.
If building or starting fails after a successful migration, the script attempts
to restart Muify and prints log commands. If migration itself fails, it leaves
Muify stopped so another startup cannot silently apply a different initial policy.
Run it on the Ubuntu host, not inside this coding sandbox.


The application is in `/home/naif_siam/Muify`. Its existing user service is
`muify.service`; it serves the app at port 8200 through the existing reverse proxy
or Tailscale endpoint. The supplied `scripts/activate-muify.sh` installs/enables this
unit and handles the historical service-name transition. It does not need to be
run again merely for a membership update.

**Choose the policy for existing regular accounts before the first migration.**
New registrations always start inactive. Existing administrators keep full access.
Two one-time policies are supported:

- `retain`: existing regular accounts receive lifetime active memberships, recorded
  as migration retention with activation method `admin_granted`, system actor,
  and no fabricated request or approving administrator.
- `require-approval`: existing regular accounts start inactive and need an approval
  or a direct grant.

If no policy is supplied on first startup, `retain` is the safe default. The
`premium_memberships_v1` schema-migration marker records the initial conversion;
subsequent restarts do not reactivate revoked users or grant later registrations.
Changing the environment after migration does not rewrite membership decisions.

Inspect without changing data:

```sh
cd ~/Muify
.venv/bin/python -m backend.subscription_migrate --existing-users retain --dry-run
```

Stop the API and any separately managed download workers, then back up and migrate:

```sh
systemctl --user stop muify
# Stop your separate worker service too, if you run one.
cd ~/Muify
.venv/bin/python - <<'PY'
import os
import sqlite3
from pathlib import Path
from time import time_ns
from backend.app.config import get_settings
source = get_settings().database
folder = source.parent / 'backups'
folder.mkdir(mode=0o700, exist_ok=True)
target = folder / f'before-premium-{time_ns()}.sqlite3'
fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
os.close(fd)
with sqlite3.connect(source) as live, sqlite3.connect(target) as saved:
    live.backup(saved)
with sqlite3.connect(target) as saved:
    assert saved.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
print('Verified private database backup:', target)
PY

# Select ONE of these migration commands:
.venv/bin/python -m backend.subscription_migrate --existing-users retain
# Or: .venv/bin/python -m backend.subscription_migrate --existing-users require-approval

npm ci --prefix frontend
npm run build --prefix frontend
systemctl --user start muify
systemctl --user is-active muify
journalctl --user -u muify -n 80 --no-pager
```

For a separate worker, start it again with the existing deployment convention:

```sh
cd ~/Muify
MUIFY_EMBED_WORKER=0 .venv/bin/python -m backend.worker
```

Do not run both an embedded worker and an unconfigured duplicate worker service.
The existing database, media paths, sessions, account IDs, playlists and favourites
are retained. There is no data reset or file rename.

Alternative: set `MUIFY_EXISTING_SUBSCRIPTIONS=retain` or `require-approval` in the
API's systemd environment before its first startup. A drop-in looks like:

```ini
[Service]
Environment=MUIFY_EXISTING_SUBSCRIPTIONS=require-approval
```

Then run `systemctl --user daemon-reload` and `systemctl --user restart muify`.
Use the same initial policy for a separate worker if it could initialize the
schema before the API. The offline migration command avoids that startup race.
Invalid policy values cause startup to fail before schema changes.

This implementation environment cannot access the systemd user bus. Production
activation has **not** been performed or verified by the coding agent. Check the
service and browser on the host after running the commands above. Refresh the app
so it installs the new PWA shell and frontend bundle.

## Administrator workflows

Open `/admin/subscribers` after signing in as an administrator or super administrator.
Subscription privileges are separate from account roles. This section only targets
regular accounts and cannot promote, demote, suspend, or otherwise alter roles.
An active membership does not re-enable a disabled or banned account.

**Grant directly, with no request:** use All users, search by username/email, and
select one or more accounts. Choose Grant Premium, select 7/30/90/365 days,
lifetime, the server default, or a custom date, optionally add a private note,
and confirm. This works for inactive, pending, rejected, revoked, expired, and
already-active members. For five friends, select all five and choose Lifetime.
No artificial requests are created. A pre-existing pending request is marked
fulfilled and its notification is resolved.

**Approve a request:** choose Pending requests and Approve, or open the notification
centre and use its Approve action. The Subscribers form offers a duration selector;
notification approval uses the configured default. The membership is marked
`request_approved`. Rejection can include a reason visible to the user. Private
notes are stored separately and are never included in public status/history APIs.

**Revoke/restore:** choose Revoke on an active or expired membership, or bulk-select
members and confirm Revoke Premium. The account stays authenticated and all its
music data is preserved. The next protected request is rejected immediately.
Restore is available for revoked/expired memberships; without a duration override,
a still-valid prior expiration or lifetime membership is retained. Renew an expired
membership, extend it, change its expiration, or grant lifetime using the same table.

**Notes/history:** Notes stores private administrative text. History displays
requests, grants, approvals, rejections, extensions, changes, revocations,
restorations, and materialized expirations, including timestamp, administrator name/ID,
status, method, expiration, and private note snapshots. The user-facing history
omits administrator names/IDs and private notes.

Bulk updates are all-or-nothing transactions, up to 100 accounts. Selection forms
include membership versions; concurrent/stale updates receive a clear 409 response.
Refresh and retry when another administrator has already changed the membership.

## User flow

A new registration creates an inactive membership, signs the user in, and routes
them to `/subscription`. They can view status/history, edit basic account details
at `/account`, request membership when permitted, refresh status, and log out.
They cannot call music APIs or access music screens while inactive.

The subscription page has distinct inactive, pending, rejected, revoked and expired
states. Requests are persistent and duplicate pending requests are refused. New
requests create a persistent actionable admin notification. Notification counts,
read state, request status, and the pending Subscribers badge survive restarts.
Approving, rejecting, or directly fulfilling a request resolves its notification.

The application checks membership approximately every 15 seconds. It skips network
polls while hidden/offline, refreshes on foreground/online events, and backs off to
at most two minutes after repeated failures. Approval or a direct grant updates the
session state and routes to Home without signing out. An activation toast and gold
crown Premium badges appear in desktop/mobile navigation, the profile menu/profile
page, and account settings. Normal successful status checks do not reload pages or
reset audio.

Revocation/expiration stops the global media element, aborts its current source,
removes its media-session metadata and routes to `/subscription`. An API denial
also triggers immediate frontend invalidation. Polling means an already-playing
browser can take one interval to notice revocation; server authorization for new
requests is effective immediately. Offline clients cannot receive a revocation
until they reconnect. Already buffered or saved media cannot be recalled.

## Settings

`/admin/subscription-settings` allows both administrator roles to configure:
requests enabled, repeat requests, requests after rejection/revocation, cooldown in
seconds, default duration in days (0 = lifetime), an explicit active-subscriber-cap
enable switch and cap value, and public registration. Public registration reuses
`registration_enabled`, so it remains consistent with Limits & Quotas.

The cap is ignored until explicitly enabled. Existing active memberships can be
modified or extended when usage exceeds a newly lowered cap. Requests can remain
pending when capacity is full; activation receives a clear failure. Closing requests
never blocks direct grants. Repeat cooldown is measured from the prior request's
resolution/submission. Rejected/revoked policy switches and repeat/cooldown policies
all apply together. A manual grant never requires a request.

## Database migration

New user columns: optional `email` and local `avatar_url`, default empty. Older
accounts do not get fictional email addresses or photos; the UI uses their initials
where no image is available. Account email is informational, not verified email.
Profile image paths are restricted to local `/assets/` or `/icons/` resources.

New tables:

- `subscriptions`: one row per user (primary key/foreign key), validated state and
  activation method, request/approval/start/expiry/revocation timestamps, responsible
  administrator references, rejection reason, private note and optimistic version.
- `subscription_requests`: historical requests, resolution state/time/actor/reason.
  A partial unique index permits only one pending request per account.
- `subscription_events`: historical snapshots and private notes with indexed
  user/time queries.
- `subscription_notices`: durable user-facing notifications and read timestamps.

The existing `admin_alerts` table gains nullable `user_id` and `request_id` foreign
keys. Its request identifier is unique, preventing duplicate request notifications.
Foreign keys cascade account-owned membership data when an account is deliberately
deleted; administrator references use SET NULL. Membership revocation never deletes
account-owned data. Existing-table column migration uses the application's private,
consistent `pre-admin-*.sqlite3` backup procedure. SQLite WAL and foreign keys remain
enabled. UTC epoch timestamps are used throughout.

Read-side authorization computes effective expiration without waiting for a
scheduler. The existing monitor materializes expired states/history/notices each
minute. Lifetime memberships cannot be accidentally shortened through Extend; use the
explicit expiration control to change a lifetime end date. State changes, capacity
checks, bulk actions, and duplicate-request checks
use SQLite's writer lock; stale versions cannot overwrite later decisions.

## API reference

Authenticated user endpoints operate on the current cookie's account; they do not
accept a target user ID. Public payloads never contain private admin notes.

| Method | Route | Body / behavior |
|---|---|---|
| GET | `/api/subscription/status` | Current user, effective membership, request policy and unread membership notices |
| POST | `/api/subscription/request` | Submit one persistent pending request |
| GET | `/api/subscription/history?offset=0&limit=30` | Own public membership history |
| PATCH | `/api/subscription/notifications/{id}/read` | Mark own notice read |
| GET / PATCH | `/api/account` | Account details; PATCH accepts displayName, email, avatarUrl |
| GET | `/api/admin/subscribers` | q, status, sort, direction, offset, limit; regular-account table and counts |
| GET | `/api/admin/subscribers/{user_id}` | Membership and account detail, including private note |
| GET | `/api/admin/subscribers/{user_id}/history` | Paginated administrative history |
| POST | `/api/admin/subscribers/{user_id}/grant` | Direct activation; never requires a pending request |
| POST | `/api/admin/subscribers/{user_id}/approve` | Requires a pending request |
| POST | `/api/admin/subscribers/{user_id}/reject` | Optional rejection_reason; resolves pending request |
| POST | `/api/admin/subscribers/{user_id}/revoke` | Revoke without deleting account data |
| POST | `/api/admin/subscribers/{user_id}/restore` | Reactivate revoked/expired membership |
| POST | `/api/admin/subscribers/{user_id}/extend` | Add duration after existing expiration or now |
| PATCH | `/api/admin/subscribers/{user_id}` | Change expiration or private admin_note |
| POST | `/api/admin/subscribers/bulk-grant` | Confirmed atomic manual grants |
| POST | `/api/admin/subscribers/bulk-revoke` | Confirmed atomic revocations |
| GET | `/api/admin/subscription-requests` | status (including all), offset, limit |
| GET / PATCH | `/api/admin/subscription-settings` | Typed settings or validated setting map |
| GET | `/api/admin/notifications` | Existing alerts plus subscription request identity/actions |
| GET | `/api/admin/notifications/summary` | Unread alerts and pending regular-user requests |
| PATCH | `/api/admin/notifications/{id}/read` | Read while retaining actionability until resolved |

Individual activation/modification bodies accept `duration_days` (0 = lifetime) OR
`expires_at` (UTC epoch/null for lifetime), optional `admin_note` (2000 chars), and
optional `expected_version`. Rejection additionally accepts `rejection_reason`
(500 chars). Unknown fields, including role or client-supplied status, are refused.
For a lifetime grant:

```json
{"duration_days": 0, "admin_note": "Trusted member", "expected_version": 0}
```

For a bulk grant:

```json
{"user_ids": ["USER_ID_A", "USER_ID_B"], "duration_days": 0, "confirm": "CONFIRM"}
```

Optional `expected_versions` maps each selected user ID to its version. Failures
roll back the entire batch. Sort keys are username, email, registered, status,
expires and last_active; sort direction is asc/desc. Response pages are capped at
100, with 50 rows used by the UI. Status values: inactive, pending, active, rejected,
revoked, expired. Activation methods: admin_granted, request_approved.

## Security and caching verification

Authentication remains the existing hashed-session/HttpOnly cookie architecture;
account status and administrator roles are fetched from SQLite. Membership is
checked centrally before subscriber-only API execution. Admin endpoints retain
server role checks. Both cookie-authenticated and signed-token audio/artwork paths
check current subscription validity. A valid old signed URL cannot bypass revocation
or expiration. Static server assets do not expose music directories. This deployment
uses FastAPI file responses, not a public Nginx audio directory.

Origin/Fetch Metadata checks, API/login budgets, parameterized SQL, typed settings,
validated durations/dates and local avatar paths remain in force. Administrative
mutations write audit records. The UI never stores or returns private admin notes
through user-facing payloads. The browser's localStorage is only a UI snapshot;
forging its status or role does not grant backend privileges.

Audio/artwork responses are `private, no-store`; the v105 service worker bypasses
all `/api/` caching, including subscription data, and bypasses protected media.
Activation clears earlier shell caches. Explicit device saves remain the existing
opt-in feature; previously downloaded data and third-party recordings are outside
server revocation control.

## Verification and limits

Run:

```sh
cd ~/Muify
.venv/bin/python -m pytest tests -q
npm test --prefix frontend
npm run build --prefix frontend
```

Backend tests use isolated temporary databases/files and fake acquisition for music
workflow tests. They cover inactive registration, protected API denial, duplicate
requests, persistent notifications, request approval/rejection, direct lifetime
grants, five-user bulk activation, pending-request fulfillment, revocation, signed
URLs, restoration, data preservation, expiration independent of the scheduler,
role separation, private-note redaction, settings/cooldown/registration policies,
search/pagination, migration policies, restart persistence and concurrent updates.

Frontend tests render actual components to verify membership states and badges,
exercise player stopping, check authorization helpers and verify that the service
worker does not cache membership APIs or protected media. These are component/unit
checks, not claims of a real-browser end-to-end pass.

Chromium launch is blocked in this environment by an OS sandbox operation. Desktop,
Android, iPhone/PWA visual layout and real-device background/foreground behavior
still require host/device verification. Layouts use the existing responsive
components, mobile drawer, touch targets, fonts and theme. No live yt-dlp download
or production deployment has been claimed.

Membership notices are delivered in the app via polling, not external email/SMS.
Optional email is not an email-authentication system. Photos can use existing local
assets; new photo upload/cropping is not part of this change. Existing music/admin
limitations documented separately still apply. No payment features are included.

## Files

Created:
`backend/app/subscription_models.py`, `backend/app/subscriptions.py`,
`backend/app/subscription_api.py`, `backend/subscription_migrate.py`,
`frontend/src/premium.ts`, `frontend/src/components/Premium.tsx`,
`frontend/src/pages/Subscribers.tsx`, `frontend/tests/premium.test.mjs`,
`tests/test_subscriptions.py`, `docs/SUBSCRIPTIONS.md`.

Modified:
`backend/app/models.py`, `admin_models.py`, `admin_migrate.py`, `admin_settings.py`,
`main.py`, `routes.py`, `admin_ops.py`, `admin_api.py`;
`frontend/src/types.ts`, `session.ts`, `api.ts`, `App.tsx`, `player.ts`,
`components/Shell.tsx`, `pages/Auth.tsx`, `pages/More.tsx`, `pages/Admin.tsx`;
`frontend/public/sw.js`, `frontend/tests/player.test.mjs`, `frontend/tests/sw.test.mjs`,
`tests/test_muify.py` (existing music cases explicitly prepare an active subscriber),
`README.md`. Deployment units and activation scripts were inspected and retained.

The Python test run on this host uses the previously documented test-only selector
heartbeat (`/tmp/muify-test-runner.py`), because Starlette TestClient hangs here even
for an empty application without it. The production application is not patched by
that runner. One existing Starlette/httpx compatibility deprecation warning remains.

## Final check results

- Full backend suite: **45 passed** in 122.63 seconds; one existing Starlette/httpx
  deprecation warning. This includes the original music/admin regression cases.
- Frontend: **3 test files passed**, covering player behavior, Premium components
  and guards, and service-worker behavior.
- TypeScript validation and Vite production build: **passed**.
- Python bytecode compilation and activation-script syntax checks: **passed**.
- Live database migration dry run: initial membership migration has not been
  applied; existing accounts/data remain unchanged by this implementation run.
- Production activation and desktop/Android/iPhone/PWA browser checks: **not verified**;
  this environment denies the systemd user bus and Chromium sandbox launch.
