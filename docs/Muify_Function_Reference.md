# Muify Function Reference

Generated from the maintained Muify source tree. Generated frontend `dist/` bundles, caches, and binary assets are excluded; source tests are included so the behavior contract is visible.

**Coverage:** 80 source files, 670 discovered functions.

## System overview

Muify is a private music streaming application. The FastAPI/SQLAlchemy backend owns authentication, memberships, search, library state, downloads, conversion, storage, and administration. The React/Vite frontend consumes those APIs, manages playback and offline tracks, and exposes user/admin screens. Background workers claim download jobs and convert media while SQLite coordinates operational state.

## Reading this reference

Each entry gives the symbol, source location, and an implementation-oriented summary. Summaries are derived from the function body and neighboring module responsibilities; the source remains authoritative for exact branching and edge cases. Classes and data models are listed as containers, while their methods appear as functions below.

## `backend/__init__.py`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `backend/admin.py`

Source module containing application, test, or deployment behavior.

### `main` — line 9

**Signature:** `main()`  
**Kind:** Python  
**Work:** Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/__init__.py`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `backend/app/admin_api.py`

Administrator HTTP API for settings, analytics, library operations, jobs, storage, users, backups, and diagnostics.

### `row_dict` — line 26

**Signature:** `row_dict(row, exclude=())`  
**Kind:** Python  
**Work:** Handle the `row dict` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `page` — line 30

**Signature:** `page(db, model, query=None, offset=0, limit=50)`  
**Kind:** Python  
**Work:** Handle the `page` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `settings` — line 37

**Signature:** `settings(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `update_settings` — line 47

**Signature:** `update_settings(payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `update settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `overview` — line 55

**Signature:** `overview(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `overview` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `analytics` — line 79

**Signature:** `analytics(days: int=Query(30, ge=1, le=366), start: float | None=None, end: float | None=None, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `analytics` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `tracks` — line 108

**Signature:** `tracks(q: str=Query('', max_length=200), status: str='', offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=200), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `edit_track` — line 127

**Signature:** `edit_track(track_id: str, payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `edit track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_tracks` — line 148

**Signature:** `delete_tracks(payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `imports` — line 186

**Signature:** `imports(payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `imports` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `jobs` — line 199

**Signature:** `jobs(status: str='', offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=200), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `jobs` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `job_action` — line 206

**Signature:** `job_action(job_id: str, action: str, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `job action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `users` — line 230

**Signature:** `users(q: str=Query('', max_length=100), offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=200), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `users` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `create_user` — line 240

**Signature:** `create_user(payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `create user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `edit_user` — line 257

**Signature:** `edit_user(user_id: str, payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `edit user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_user` — line 287

**Signature:** `delete_user(user_id: str, confirm: str='', user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `sessions` — line 303

**Signature:** `sessions(user_id: str, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `sessions` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `revoke_sessions` — line 310

**Signature:** `revoke_sessions(user_id: str, session_id: str='', user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `revoke sessions` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `invitations` — line 322

**Signature:** `invitations(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `invitations` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `invite` — line 327

**Signature:** `invite(user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `invite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `revoke_invite` — line 336

**Signature:** `revoke_invite(digest: str, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `revoke invite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `catalog` — line 345

**Signature:** `catalog(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `catalog` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `groups` — line 347

**Signature:** `groups(field)`  
**Kind:** Python  
**Work:** Handle the `groups` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `rename_catalog` — line 353

**Signature:** `rename_catalog(payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `rename catalog` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `playlists` — line 363

**Signature:** `playlists(offset: int=Query(0, ge=0), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `playlists` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `remove_playlist` — line 368

**Signature:** `remove_playlist(playlist_id: str, confirm: str='', user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `remove playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `logs` — line 378

**Signature:** `logs(q: str=Query('', max_length=200), result: str='', offset: int=Query(0, ge=0), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `logs` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `notifications` — line 385

**Signature:** `notifications(offset: int=Query(0, ge=0), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `notifications` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `notification` — line 393

**Signature:** `notification(alert_id: str, payload: dict, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `notification` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `storage` — line 403

**Signature:** `storage(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `storage` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `storage_action` — line 414

**Signature:** `storage_action(action: str, payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `storage action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `backups` — line 429

**Signature:** `backups(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `backups` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `backup` — line 434

**Signature:** `backup(user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `download_backup` — line 440

**Signature:** `download_backup(backup_id: str, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `download backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `check_backup` — line 451

**Signature:** `check_backup(backup_id: str, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `check backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `totp_status` — line 462

**Signature:** `totp_status(user=Depends(require_admin))`  
**Kind:** Python  
**Work:** Handle the `totp status` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `totp_action` — line 467

**Signature:** `totp_action(action: str, payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `totp action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `reimport` — line 492

**Signature:** `reimport(track_id: str, payload: dict, user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `reimport` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `scans` — line 507

**Signature:** `scans(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `scans` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `start_scan` — line 513

**Signature:** `start_scan(user=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `start scan` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/admin_auth.py`

Administrator authentication and authorization dependencies.

### `allowed_account` — line 9

**Signature:** `allowed_account(user)`  
**Kind:** Python  
**Work:** Implement `allowed account` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `require_admin` — line 13

**Signature:** `require_admin(request: Request, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Implement `require admin` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `superadmin` — line 21

**Signature:** `superadmin(user)`  
**Kind:** Python  
**Work:** Implement `superadmin` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `take_rate` — line 26

**Signature:** `take_rate(key, maximum, seconds)`  
**Kind:** Python  
**Work:** Commit independently so failed requests also consume their budget.

### `client_key` — line 40

**Signature:** `client_key(request)`  
**Kind:** Python  
**Work:** Implement `client key` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `login_event` — line 45

**Signature:** `login_event(username, success)`  
**Kind:** Python  
**Work:** Implement `login event` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `api_rate_allowed` — line 51

**Signature:** `api_rate_allowed(key)`  
**Kind:** Python  
**Work:** Implement `api rate allowed` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/admin_limits.py`

Database-backed operational limits, admission checks, and rate-limit helpers.

### `lock` — line 12

**Signature:** `lock(db)`  
**Kind:** Python  
**Work:** Implement `lock` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `quota` — line 21

**Signature:** `quota(db, user, key)`  
**Kind:** Python  
**Work:** Implement `quota` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `registration` — line 26

**Signature:** `registration(db, invitation='')`  
**Kind:** Python  
**Work:** Implement `registration` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `import_admission` — line 42

**Signature:** `import_admission(db, user, payload)`  
**Kind:** Python  
**Work:** Implement `import admission` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `stream_admission` — line 80

**Signature:** `stream_admission(db, user, track, request, size)`  
**Kind:** Python  
**Work:** Implement `stream admission` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/admin_migrate.py`

Source module containing application, test, or deployment behavior.

### `migrate` — line 21

**Signature:** `migrate(engine)`  
**Kind:** Python  
**Work:** Implement `migrate` for administrative schema migration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/admin_models.py`

SQLAlchemy models for administrative configuration, audit, notifications, and operational records.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `backend/app/admin_ops.py`

Administrative maintenance operations such as backups, restore guards, storage and worker controls.

### `dir_size` — line 25

**Signature:** `dir_size(path)`  
**Kind:** Python  
**Work:** Implement `dir size` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `health` — line 29

**Signature:** `health()`  
**Kind:** Python  
**Work:** Implement `health` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `alert` — line 83

**Signature:** `alert(db, key, level, message)`  
**Kind:** Python  
**Work:** Implement `alert` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `protect` — line 92

**Signature:** `protect(db, sample, now=None)`  
**Kind:** Python  
**Work:** Implement `protect` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `backup_dir` — line 116

**Signature:** `backup_dir()`  
**Kind:** Python  
**Work:** Implement `backup dir` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `backup_path` — line 123

**Signature:** `backup_path(backup_id)`  
**Kind:** Python  
**Work:** Implement `backup path` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `digest_file` — line 129

**Signature:** `digest_file(path)`  
**Kind:** Python  
**Work:** Implement `digest file` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `verify_backup` — line 137

**Signature:** `verify_backup(path)`  
**Kind:** Python  
**Work:** Implement `verify backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `run_backup` — line 142

**Signature:** `run_backup(backup_id)`  
**Kind:** Python  
**Work:** Implement `run backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `queue_backup` — line 178

**Signature:** `queue_backup(db, actor)`  
**Kind:** Python  
**Work:** Implement `queue backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `cleanup_temporary` — line 188

**Signature:** `cleanup_temporary(db)`  
**Kind:** Python  
**Work:** Implement `cleanup temporary` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `monitor_loop` — line 203

**Signature:** `monitor_loop(stop)`  
**Kind:** Python  
**Work:** One small sampler per API process. Deploy one API process for SQLite.

### `retain_backups` — line 248

**Signature:** `retain_backups()`  
**Kind:** Python  
**Work:** Implement `retain backups` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/admin_settings.py`

Typed admin setting specifications, validation, persistence, and audit records.

### `s` — line 18

**Signature:** `s(value, group, help, minimum=0, maximum=10 ** 15, choices=())`  
**Kind:** Python  
**Work:** Implement `s` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `group` — line 24

**Signature:** `group(name, entries)`  
**Kind:** Python  
**Work:** Implement `group` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `value` — line 107

**Signature:** `value(db, key)`  
**Kind:** Python  
**Work:** Implement `value` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `audit` — line 116

**Signature:** `audit(db, actor, action, resource='', details='', result='success')`  
**Kind:** Python  
**Work:** Implement `audit` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `set_values` — line 121

**Signature:** `set_values(db, changes, actor)`  
**Kind:** Python  
**Work:** Implement `set values` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/bandwidth.py`

Aggregate and per-request bandwidth pacing.

### `__init__` — line 9

**Signature:** `__init__(self, app)`  
**Kind:** Python  
**Work:** Provide the internal `init ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `__call__` — line 16

**Signature:** `async __call__(self, scope, receive, send)`  
**Kind:** Python  
**Work:** Provide the internal `call ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `paced` — line 24

**Signature:** `async paced(message)`  
**Kind:** Python  
**Work:** Implement `paced` for bandwidth pacing. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/compression.py`

Response compression helpers and content negotiation.

### `__call__` — line 5

**Signature:** `async __call__(self, scope, receive, send)`  
**Kind:** Python  
**Work:** Provide the internal `call ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/config.py`

Environment-driven paths, limits, secrets, and runtime configuration.

### `_path` — line 12

**Signature:** `_path(name: str, default: Path)`  
**Kind:** Python  
**Work:** Provide the internal `path` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_settings` — line 42

**Signature:** `get_settings()`  
**Kind:** Python  
**Work:** Implement `get settings` for runtime configuration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `clear_settings` — line 66

**Signature:** `clear_settings()`  
**Kind:** Python  
**Work:** Implement `clear settings` for runtime configuration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/conversions.py`

Audio conversion and media validation using ffmpeg/ffprobe.

### `conversion_slot` — line 11

**Signature:** `conversion_slot(job_id)`  
**Kind:** Python  
**Work:** Implement `conversion slot` for audio conversion admission. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/db.py`

Database engine/session setup and request-scoped database dependency.

### `_on_connect` — line 16

**Signature:** `_on_connect(dbapi_connection, _connection_record)`  
**Kind:** Python  
**Work:** Provide the internal `on connect` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_engine` — line 25

**Signature:** `get_engine()`  
**Kind:** Python  
**Work:** Implement `get engine` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_sessionmaker` — line 40

**Signature:** `get_sessionmaker()`  
**Kind:** Python  
**Work:** Implement `get sessionmaker` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `session_scope` — line 48

**Signature:** `session_scope()`  
**Kind:** Python  
**Work:** Implement `session scope` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_db` — line 61

**Signature:** `get_db()`  
**Kind:** Python  
**Work:** Implement `get db` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `reset_db` — line 74

**Signature:** `reset_db()`  
**Kind:** Python  
**Work:** Implement `reset db` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/deletion.py`

Safe account and content deletion with related-record cleanup.

### `recover_deletions` — line 8

**Signature:** `recover_deletions(db)`  
**Kind:** Python  
**Work:** Implement `recover deletions` for safe deletion recovery. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/library.py`

Domain services for tracks, library membership, downloads, playlists, favourites, history, quotas, and storage summaries.

### `http_error` — line 34

**Signature:** `http_error(status: int, message: str)`  
**Kind:** Python  
**Work:** Implement `http error` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `music_path` — line 39

**Signature:** `music_path(file_name: str)`  
**Kind:** Python  
**Work:** Implement `music path` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `artwork_file` — line 50

**Signature:** `artwork_file(track: Track)`  
**Kind:** Python  
**Work:** Implement `artwork file` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `artwork_url` — line 62

**Signature:** `artwork_url(track: Track)`  
**Kind:** Python  
**Work:** Implement `artwork url` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `user_context` — line 70

**Signature:** `user_context(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Implement `user context` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `track_dict` — line 78

**Signature:** `track_dict(track: Track, user_id: str, library_ids: set[str], favourite_ids: set[str], library: dict[str, LibraryItem])`  
**Kind:** Python  
**Work:** Implement `track dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `dump_tracks` — line 107

**Signature:** `dump_tracks(db: Session, user_id: str, tracks: list[Track], context: tuple[set[str], set[str], dict[str, LibraryItem]] | None=None)`  
**Kind:** Python  
**Work:** Implement `dump tracks` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `playlist_summaries` — line 118

**Signature:** `playlist_summaries(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Implement `playlist summaries` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `job_dict` — line 147

**Signature:** `job_dict(job: Job)`  
**Kind:** Python  
**Work:** Implement `job dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `ensure_settings` — line 168

**Signature:** `ensure_settings(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Implement `ensure settings` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `seed_shelf` — line 179

**Signature:** `seed_shelf(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Give a listener who has never pressed play a sample of songs already stored.

### `ready_count` — line 209

**Signature:** `ready_count(db: Session)`  
**Kind:** Python  
**Work:** Implement `ready count` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_delete_track_files` — line 214

**Signature:** `_delete_track_files(track: Track)`  
**Kind:** Python  
**Work:** Provide the internal `delete track files` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_purge_track` — line 226

**Signature:** `_purge_track(db: Session, track: Track)`  
**Kind:** Python  
**Work:** Provide the internal `purge track` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `enforce_cap` — line 237

**Signature:** `enforce_cap(db: Session, *, room_for: int=0)`  
**Kind:** Python  
**Work:** Implement `enforce cap` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `free_disk` — line 244

**Signature:** `free_disk()`  
**Kind:** Python  
**Work:** Implement `free disk` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `resolve_video_id` — line 250

**Signature:** `resolve_video_id(payload: dict)`  
**Kind:** Python  
**Work:** Implement `resolve video id` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_fill_track_meta` — line 258

**Signature:** `_fill_track_meta(track: Track, payload: dict)`  
**Kind:** Python  
**Work:** Provide the internal `fill track meta` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `add_to_library` — line 288

**Signature:** `add_to_library(db: Session, user_id: str, track: Track)`  
**Kind:** Python  
**Work:** Implement `add to library` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `enqueue` — line 308

**Signature:** `enqueue(db: Session, user: User, payload: dict)`  
**Kind:** Python  
**Work:** Create one job per video. Returns track, job, and whether a new job was created.

### `_is_number` — line 412

**Signature:** `_is_number(value)`  
**Kind:** Python  
**Work:** Provide the internal `is number` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `remove_from_library` — line 421

**Signature:** `remove_from_library(db: Session, user_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Implement `remove from library` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `mark_play` — line 442

**Signature:** `mark_play(db: Session, user_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Implement `mark play` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `add_listen_time` — line 463

**Signature:** `add_listen_time(db: Session, user_id: str, history_id: str, seconds: float)`  
**Kind:** Python  
**Work:** Implement `add listen time` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `toggle_favourite` — line 480

**Signature:** `toggle_favourite(db: Session, user_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Implement `toggle favourite` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `follow_artist` — line 498

**Signature:** `follow_artist(db: Session, user_id: str, name: str)`  
**Kind:** Python  
**Work:** Implement `follow artist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `unfollow_artist` — line 512

**Signature:** `unfollow_artist(db: Session, user_id: str, name: str)`  
**Kind:** Python  
**Work:** Implement `unfollow artist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `is_following` — line 520

**Signature:** `is_following(db: Session, user_id: str, name: str)`  
**Kind:** Python  
**Work:** Implement `is following` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `playlist_dict` — line 526

**Signature:** `playlist_dict(db: Session, playlist: Playlist, user_id: str)`  
**Kind:** Python  
**Work:** Implement `playlist dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `create_playlist` — line 547

**Signature:** `create_playlist(db: Session, user_id: str, name: str, description: str='')`  
**Kind:** Python  
**Work:** Implement `create playlist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `add_playlist_track` — line 572

**Signature:** `add_playlist_track(db: Session, user_id: str, playlist_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Implement `add playlist track` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `remove_playlist_track` — line 604

**Signature:** `remove_playlist_track(db: Session, user_id: str, playlist_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Implement `remove playlist track` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `library_tracks` — line 616

**Signature:** `library_tracks(db: Session, user_id: str, limit: int | None=None, offset: int=0)`  
**Kind:** Python  
**Work:** Implement `library tracks` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `greeting` — line 631

**Signature:** `greeting(now: datetime | None=None)`  
**Kind:** Python  
**Work:** Implement `greeting` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `stats_for` — line 641

**Signature:** `stats_for(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Implement `stats for` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `download_counts` — line 659

**Signature:** `download_counts(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Implement `download counts` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `storage_summary` — line 679

**Signature:** `storage_summary()`  
**Kind:** Python  
**Work:** Implement `storage summary` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_dir_size` — line 701

**Signature:** `_dir_size(path)`  
**Kind:** Python  
**Work:** Provide the internal `dir size` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `check_favourite_quota` — line 712

**Signature:** `check_favourite_quota(db, user_id)`  
**Kind:** Python  
**Work:** Implement `check favourite quota` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/main.py`

Application bootstrap, lifespan management, static assets, SPA fallback, and global error handling.

### `init_db` — line 33

**Signature:** `init_db()`  
**Kind:** Python  
**Work:** Implement `init db` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_frontend_dir` — line 62

**Signature:** `_frontend_dir()`  
**Kind:** Python  
**Work:** Provide the internal `frontend dir` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_response` — line 68

**Signature:** `async get_response(self, path: str, scope: Scope)`  
**Kind:** Python  
**Work:** Implement `get response` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `create_app` — line 76

**Signature:** `create_app()`  
**Kind:** Python  
**Work:** Run the `create app` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `lifespan` — line 79

**Signature:** `async lifespan(app: FastAPI)`  
**Kind:** Python  
**Work:** Run the `lifespan` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `http_error` — line 113

**Signature:** `async http_error(_request, exc: HTTPException)`  
**Kind:** Python  
**Work:** Implement `http error` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `database_error` — line 119

**Signature:** `async database_error(_request, exc: OperationalError)`  
**Kind:** Python  
**Work:** Implement `database error` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `private_api` — line 134

**Signature:** `async private_api(request: Request, call_next)`  
**Kind:** Python  
**Work:** Implement `private api` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `spa` — line 176

**Signature:** `spa(full_path: str)`  
**Kind:** Python  
**Work:** Implement `spa` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `__getattr__` — line 203

**Signature:** `__getattr__(name: str)`  
**Kind:** Python  
**Work:** Provide the internal `getattr ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/migrate.py`

Legacy library/schema migration and one-time import behavior.

### `_table_exists` — line 15

**Signature:** `_table_exists(db: Session, name: str)`  
**Kind:** Python  
**Work:** Provide the internal `table exists` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `import_legacy_songs` — line 24

**Signature:** `import_legacy_songs(db: Session)`  
**Kind:** Python  
**Work:** Implement `import legacy songs` for legacy data migration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/models.py`

Core SQLAlchemy models for users, sessions, tracks, jobs, playlists, favourites, history, and settings.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `backend/app/routes.py`

Authenticated user-facing HTTP API for authentication, library, playback, downloads, playlists, search, and account actions.

### `visible_tracks` — line 64

**Signature:** `visible_tracks(request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `visible tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `criteria` — line 68

**Signature:** `criteria(state)`  
**Kind:** Python  
**Work:** Handle the `criteria` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `subscription_access` — line 82

**Signature:** `subscription_access(request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `subscription access` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `load_user` — line 99

**Signature:** `load_user(request: Request, db: Session)`  
**Kind:** Python  
**Work:** Handle the `load user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `require_user` — line 120

**Signature:** `require_user(request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `require user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_cookie_secure` — line 128

**Signature:** `_cookie_secure(request: Request)`  
**Kind:** Python  
**Work:** Provide the internal `cookie secure` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_attach_session` — line 137

**Signature:** `_attach_session(response: JSONResponse, request: Request, token: str)`  
**Kind:** Python  
**Work:** Provide the internal `attach session` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `refresh_session_cookie` — line 151

**Signature:** `refresh_session_cookie(request: Request, response)`  
**Kind:** Python  
**Work:** Keep the browser cookie alive for as long as the account stays signed in.

### `_user_payload` — line 169

**Signature:** `_user_payload(user: User, db: Session)`  
**Kind:** Python  
**Work:** Provide the internal `user payload` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_check_id` — line 176

**Signature:** `_check_id(value: str)`  
**Kind:** Python  
**Work:** Provide the internal `check id` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_present_hits` — line 183

**Signature:** `_present_hits(db: Session, user_id: str, hits: list[dict], context=None)`  
**Kind:** Python  
**Work:** Provide the internal `present hits` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_can_hear` — line 209

**Signature:** `_can_hear(db: Session, user_id: str, track_id: str)`  
**Kind:** Python  
**Work:** Provide the internal `can hear` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `health` — line 222

**Signature:** `health(db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `health` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `version` — line 230

**Signature:** `version()`  
**Kind:** Python  
**Work:** Handle the `version` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `updates` — line 236

**Signature:** `async updates()`  
**Kind:** Python  
**Work:** Handle the `updates` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `events` — line 238

**Signature:** `async events()`  
**Kind:** Python  
**Work:** Handle the `events` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `push_key` — line 257

**Signature:** `push_key()`  
**Kind:** Python  
**Work:** Handle the `push key` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `push_subscribe` — line 263

**Signature:** `push_subscribe(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `push subscribe` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `signup` — line 289

**Signature:** `signup(payload: dict, request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `signup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `login` — line 326

**Signature:** `login(payload: dict, request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `login` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_issue` — line 362

**Signature:** `_issue(db: Session, user_id: str)`  
**Kind:** Python  
**Work:** Provide the internal `issue` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `logout` — line 373

**Signature:** `logout(request: Request, db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `logout` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `me` — line 387

**Signature:** `me(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `me` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_settings_payload` — line 399

**Signature:** `_settings_payload(row)`  
**Kind:** Python  
**Work:** Provide the internal `settings payload` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_settings_route` — line 405

**Signature:** `get_settings_route(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `get settings route` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `patch_settings` — line 420

**Signature:** `patch_settings(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `patch settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `search` — line 440

**Signature:** `search(q: str='', scope: str='', user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `search` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `home` — line 474

**Signature:** `home(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `home` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_weekly` — line 512

**Signature:** `_weekly(tracks: list[Track])`  
**Kind:** Python  
**Work:** Provide the internal `weekly` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_first_art` — line 542

**Signature:** `_first_art(tracks: list[Track])`  
**Kind:** Python  
**Work:** Provide the internal `first art` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `tracks` — line 553

**Signature:** `tracks(scope: str='library', limit: int=1000, offset: int=0, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `track_detail` — line 584

**Signature:** `track_detail(track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `track detail` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_track` — line 593

**Signature:** `delete_track(track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `play` — line 600

**Signature:** `play(track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `play` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `history_progress` — line 608

**Signature:** `history_progress(history_id: str, payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `history progress` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `history` — line 619

**Signature:** `history(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `favourites` — line 641

**Signature:** `favourites(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `favourites` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `add_favourite` — line 653

**Signature:** `add_favourite(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `add favourite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_favourite` — line 673

**Signature:** `delete_favourite(track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete favourite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `favourite_toggle` — line 683

**Signature:** `favourite_toggle(track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `favourite toggle` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `downloads` — line 690

**Signature:** `downloads(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `downloads` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `create_download` — line 708

**Signature:** `create_download(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `create download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `cancel_download` — line 720

**Signature:** `cancel_download(job_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `cancel download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `retry_download` — line 738

**Signature:** `retry_download(job_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `retry download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `free_or_raise` — line 763

**Signature:** `free_or_raise()`  
**Kind:** Python  
**Work:** Handle the `free or raise` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_own_job` — line 771

**Signature:** `_own_job(db: Session, user_id: str, job_id: str)`  
**Kind:** Python  
**Work:** Provide the internal `own job` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `playlists` — line 785

**Signature:** `playlists(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `playlists` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `post_playlist` — line 791

**Signature:** `post_playlist(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `post playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `get_playlist` — line 798

**Signature:** `get_playlist(playlist_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `get playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `patch_playlist` — line 805

**Signature:** `patch_playlist(playlist_id: str, payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `patch playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_playlist` — line 822

**Signature:** `delete_playlist(playlist_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `post_playlist_track` — line 831

**Signature:** `post_playlist_track(playlist_id: str, payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `post playlist track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_playlist_track` — line 838

**Signature:** `delete_playlist_track(playlist_id: str, track_id: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete playlist track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_own_playlist` — line 844

**Signature:** `_own_playlist(db: Session, user_id: str, playlist_id: str)`  
**Kind:** Python  
**Work:** Provide the internal `own playlist` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `explore` — line 853

**Signature:** `explore(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `explore` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `artist` — line 878

**Signature:** `artist(name: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `artist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `post_follow` — line 904

**Signature:** `post_follow(payload: dict, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `post follow` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `delete_follow` — line 911

**Signature:** `delete_follow(name: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `delete follow` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `follows` — line 918

**Signature:** `follows(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `follows` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `album` — line 925

**Signature:** `album(name: str, user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `album` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_audio_type` — line 941

**Signature:** `_audio_type(track: Track, path)`  
**Kind:** Python  
**Work:** Provide the internal `audio type` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `stream` — line 961

**Signature:** `stream(track_id: str, request: Request, t: str='', db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `stream` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `artwork` — line 994

**Signature:** `artwork(track_id: str, request: Request, t: str='', db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `artwork` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `playback_settings` — line 1013

**Signature:** `playback_settings(user: User=Depends(require_user), db: Session=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `playback settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/runtime_lock.py`

Process/runtime locking to prevent conflicting maintenance operations.

### `runtime_lock` — line 7

**Signature:** `runtime_lock(exclusive=False)`  
**Kind:** Python  
**Work:** Implement `runtime lock` for single-process maintenance locking. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/search.py`

Local library search plus normalized, cached external YouTube Music catalogue search.

### `_like` — line 22

**Signature:** `_like(query: str)`  
**Kind:** Python  
**Work:** Provide the internal `like` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `search_local` — line 28

**Signature:** `search_local(db: Session, query: str, limit: int=30)`  
**Kind:** Python  
**Work:** Implement `search local` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_seconds` — line 48

**Signature:** `_seconds(value)`  
**Kind:** Python  
**Work:** Provide the internal `seconds` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_thumb` — line 66

**Signature:** `_thumb(item: dict)`  
**Kind:** Python  
**Work:** Provide the internal `thumb` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_names` — line 75

**Signature:** `_names(artists)`  
**Kind:** Python  
**Work:** Provide the internal `names` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_norm_song` — line 92

**Signature:** `_norm_song(item: dict)`  
**Kind:** Python  
**Work:** Provide the internal `norm song` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_norm_artist` — line 117

**Signature:** `_norm_artist(item: dict)`  
**Kind:** Python  
**Work:** Provide the internal `norm artist` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_norm_album` — line 136

**Signature:** `_norm_album(item: dict)`  
**Kind:** Python  
**Work:** Provide the internal `norm album` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `external_search` — line 156

**Signature:** `external_search(query: str)`  
**Kind:** Python  
**Work:** Query YouTube Music. Tests replace this function. Songs, artists, and albums are separate catalogue calls. Running them one after another is the slow part of search, so they run together. A partial failure still returns the calls that succeeded.

### `one` — line 165

**Signature:** `one(kind: str, limit: int)`  
**Kind:** Python  
**Work:** Implement `one` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `take` — line 176

**Signature:** `take(future: Future)`  
**Kind:** Python  
**Work:** Implement `take` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_shared_external` — line 201

**Signature:** `_shared_external(key: str)`  
**Kind:** Python  
**Work:** One catalogue fetch per query while several keystrokes are in flight.

### `_call_with_timeout` — line 226

**Signature:** `_call_with_timeout(query: str, timeout: float=12)`  
**Kind:** Python  
**Work:** Provide the internal `call with timeout` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `cached_external` — line 236

**Signature:** `cached_external(db: Session, query: str)`  
**Kind:** Python  
**Work:** Implement `cached external` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `song_from_link` — line 274

**Signature:** `song_from_link(video_id: str)`  
**Kind:** Python  
**Work:** Implement `song from link` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/security.py`

Password hashing, sessions, CSRF, signed audio URLs, URL validation, and security-related helpers.

### `normalize_username` — line 39

**Signature:** `normalize_username(raw: str)`  
**Kind:** Python  
**Work:** Implement `normalize username` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `hash_password` — line 45

**Signature:** `hash_password(password: str, salt: str | None=None)`  
**Kind:** Python  
**Work:** Implement `hash password` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `verify_password` — line 52

**Signature:** `verify_password(password: str, stored: str)`  
**Kind:** Python  
**Work:** Implement `verify password` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `new_session_token` — line 64

**Signature:** `new_session_token()`  
**Kind:** Python  
**Work:** Implement `new session token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `audio_secret` — line 69

**Signature:** `audio_secret()`  
**Kind:** Python  
**Work:** Implement `audio secret` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `make_audio_token` — line 84

**Signature:** `make_audio_token(track_id: str, user_id: str)`  
**Kind:** Python  
**Work:** Implement `make audio token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `verify_audio_token` — line 92

**Signature:** `verify_audio_token(track_id: str, token: str)`  
**Kind:** Python  
**Work:** Implement `verify audio token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `parse_youtube_id` — line 115

**Signature:** `parse_youtube_id(raw: str)`  
**Kind:** Python  
**Work:** Return a video id, or None when the input is not a YouTube id or URL. Private hosts, other sites, and credentialed URLs are rejected so a download cannot be aimed at an internal address.

### `watch_url` — line 154

**Signature:** `watch_url(video_id: str)`  
**Kind:** Python  
**Work:** Implement `watch url` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `allowed_image_url` — line 161

**Signature:** `allowed_image_url(raw: str | None)`  
**Kind:** Python  
**Work:** Implement `allowed image url` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `safe_file_name` — line 176

**Signature:** `safe_file_name(name: str)`  
**Kind:** Python  
**Work:** Implement `safe file name` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `artist_key` — line 185

**Signature:** `artist_key(name: str)`  
**Kind:** Python  
**Work:** Implement `artist key` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/storage_scan.py`

Filesystem scan and reconciliation for audio/artwork storage.

### `run_scan` — line 12

**Signature:** `run_scan(key, stop)`  
**Kind:** Python  
**Work:** Implement `run scan` for audio and artwork storage reconciliation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `scan_loop` — line 51

**Signature:** `scan_loop(stop)`  
**Kind:** Python  
**Work:** Implement `scan loop` for audio and artwork storage reconciliation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/subscription_api.py`

Subscription and membership endpoints for requests, approvals, grants, revocations, notifications, and history.

### `account_fields` — line 18

**Signature:** `account_fields(payload)`  
**Kind:** Python  
**Work:** Handle the `account fields` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `status` — line 39

**Signature:** `status(user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `status` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `request_subscription` — line 47

**Signature:** `request_subscription(user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `request subscription` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `history` — line 52

**Signature:** `history(db, user_id, offset, limit, private=False)`  
**Kind:** Python  
**Work:** Handle the `history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `own_history` — line 62

**Signature:** `own_history(offset: int=Query(0, ge=0), limit: int=Query(30, ge=1, le=100), user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `own history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `read_notice` — line 67

**Signature:** `read_notice(notice_id: str, user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `read notice` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `account` — line 75

**Signature:** `account(user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `account` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `edit_account` — line 81

**Signature:** `edit_account(payload: dict, user=Depends(require_user), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `edit account` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `subscribers` — line 91

**Signature:** `subscribers(q: str=Query('', max_length=200), status: str='', sort: str='registered', direction: str='desc', offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=100), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `subscribers` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `subscriber` — line 107

**Signature:** `subscriber(user_id: str, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `subscriber` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `subscriber_history` — line 114

**Signature:** `subscriber_history(user_id: str, offset: int=Query(0, ge=0), limit: int=Query(30, ge=1, le=100), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `subscriber history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `bulk_grant` — line 121

**Signature:** `bulk_grant(payload: dict, actor=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `bulk grant` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `bulk_revoke` — line 126

**Signature:** `bulk_revoke(payload: dict, actor=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `bulk revoke` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `bulk` — line 130

**Signature:** `bulk(db, actor, action, payload)`  
**Kind:** Python  
**Work:** Handle the `bulk` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `action` — line 148

**Signature:** `action(user_id: str, action: str, payload: dict=Body(default_factory=dict), actor=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `update` — line 155

**Signature:** `update(user_id: str, payload: dict, actor=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `update` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `requests` — line 161

**Signature:** `requests(status: str='pending', offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=100), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `requests` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `settings` — line 171

**Signature:** `settings(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `settings_update` — line 178

**Signature:** `settings_update(payload: dict, actor=Depends(require_admin), db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `settings update` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `enrich_notification` — line 185

**Signature:** `enrich_notification(db, item)`  
**Kind:** Python  
**Work:** Handle the `enrich notification` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `summary` — line 196

**Signature:** `summary(db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `summary` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `read_admin_notice` — line 202

**Signature:** `read_admin_notice(notification_id: str, db=Depends(get_db))`  
**Kind:** Python  
**Work:** Handle the `read admin notice` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/subscription_models.py`

SQLAlchemy models for memberships, requests, notifications, and membership history.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `backend/app/subscriptions.py`

Membership business rules, state transitions, limits, expiration, and notification behavior.

### `now` — line 19

**Signature:** `now()`  
**Kind:** Python  
**Work:** Returns a computed result; uses time.

### `effective_status` — line 20

**Signature:** `effective_status(row, at=None)`  
**Kind:** Python  
**Work:** Implement `effective status` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `has_access` — line 27

**Signature:** `has_access(db, user)`  
**Kind:** Python  
**Work:** Implement `has access` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `require_access` — line 32

**Signature:** `require_access(db, user)`  
**Kind:** Python  
**Work:** Implement `require access` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `ensure` — line 37

**Signature:** `ensure(db, user_id)`  
**Kind:** Python  
**Work:** Implement `ensure` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `record` — line 45

**Signature:** `record(db, row, action, actor=None, reason='', private_note='')`  
**Kind:** Python  
**Work:** Implement `record` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `notify` — line 53

**Signature:** `notify(db, user_id, message)`  
**Kind:** Python  
**Work:** Implement `notify` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `migrate_existing` — line 57

**Signature:** `migrate_existing(db)`  
**Kind:** Python  
**Work:** Implement `migrate existing` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `request_policy` — line 75

**Signature:** `request_policy(db, row)`  
**Kind:** Python  
**Work:** Implement `request policy` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `public_payload` — line 90

**Signature:** `public_payload(db, user)`  
**Kind:** Python  
**Work:** Implement `public payload` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `request_subscription` — line 103

**Signature:** `request_subscription(db, user)`  
**Kind:** Python  
**Work:** Implement `request subscription` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `resolve_request` — line 120

**Signature:** `resolve_request(db, row, actor, status, reason='')`  
**Kind:** Python  
**Work:** Implement `resolve request` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `target` — line 128

**Signature:** `target(db, user_id)`  
**Kind:** Python  
**Work:** Implement `target` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `text_field` — line 135

**Signature:** `text_field(payload, key, maximum=2000)`  
**Kind:** Python  
**Work:** Implement `text field` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `expiration` — line 141

**Signature:** `expiration(db, payload, base=None)`  
**Kind:** Python  
**Work:** Implement `expiration` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `enforce_capacity` — line 154

**Signature:** `enforce_capacity(db, row)`  
**Kind:** Python  
**Work:** Implement `enforce capacity` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `transition` — line 161

**Signature:** `transition(db, actor, user_id, action, payload)`  
**Kind:** Python  
**Work:** Implement `transition` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `expire_due` — line 216

**Signature:** `expire_due(db)`  
**Kind:** Python  
**Work:** Implement `expire due` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `status_expression` — line 227

**Signature:** `status_expression()`  
**Kind:** Python  
**Work:** Implement `status expression` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `admin_payload` — line 231

**Signature:** `admin_payload(user, row)`  
**Kind:** Python  
**Work:** Implement `admin payload` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/totp.py`

Time-based one-time-password enrollment, verification, and replay protection.

### `new_secret` — line 9

**Signature:** `new_secret()`  
**Kind:** Python  
**Work:** Implement `new secret` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `code_at` — line 13

**Signature:** `code_at(secret, step)`  
**Kind:** Python  
**Work:** Implement `code at` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `verify` — line 21

**Signature:** `verify(secret, code, last_step=-1, now=None)`  
**Kind:** Python  
**Work:** Implement `verify` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/updates.py`

Application update/revision checks and update-notification support.

### `frontend_revision` — line 22

**Signature:** `frontend_revision()`  
**Kind:** Python  
**Work:** Implement `frontend revision` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `vapid_public_key` — line 32

**Signature:** `vapid_public_key()`  
**Kind:** Python  
**Work:** Implement `vapid public key` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_vapid` — line 41

**Signature:** `_vapid()`  
**Kind:** Python  
**Work:** Provide the internal `vapid` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `send_update_pushes` — line 59

**Signature:** `send_update_pushes()`  
**Kind:** Python  
**Work:** Implement `send update pushes` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_drop` — line 92

**Signature:** `_drop(endpoint: str)`  
**Kind:** Python  
**Work:** Provide the internal `drop` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `watch_updates` — line 100

**Signature:** `watch_updates(stop: threading.Event)`  
**Kind:** Python  
**Work:** Implement `watch updates` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/worker.py`

Background download/conversion worker coordination, claiming, retries, progress, and recovery.

### `recover_stale` — line 28

**Signature:** `recover_stale()`  
**Kind:** Python  
**Work:** Requeue downloads that died mid-flight. Active jobs heartbeat while running.

### `claim_job` — line 64

**Signature:** `claim_job()`  
**Kind:** Python  
**Work:** Implement `claim job` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `setting` — line 71

**Signature:** `setting(key)`  
**Kind:** Python  
**Work:** Implement `setting` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_touch` — line 100

**Signature:** `_touch(job_id: str, **fields)`  
**Kind:** Python  
**Work:** Provide the internal `touch` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_fail` — line 112

**Signature:** `_fail(job_id: str, message: str)`  
**Kind:** Python  
**Work:** Provide the internal `fail` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_rate_limit` — line 131

**Signature:** `_rate_limit(job_id: str, message: str)`  
**Kind:** Python  
**Work:** Provide the internal `rate limit` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_run` — line 156

**Signature:** `_run(job_id: str)`  
**Kind:** Python  
**Work:** Provide the internal `run` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `on_progress` — line 171

**Signature:** `on_progress(pct: int, speed: float=0, eta: float=0)`  
**Kind:** Python  
**Work:** Implement `on progress` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `is_cancelled` — line 183

**Signature:** `is_cancelled()`  
**Kind:** Python  
**Work:** Implement `is cancelled` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `process_next` — line 275

**Signature:** `process_next()`  
**Kind:** Python  
**Work:** Implement `process next` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `worker_loop` — line 292

**Signature:** `worker_loop(stop: threading.Event)`  
**Kind:** Python  
**Work:** Implement `worker loop` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `run_claimed` — line 304

**Signature:** `run_claimed(key)`  
**Kind:** Python  
**Work:** Implement `run claimed` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/worker_health.py`

Worker heartbeat persistence and health/status reporting.

### `heartbeat` — line 10

**Signature:** `heartbeat(state='running')`  
**Kind:** Python  
**Work:** Implement `heartbeat` for worker health reporting. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `status` — line 21

**Signature:** `status(db)`  
**Kind:** Python  
**Work:** Implement `status` for worker health reporting. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/app/youtube.py`

yt-dlp acquisition and metadata/artwork handling for YouTube targets.

### `_ffmpeg` — line 44

**Signature:** `_ffmpeg()`  
**Kind:** Python  
**Work:** Provide the internal `ffmpeg` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_run_ffmpeg` — line 49

**Signature:** `_run_ffmpeg(cmd: list[str], dest: Path)`  
**Kind:** Python  
**Work:** Provide the internal `run ffmpeg` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `remux_progressive` — line 65

**Signature:** `remux_progressive(source: Path, dest: Path)`  
**Kind:** Python  
**Work:** Implement `remux progressive` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `transcode_mp3` — line 80

**Signature:** `transcode_mp3(source: Path, dest: Path)`  
**Kind:** Python  
**Work:** Implement `transcode mp3` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_public_message` — line 94

**Signature:** `_public_message(error: Exception)`  
**Kind:** Python  
**Work:** Provide the internal `public message` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_is_rate_limit` — line 101

**Signature:** `_is_rate_limit(error: Exception)`  
**Kind:** Python  
**Work:** Provide the internal `is rate limit` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_caused_by_cancel` — line 107

**Signature:** `_caused_by_cancel(error: BaseException | None)`  
**Kind:** Python  
**Work:** Provide the internal `caused by cancel` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_move_into_place` — line 119

**Signature:** `_move_into_place(source: Path, dest: Path)`  
**Kind:** Python  
**Work:** Provide the internal `move into place` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `normalize_audio` — line 128

**Signature:** `normalize_audio(source: Path, dest_dir: Path, key: str)`  
**Kind:** Python  
**Work:** Implement `normalize audio` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `_normalize_audio` — line 135

**Signature:** `_normalize_audio(source: Path, dest_dir: Path, key: str)`  
**Kind:** Python  
**Work:** Produce a browser-friendly file and return its path and MIME type.

### `acquire` — line 176

**Signature:** `acquire(video_id: str, directory: Path, on_progress, is_cancelled)`  
**Kind:** Python  
**Work:** Implement `acquire` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `hook` — line 193

**Signature:** `hook(event: dict)`  
**Kind:** Python  
**Work:** Implement `hook` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `save_thumbnail` — line 286

**Signature:** `save_thumbnail(track_id: str, url: str)`  
**Kind:** Python  
**Work:** Store artwork locally. Returns the file name, or '' when it cannot be saved.

## `backend/restore.py`

Source module containing application, test, or deployment behavior.

### `restore` — line 10

**Signature:** `restore(backup_id, confirmation)`  
**Kind:** Python  
**Work:** Implement `restore` for Muify startup and operational behavior. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

### `main` — line 31

**Signature:** `main()`  
**Kind:** Python  
**Work:** Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/subscription_migrate.py`

Source module containing application, test, or deployment behavior.

### `main` — line 8

**Signature:** `main()`  
**Kind:** Python  
**Work:** Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `backend/worker.py`

Background download/conversion worker coordination, claiming, retries, progress, and recovery.

### `main` — line 14

**Signature:** `main()`  
**Kind:** Python  
**Work:** Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.

## `frontend/src/App.tsx`

Source module containing application, test, or deployment behavior.

### `App` — line 43

**Signature:** `App()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useEffect, boot.

### `if` — line 51

**Signature:** `if(!booted)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `Routed` — line 65

**Signature:** `Routed()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useLocation, useSession, musicAccess.

### `RequireAuth` — line 116

**Signature:** `RequireAuth()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession.

### `RequirePremium` — line 124

**Signature:** `RequirePremium()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, musicAccess.

### `persistentAudio` — line 132

**Signature:** `persistentAudio()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getElementById, createElement, setAttribute.

### `AudioEngine` — line 149

**Signature:** `AudioEngine()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes usePlayer, useEffect, bind, persistentAudio.

## `frontend/src/api.ts`

Typed-ish browser API client and normalized API errors.

### `constructor` — line 3

**Signature:** `constructor(message: string, status: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes super.

### `catch` — line 21

**Signature:** `catch(error)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes ApiError, text, parse, dispatchEvent, Event.

### `if` — line 29

**Signature:** `if(!response.ok)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes ApiError.

## `frontend/src/cache.ts`

Client query cache, invalidation, prefetching, and deduplicated requests.

### `cacheKey` — line 23

**Signature:** `cacheKey(userId: string, path: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes alive, Boolean, now.

### `alive` — line 28

**Signature:** `alive(row: Row | undefined)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Boolean, now, isFresh.

### `isFresh` — line 33

**Signature:** `isFresh(row: Row | undefined, stale: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Boolean, now, hydrateLocal, getItem.

### `hydrateLocal` — line 38

**Signature:** `hydrateLocal()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getItem, parse, now, entries, set.

### `persistSoon` — line 55

**Signature:** `persistSoon()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes queueMicrotask.

### `for` — line 65

**Signature:** `for(const [key, row] of entries)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes alive, delete, stringify.

### `persistIdb` — line 98

**Signature:** `persistIdb()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes openDb, transaction, objectStore, clear.

### `for` — line 105

**Signature:** `for(const [key, row] of memory)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes alive, put, resolve, reject, close.

### `hydrateIdb` — line 118

**Signature:** `hydrateIdb()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes openDb, transaction, objectStore, openCursor.

### `if` — line 195

**Signature:** `if(!pending)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes then, set, now, persistSoon, get, forEach.

### `prefetch` — line 210

**Signature:** `prefetch(userId: string, paths: string[])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes query, subscribe, cacheKey, get.

### `if` — line 218

**Signature:** `if(!bucket)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Set, set, add, delete.

### `return` — line 223

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes delete, invalidate, userIdGetter.

### `invalidate` — line 227

**Signature:** `invalidate(paths: string[])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes userIdGetter, Set, filter, endsWith, map.

### `dropAccount` — line 248

**Signature:** `dropAccount(userId: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes keys, startsWith, delete, persistSoon.

### `if` — line 257

**Signature:** `if(typeof window !== 'undefined')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes addEventListener, userIdGetter, keys, startsWith.

## `frontend/src/components/PlayerBar.tsx`

Source module containing application, test, or deployment behavior.

### `SeekBar` — line 8

**Signature:** `SeekBar({ currentTime, duration, ranges }: { currentTime: number; duration: number; ranges: BufferRange[] })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes min, max, map, ratio.

### `PlayerBar` — line 33

**Signature:** `PlayerBar()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes usePlayer.

### `MiniPlayer` — line 88

**Signature:** `MiniPlayer({ count = 0, docked = false }: { count?: number; docked?: boolean })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes usePlayer.

## `frontend/src/components/Premium.tsx`

Source module containing application, test, or deployment behavior.

### `PremiumBadge` — line 11

**Signature:** `PremiumBadge({ user, className = '' }: { user?: User | null; className?: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, premiumMember, MembershipInfo.

### `MembershipInfo` — line 17

**Signature:** `MembershipInfo()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, membershipLabel, membershipDate, SubscriptionMonitor.

### `SubscriptionMonitor` — line 24

**Signature:** `SubscriptionMonitor()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useState, useEffect, getState, stopForAccess.

### `if` — line 28

**Signature:** `if(!user?.id)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState, stopForAccess, musicAccess, async, clearTimeout.

### `if` — line 43

**Signature:** `if(!navigator.onLine || document.hidden || inFlight)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setTimeout, refresh, getState.

### `catch` — line 57

**Signature:** `catch(error)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState, boot, setTimeout, refresh, min.

### `return` — line 77

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearTimeout, removeEventListener, useEffect, setTimeout, setMessage, SubscriptionPage.

### `if` — line 79

**Signature:** `if(message)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setTimeout, setMessage, clearTimeout, SubscriptionPage, useSession, useState.

### `SubscriptionPage` — line 83

**Signature:** `SubscriptionPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useState, async.

### `catch` — line 93

**Signature:** `catch(e)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setError, setBusy, useEffect, refresh, musicAccess.

### `catch` — line 109

**Signature:** `catch(e)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setError, setBusy, map, String, membershipLabel, membershipDate.

### `AccountPage` — line 114

**Signature:** `AccountPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useState, musicAccess, preventDefault, setBusy, setMessage.

### `readSafeInsets` — line 123

**Signature:** `readSafeInsets()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes createElement, env, appendChild, getComputedStyle, parseFloat, isFinite.

### `ProfileMenu` — line 142

**Signature:** `ProfileMenu()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useLocation, useState.

### `return` — line 189

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeEventListener.

## `frontend/src/components/Shell.tsx`

Source module containing application, test, or deployment behavior.

### `Shell` — line 38

**Signature:** `Shell()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useLocation, useNavigate, useSession.

### `openSearch` — line 68

**Signature:** `openSearch(value = '')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes navigate, searchHref, closeSearch.

### `closeSearch` — line 74

**Signature:** `closeSearch()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes navigate, useEffect.

### `return` — line 86

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeEventListener, useEffect.

### `if` — line 96

**Signature:** `if(event.code === 'Space')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes preventDefault, getState, toggle, addEventListener, removeEventListener.

### `return` — line 102

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeEventListener, useEffect, then.

### `return` — line 118

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearInterval, useLayoutEffect.

### `if` — line 132

**Signature:** `if(node)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `return` — line 155

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeEventListener.

### `return` — line 173

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes set, removeEventListener, useEffect.

### `if` — line 194

**Signature:** `if(idle == null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setTimeout, clearTimeout, cancelIdleCallback.

### `return` — line 196

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearTimeout, cancelIdleCallback.

### `return` — line 198

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes cancelIdleCallback.

### `BottomNav` — line 351

**Signature:** `BottomNav({ count }: { count: number })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/components/UpdateBar.tsx`

Source module containing application, test, or deployment behavior.

### `launchUrl` — line 10

**Signature:** `launchUrl()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes URL, set, showNotice.

### `showNotice` — line 16

**Signature:** `showNotice(revision: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getItem, setItem, showNotification.

### `keyBytes` — line 30

**Signature:** `keyBytes(value: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes repeat, atob, replace, from, charCodeAt, subscribe.

### `subscribe` — line 36

**Signature:** `subscribe()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getSubscription, subscribe, keyBytes.

### `UpdateBar` — line 48

**Signature:** `UpdateBar()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useState, useEffect, pageRevision.

### `return` — line 93

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes close, clearTimeout, clearInterval, removeEventListener.

### `if` — line 104

**Signature:** `if(Notification.permission === 'granted')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setItem, setAsk, subscribe, shouldAskForUpdateNotices.

### `allow` — line 113

**Signature:** `allow()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes requestPermission, setItem, setAsk, subscribe.

### `if` — line 120

**Signature:** `if(ready)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes max, env.

## `frontend/src/components/music.tsx`

Source module containing application, test, or deployment behavior.

### `Mark` — line 9

**Signature:** `Mark({ className = 'h-9 w-9' }: { className?: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes map.

### `if` — line 31

**Signature:** `if(!src || failed)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes gradient, swatch, slice, toUpperCase.

### `ensureId` — line 89

**Signature:** `ensureId()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes stringify.

### `Empty` — line 163

**Signature:** `Empty({ title, body, action }: { title: string; body: string; action?: ReactNode })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/format.ts`

Display formatting helpers for durations, sizes, dates, and labels.

### `while` — line 22

**Signature:** `while(size >= 1024 && unit < BYTE_UNITS.length - 1)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isInteger, toFixed, replace.

## `frontend/src/main.tsx`

Source module containing application, test, or deployment behavior.

### `while` — line 21

**Signature:** `while(node && node !== document.body)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getComputedStyle, test.

### `if` — line 24

**Signature:** `if(scrolls)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes preventDefault.

### `if` — line 41

**Signature:** `if(import.meta.env.PROD && 'serviceWorker' in navigator)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes addEventListener, register.

## `frontend/src/nav.ts`

Navigation URL and mobile keyboard/layout helpers.

### `isKeptPath` — line 2

**Signature:** `isKeptPath(pathname: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes searchHref, trim, encodeURIComponent.

### `searchHref` — line 7

**Signature:** `searchHref(query = '')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes trim, encodeURIComponent, pageQueries.

### `pageQueries` — line 13

**Signature:** `pageQueries(pathname: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `keyboardOpen` — line 24

**Signature:** `keyboardOpen(visibleHeight: number, restHeight: number, focused = true, min = KEYBOARD_MIN)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/notifyChoice.ts`

Source module containing application, test, or deployment behavior.

### `shouldAskForUpdateNotices` — line 2

**Signature:** `shouldAskForUpdateNotices(permission: string, choice: string | null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/offline.ts`

Device-side track persistence and local audio URL management.

### `write` — line 22

**Signature:** `write(tracks: SavedTrack[])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setItem, stringify.

### `isSavedOnDevice` — line 30

**Signature:** `isSavedOnDevice(trackId: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes savedTracks, some, saveOnDevice.

### `if` — line 42

**Signature:** `if(source)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes fetch, Error, blob, open, put, Request.

## `frontend/src/pages/Admin.tsx`

Source module containing application, test, or deployment behavior.

### `catch` — line 32

**Signature:** `catch(e)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setError, setBusy, useEffect, setData, refresh, setInterval.

### `AdminPage` — line 39

**Signature:** `AdminPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useAdminNotificationCounts, useParams, useState.

### `catch` — line 51

**Signature:** `catch(e)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setMessage, setWorking, setConfirmation, useEffect, setTimeout, clearTimeout.

### `if` — line 55

**Signature:** `if(message)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setTimeout, setMessage, clearTimeout, indexOf, setDrawer.

### `ErrorState` — line 97

**Signature:** `ErrorState({ error }: { error: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Loading, Panel, Overview, toLocaleTimeString, refresh.

### `Loading` — line 98

**Signature:** `Loading()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Panel, Overview, toLocaleTimeString, refresh, map, label.

### `Panel` — line 99

**Signature:** `Panel({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Overview, toLocaleTimeString, refresh, map, label, includes.

### `Overview` — line 100

**Signature:** `Overview({ healthOnly }: { healthOnly: boolean })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes toLocaleTimeString, refresh, map, label, includes, formatBytes.

### `Chart` — line 111

**Signature:** `Chart({ values, labels, suffix = '' }: { values: number[]; labels: string[]; suffix?: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes max, map, toLocaleString, ceil, slice, Analytics.

### `Analytics` — line 116

**Signature:** `Analytics({ compact }: { compact: boolean })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, Date, getTime, setDays, Number, map.

### `Settings` — line 127

**Signature:** `Settings({ group, diagnostics, run, confirm, revision, superUser }: Context & { group?: string; diagnostics?: boolean })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, refresh, map, preventDefault, async, api.

### `Imports` — line 133

**Signature:** `Imports({ run }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, preventDefault, run, async, api, stringify.

### `Library` — line 138

**Signature:** `Library({ run, confirm, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, useEffect, setTimeout, setSearch, setOffset, clearTimeout.

### `Records` — line 152

**Signature:** `Records({ section, run, confirm, revision, superUser }: Context & { section: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState.

### `Invitations` — line 179

**Signature:** `Invitations({ run, confirm, revision, superUser }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, refresh, map, str, date, Number.

### `Catalog` — line 184

**Signature:** `Catalog({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, refresh, map, label, str, setEditing.

### `StorageActions` — line 190

**Signature:** `StorageActions({ run, confirm }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, map, confirm, async, stringify, setResult.

### `Storage` — line 194

**Signature:** `Storage(ctx: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes map, label, formatBytes, str, TwoFactor, useState.

### `TwoFactor` — line 199

**Signature:** `TwoFactor({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, useEffect, refresh, async, stringify.

### `AudioScan` — line 213

**Signature:** `AudioScan({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, refresh, run, api, map, str.

## `frontend/src/pages/Auth.tsx`

Source module containing application, test, or deployment behavior.

### `Welcome` — line 9

**Signature:** `Welcome()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession.

### `Auth` — line 26

**Signature:** `Auth({ mode }: { mode: 'login' | 'signup' })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useNavigate, useSession, useState.

### `submit` — line 40

**Signature:** `submit(event: FormEvent)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes preventDefault, setBusy, setError.

### `catch` — line 53

**Signature:** `catch(reason)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setError, setBusy.

## `frontend/src/pages/Downloads.tsx`

Source module containing application, test, or deployment behavior.

### `DownloadsPage` — line 17

**Signature:** `DownloadsPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useLocation, useState, savedTracks.

### `refresh` — line 26

**Signature:** `refresh()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setJobs, filter, setDevice, savedTracks, setWorkerMessage, setError.

### `return` — line 47

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearInterval, filter.

### `label` — line 129

**Signature:** `label(status: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes slice, toUpperCase.

## `frontend/src/pages/Home.tsx`

Source module containing application, test, or deployment behavior.

### `Home` — line 9

**Signature:** `Home()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `if` — line 13

**Signature:** `if(!data.hero)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `Stat` — line 100

**Signature:** `Stat({ label, value }: { label: string; value: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/pages/Library.tsx`

Source module containing application, test, or deployment behavior.

### `LibraryPage` — line 7

**Signature:** `LibraryPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState.

### `for` — line 79

**Signature:** `for(const track of tracks)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes key, set, get, entries, sort, localeCompare.

### `FavouritesPage` — line 86

**Signature:** `FavouritesPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/pages/More.tsx`

Source module containing application, test, or deployment behavior.

### `AlbumPage` — line 18

**Signature:** `AlbumPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useParams, encodeURIComponent.

### `ArtistPage` — line 34

**Signature:** `ArtistPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useParams, encodeURIComponent, useEffect, setFollowing.

### `PlaylistPage` — line 86

**Signature:** `PlaylistPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useParams.

### `close` — line 156

**Signature:** `close()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getBoundingClientRect, animate, then, navigate.

### `settle` — line 187

**Signature:** `settle(offset: number, velocity: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getBoundingClientRect, animate, then, navigate.

### `if` — line 188

**Signature:** `if(offset > 120 || velocity > 850)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getBoundingClientRect, animate, then, navigate.

### `begin` — line 201

**Signature:** `begin(clientY: number, target: EventTarget | null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes now.

### `move` — line 215

**Signature:** `move(clientY: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes now.

### `if` — line 224

**Signature:** `if(state.mode === 'idle')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes abs, set, max.

### `end` — line 235

**Signature:** `end()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes get.

### `return` — line 289

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeEventListener.

### `NowPlaying` — line 329

**Signature:** `NowPlaying()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes usePlayer.

### `QueuePage` — line 478

**Signature:** `QueuePage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes usePlayer, map.

### `StatsPage` — line 497

**Signature:** `StatsPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `Tile` — line 525

**Signature:** `Tile({ label, value }: { label: string; value: string })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `SettingsPage` — line 534

**Signature:** `SettingsPage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useState.

### `save` — line 551

**Signature:** `save(event: FormEvent)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes preventDefault, stringify, setUser.

### `if` — line 557

**Signature:** `if(data.user)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setUser, remember, invalidate, setMessage, checkUpdate.

### `checkUpdate` — line 564

**Signature:** `checkUpdate()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setChecking, setUpdateNote.

### `catch` — line 571

**Signature:** `catch(reason)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setUpdateNote, setChecking, save.

### `ProfilePage` — line 617

**Signature:** `ProfilePage()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSession, useNavigate, useState.

## `frontend/src/pages/Search.tsx`

Source module containing application, test, or deployment behavior.

### `looksLikeVideoLink` — line 21

**Signature:** `looksLikeVideoLink(value: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes test, trim, SearchPage, useLocation, useSearchParams, useNavigate.

### `return` — line 94

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes abort, clearTimeout, playLink.

### `playLink` — line 101

**Signature:** `playLink(event: FormEvent)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes preventDefault, trim, looksLikeVideoLink, setError, setAddingLink.

### `catch` — line 113

**Signature:** `catch(reason)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setError, setAddingLink.

### `Explore` — line 206

**Signature:** `Explore()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes map.

## `frontend/src/pages/Subscribers.tsx`

Source module containing application, test, or deployment behavior.

### `title` — line 13

**Signature:** `title(s: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes replace, toUpperCase, useState, useCallback, setRevision, useEffect.

### `if` — line 21

**Signature:** `if(alive)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setData, setError, fetchData, setInterval, addEventListener, clearInterval.

### `return` — line 26

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearInterval, removeEventListener, Avatar, slice, toUpperCase, Subscribers.

### `Avatar` — line 30

**Signature:** `Avatar({ member }: { member: Pick<Member, 'username' | 'avatar_url'> })`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes slice, toUpperCase, Subscribers, useSearchParams, useState, get.

### `Subscribers` — line 32

**Signature:** `Subscribers({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useSearchParams, useState, get.

### `if` — line 62

**Signature:** `if(duration === 'custom')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isFinite, Date, getTime, Error, Number.

### `if` — line 69

**Signature:** `if(users.length > 1)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes api, stringify, map, fromEntries, setModal, setSelected.

### `for` — line 89

**Signature:** `for(const user of data.items)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes map, Boolean, setSelected, membershipDate, title, open.

### `SubscriptionSettings` — line 101

**Signature:** `SubscriptionSettings({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, refresh, preventDefault, run, async, api.

### `SubscriptionNotifications` — line 108

**Signature:** `SubscriptionNotifications({ run, revision }: Context)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useState, useEffect, refresh, run, async, api.

### `useAdminNotificationCounts` — line 119

**Signature:** `useAdminNotificationCounts()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes useEffect, addEventListener, removeEventListener.

## `frontend/src/player.ts`

Global audio-player state and playback controls.

### `errorName` — line 69

**Signature:** `errorName(error: unknown)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes String, interrupted, errorName.

### `interrupted` — line 74

**Signature:** `interrupted(error: unknown)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes errorName, armEndedSoon.

### `armEndedSoon` — line 80

**Signature:** `armEndedSoon()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes queueMicrotask.

### `for` — line 97

**Signature:** `for(let index = rest.length - 1; index > 0; index -= 1)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes floor, random.

### `if` — line 106

**Signature:** `if(!navigator.onLine)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes deviceAudioUrl, Error, getState.

### `for` — line 131

**Signature:** `for(let attempt = 0; attempt < 240; attempt += 1)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Error, Promise, setTimeout, find.

### `if` — line 147

**Signature:** `if(job?.status === 'failed' || job?.status === 'cancelled')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Error.

### `rememberPlay` — line 160

**Signature:** `rememberPlay(track: Track)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

### `sendProgress` — line 178

**Signature:** `sendProgress(_position: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes now, min.

### `absoluteUrl` — line 203

**Signature:** `absoluteUrl(url: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes URL, readRanges.

### `for` — line 212

**Signature:** `for(let index = 0; index < source.length; index += 1)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes start, end, isFinite, push.

### `clearSeek` — line 221

**Signature:** `clearSeek()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearTimeout.

### `if` — line 225

**Signature:** `if(seekTimer)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearTimeout, releaseSource.

### `releaseSource` — line 232

**Signature:** `releaseSource(element: HTMLAudioElement)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearSeek, pause, startsWith, revokeObjectURL, removeAttribute.

### `commitSource` — line 247

**Signature:** `commitSource(element: HTMLAudioElement, url: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes absoluteUrl, clearSeek, pause.

### `if` — line 249

**Signature:** `if(element.src === next)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes clearSeek, pause, startsWith, revokeObjectURL.

### `elementMatchesSelection` — line 260

**Signature:** `elementMatchesSelection(element: HTMLAudioElement)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState, absoluteUrl.

### `clampSeek` — line 269

**Signature:** `clampSeek(seconds: number, duration: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes min, max, artworkType, split, toLowerCase, endsWith.

### `artworkType` — line 274

**Signature:** `artworkType(url: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes split, toLowerCase, endsWith.

### `publishSession` — line 283

**Signature:** `publishSession(track: Track, playing: boolean, metadata = true, positionOverride: number | null = null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes URL, toString, map, artworkType.

### `if` — line 286

**Signature:** `if(metadata)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes URL, toString, map, artworkType, MediaMetadata.

### `bindMediaActions` — line 318

**Signature:** `bindMediaActions()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setActionHandler.

### `if` — line 330

**Signature:** `if(!element?.src || element.error)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes load, play, interrupted, noteInterruption.

### `retryPlayback` — line 350

**Signature:** `retryPlayback()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState.

### `if` — line 362

**Signature:** `if(ready)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes playNow, load, play, then, elementMatchesSelection, setState.

### `armResume` — line 378

**Signature:** `armResume()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes retryPlayback.

### `noteInterruption` — line 396

**Signature:** `noteInterruption()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setState, Boolean.

### `prime` — line 417

**Signature:** `prime(url: string)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes fetch.

### `prepareAhead` — line 427

**Signature:** `prepareAhead()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes now, then, getState.

### `if` — line 439

**Signature:** `if(track.status === 'ready' && track.streamUrl)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes prime.

### `playNow` — line 447

**Signature:** `playNow(index: number, auto = false)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState.

### `skipFailed` — line 485

**Signature:** `skipFailed(fromIndex: number)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState, max, upcomingIndex.

### `onEnded` — line 498

**Signature:** `onEnded()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isFinite, getState.

### `if` — line 507

**Signature:** `if(state.repeat === 'one')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes publishSession, play.

### `if` — line 527

**Signature:** `if(nextIndex == null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes publishSession, releaseSource, setState.

### `load` — line 539

**Signature:** `load(index: number, auto = false)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes getState, clearSeek.

### `if` — line 567

**Signature:** `if(restorePosition > 0)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isFinite, max, min, restore.

### `catch` — line 589

**Signature:** `catch(error)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes interrupted, noteInterruption, skipFailed.

### `playSong` — line 608

**Signature:** `playSong(tracks: Track[] | Track, start = 0)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isArray, filter, min, max, getState.

### `if` — line 672

**Signature:** `if(pendingSeek == null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes stamp, isFinite, get, clampSeek.

### `if` — line 748

**Signature:** `if(!audio.src)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes get, load, isFinite.

### `if` — line 785

**Signature:** `if(nextIndex == null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes publishSession, set, playNow, load.

### `if` — line 796

**Signature:** `if(audio && audio.currentTime > 3)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes sequenceOf, max, indexOf, load.

### `if` — line 857

**Signature:** `if(index === state.index)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes load, releaseSource, set.

### `if` — line 874

**Signature:** `if('mediaSession' in navigator)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes set.

## `frontend/src/premium.ts`

Premium/membership client state and access helpers.

### `if` — line 56

**Signature:** `if(top + height > viewBottom && input.triggerTop - gap - height >= viewTop)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes min, max, membershipDate.

### `membershipDate` — line 63

**Signature:** `membershipDate(value: number | null | undefined)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Date, toLocaleString, membershipLabel.

### `membershipLabel` — line 67

**Signature:** `membershipLabel(status: Subscription['status'] | undefined)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module.

## `frontend/src/session.ts`

Browser session persistence and authentication state helpers.

### `writeSession` — line 32

**Signature:** `writeSession(user: User, settings: Settings | null)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setItem, stringify, clearSession, removeItem.

### `clearSession` — line 37

**Signature:** `clearSession()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes removeItem, storedSession.

### `catch` — line 55

**Signature:** `catch(error)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes get, dropAccount, clearSession, set.

### `if` — line 56

**Signature:** `if(error instanceof ApiError && error.status === 401)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes get, dropAccount, clearSession, set.

## `frontend/src/types.ts`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `frontend/src/useCachedQuery.ts`

React hook adapter for the client query cache.

### `if` — line 16

**Signature:** `if(pathRef.current !== path)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setData, setError.

### `return` — line 38

**Signature:** `return()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes unsubscribe.

## `frontend/src/version.ts`

Source module containing application, test, or deployment behavior.

### `pageRevision` — line 2

**Signature:** `pageRevision()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes querySelector, getAttribute, match, reloadApp, reload.

### `reloadApp` — line 8

**Signature:** `reloadApp()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes reload.

## `frontend/src/vite-env.d.ts`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `frontend/tests/format.test.mjs`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `frontend/tests/nav.test.mjs`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `frontend/tests/player.test.mjs`

Source module containing application, test, or deployment behavior.

### `resolveId` — line 10

**Signature:** `resolveId(source, importer)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes includes, load, api, push, apiGate, invalidate.

### `load` — line 12

**Signature:** `load(id)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes api, push, apiGate, includes, invalidate, deviceAudioUrl.

### `api` — line 13

**Signature:** `api(path)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes push, apiGate, includes, invalidate, deviceAudioUrl, generate.

### `invalidate` — line 14

**Signature:** `invalidate()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes deviceAudioUrl, generate, close, Map.

### `deviceAudioUrl` — line 15

**Signature:** `deviceAudioUrl()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes generate, close, Map, get, set, delete.

### `src` — line 31

**Signature:** `src(v)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes URL, queueMicrotask, dispatchEvent, Event, src, currentTime.

### `src` — line 32

**Signature:** `src()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes currentTime, isFinite, Error, push, dispatchEvent, Event.

### `currentTime` — line 33

**Signature:** `currentTime()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes currentTime, isFinite, Error, push, dispatchEvent, Event.

### `currentTime` — line 34

**Signature:** `currentTime(v)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes isFinite, Error, push, dispatchEvent, Event, queueMicrotask.

### `play` — line 35

**Signature:** `play()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes reject, DOMException, Error.

### `if` — line 36

**Signature:** `if(this.failPlay)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes reject, DOMException, Error, dispatchEvent, Event.

### `pause` — line 47

**Signature:** `pause()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes dispatchEvent, Event, removeAttribute, load, Promise, setTimeout.

### `removeAttribute` — line 48

**Signature:** `removeAttribute(name)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes load, Promise, setTimeout, test, async, Media.

### `load` — line 49

**Signature:** `load()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Promise, setTimeout, test, async, Media, getState.

## `frontend/tests/premium.test.mjs`

Source module containing application, test, or deployment behavior.

### `resolveId` — line 15

**Signature:** `resolveId(source, importer)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes includes, load, api, Error, selector, async.

### `load` — line 17

**Signature:** `load(id)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes api, Error, selector, async, stopForAccess, generate.

### `api` — line 18

**Signature:** `api()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes Error, selector, async, stopForAccess, generate, close.

### `stopForAccess` — line 20

**Signature:** `stopForAccess()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes generate, close, import.

### `for` — line 52

**Signature:** `for(const status of ['inactive', 'pending', 'rejected', 'revoked', 'expired'])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes subscriber, equal, renderToStaticMarkup, createElement, test.

### `for` — line 60

**Signature:** `for(const status of ['inactive', 'pending', 'rejected', 'revoked', 'expired'])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes subscriber, renderToStaticMarkup, createElement, ok, includes, equal.

### `if` — line 67

**Signature:** `if(status === 'pending')`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes ok, includes, equal, test, subscriber.

## `frontend/tests/shell.test.mjs`

Source module containing application, test, or deployment behavior.

### `resolveId` — line 17

**Signature:** `resolveId(source, importer)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes endsWith, includes.

### `load` — line 25

**Signature:** `load(id)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes api, reject, Error, invalidate, prefetch, peek.

### `api` — line 26

**Signature:** `api()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes reject, Error, invalidate, prefetch, peek, fetchQuery.

### `invalidate` — line 27

**Signature:** `invalidate()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes prefetch, peek, fetchQuery, resolve, query, selector.

### `prefetch` — line 27

**Signature:** `prefetch()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes peek, fetchQuery, resolve, query, selector, async.

### `peek` — line 27

**Signature:** `peek()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes fetchQuery, resolve, query, selector, async, useCachedQuery.

### `fetchQuery` — line 27

**Signature:** `fetchQuery()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes resolve, query, selector, async, useCachedQuery, stringify.

### `query` — line 27

**Signature:** `query()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes resolve, selector, async, useCachedQuery, stringify, usePlayer.

### `useCachedQuery` — line 29

**Signature:** `useCachedQuery()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes stringify, usePlayer, selector, assign, toggle, playTracks.

### `usePlayer` — line 34

**Signature:** `usePlayer(selector)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes selector, assign, toggle, playTracks, previous, next.

### `toggle` — line 35

**Signature:** `toggle()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes playTracks, previous, next, seek, setVolume, toggleShuffle.

### `playTracks` — line 35

**Signature:** `playTracks()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes previous, next, seek, setVolume, toggleShuffle, cycleRepeat.

### `previous` — line 35

**Signature:** `previous()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes next, seek, setVolume, toggleShuffle, cycleRepeat, stopForAccess.

### `next` — line 35

**Signature:** `next()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes seek, setVolume, toggleShuffle, cycleRepeat, stopForAccess, generate.

### `seek` — line 35

**Signature:** `seek()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes setVolume, toggleShuffle, cycleRepeat, stopForAccess, generate, close.

### `setVolume` — line 35

**Signature:** `setVolume()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes toggleShuffle, cycleRepeat, stopForAccess, generate, close, import.

### `toggleShuffle` — line 35

**Signature:** `toggleShuffle()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes cycleRepeat, stopForAccess, generate, close, import, mkdtemp.

### `cycleRepeat` — line 35

**Signature:** `cycleRepeat()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes stopForAccess, generate, close, import, mkdtemp, fileURLToPath.

### `stopForAccess` — line 35

**Signature:** `stopForAccess()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes generate, close, import, mkdtemp, fileURLToPath, URL.

### `onClose` — line 74

**Signature:** `onClose()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes ok, includes, equal, renderToStaticMarkup, createElement.

## `frontend/tests/sw.test.mjs`

Source module containing application, test, or deployment behavior.

### `close` — line 27

**Signature:** `close()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes waitUntil, equal, fileURLToPath, URL.

### `waitUntil` — line 28

**Signature:** `waitUntil(promise)`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes equal, fileURLToPath, URL, rolldown.

### `for` — line 48

**Signature:** `for(const path of ['/api/subscription/status', '/api/subscription/history', '/api/admin/subscribers', '/api/stream/song?t=token', '/api/artwork/song'])`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes fetch, Request, respondWith, equal.

### `respondWith` — line 50

**Signature:** `respondWith()`  
**Kind:** TypeScript/React  
**Work:** Implements the component or utility behavior in this module; invokes equal.

## `scripts/activate-muify.sh`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `scripts/activate-premium.sh`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `scripts/generate_function_docs.py`

Source module containing application, test, or deployment behavior.

### `line_of` — line 59

**Signature:** `line_of(node: ast.AST)`  
**Kind:** Python  
**Work:** Returns a computed result; uses int, getattr.

### `py_signature` — line 63

**Signature:** `py_signature(node: ast.FunctionDef | ast.AsyncFunctionDef)`  
**Kind:** Python  
**Work:** Returns a computed result; uses unparse.

### `call_names` — line 70

**Signature:** `call_names(node: ast.AST)`  
**Kind:** Python  
**Work:** Returns a computed result; uses walk, isinstance, list, fromkeys, append.

### `py_summary` — line 82

**Signature:** `py_summary(node: ast.FunctionDef | ast.AsyncFunctionDef)`  
**Kind:** Python  
**Work:** Returns a computed result; uses get_docstring, call_names, any, join, append, capitalize, split, isinstance.

### `python_entries` — line 101

**Signature:** `python_entries(path: Path)`  
**Kind:** Python  
**Work:** Returns a computed result; uses walk, sorted, parse, isinstance, read_text, append, int, str.

### `ts_entries` — line 117

**Signature:** `ts_entries(path: Path)`  
**Kind:** Python  
**Work:** Returns a computed result; uses read_text, finditer, sorted, strip, findall, append, group, count.

### `files` — line 136

**Signature:** `files()`  
**Kind:** Python  
**Work:** Returns a computed result; uses sorted, exists, set, extend, rglob, is_file.

### `collect` — line 144

**Signature:** `collect()`  
**Kind:** Python  
**Work:** Returns a computed result; uses files, append, python_entries, ts_entries.

### `rel` — line 152

**Signature:** `rel(path: Path)`  
**Kind:** Python  
**Work:** Returns a computed result; uses as_posix, relative_to.

### `render_markdown` — line 156

**Signature:** `render_markdown(collected: list[tuple[Path, list[dict[str, str]]]])`  
**Kind:** Python  
**Work:** Returns a computed result; uses sum, join, len, get, rel.

### `roff_escape` — line 169

**Signature:** `roff_escape(value: str)`  
**Kind:** Python  
**Work:** Returns a computed result; uses replace, startswith.

### `render_roff` — line 174

**Signature:** `render_roff(markdown: str)`  
**Kind:** Python  
**Work:** Returns a computed result; uses splitlines, startswith, join, roff_escape, replace, split.

### `render_pdf` — line 192

**Signature:** `render_pdf(markdown: str)`  
**Kind:** Python  
**Work:** Create a simple searchable PDF using only the Python standard library.

### `add` — line 219

**Signature:** `add(value: str | bytes)`  
**Kind:** Python  
**Work:** Returns a computed result; uses append, len, isinstance, encode.

### `main` — line 251

**Signature:** `main()`  
**Kind:** Python  
**Work:** Uses collect, render_markdown, write_text, print, sum, len.

## `tests/conftest.py`

Source module containing application, test, or deployment behavior.

### `make_client` — line 8

**Signature:** `make_client(tmp_path, monkeypatch)`  
**Kind:** Python  
**Work:** Streams or yields values; returns a computed result; uses fixture, clear_settings, reset_db, update, items, testclient, str, setenv.

### `_make` — line 9

**Signature:** `_make(**extra: str)`  
**Kind:** Python  
**Work:** Returns a computed result; uses update, items, clear_settings, reset_db, testclient, str, setenv, create_app.

### `client` — line 40

**Signature:** `client(make_client)`  
**Kind:** Python  
**Work:** Streams or yields values; uses fixture, make_client.

### `disable_external_search` — line 46

**Signature:** `disable_external_search(monkeypatch)`  
**Kind:** Python  
**Work:** Uses fixture, setattr, runtimeerror.

### `offline` — line 47

**Signature:** `offline(_query: str)`  
**Kind:** Python  
**Work:** Uses runtimeerror.

## `tests/test_activation.py`

Source module containing application, test, or deployment behavior.

### `run_activation` — line 8

**Signature:** `run_activation(tmp_path, **flags)`  
**Kind:** Python  
**Work:** Returns a computed result; uses mkdir, copyfile, items, run, write_text, chmod, str, splitlines.

### `test_premium_activation_preflight_does_not_stop_service_when_bus_is_blocked` — line 36

**Signature:** `test_premium_activation_preflight_does_not_stop_service_when_bus_is_blocked(tmp_path)`  
**Kind:** Python  
**Work:** Uses run_activation.

### `test_premium_activation_orders_migration_build_start_and_verification` — line 42

**Signature:** `test_premium_activation_orders_migration_build_start_and_verification(tmp_path)`  
**Kind:** Python  
**Work:** Uses run_activation.

### `test_premium_activation_attempts_service_recovery_after_build_failure` — line 56

**Signature:** `test_premium_activation_attempts_service_recovery_after_build_failure(tmp_path)`  
**Kind:** Python  
**Work:** Uses run_activation.

### `test_premium_activation_does_not_apply_another_policy_after_failed_migration` — line 64

**Signature:** `test_premium_activation_does_not_apply_another_policy_after_failed_migration(tmp_path)`  
**Kind:** Python  
**Work:** Uses run_activation.

## `tests/test_admin.py`

Source module containing application, test, or deployment behavior.

### `promote` — line 8

**Signature:** `promote(client)`  
**Kind:** Python  
**Work:** Returns a computed result; uses signup, session_scope, scalar, select, json, get.

### `test_admin_auth_and_last_superadmin` — line 15

**Signature:** `test_admin_auth_and_last_superadmin(client)`  
**Kind:** Python  
**Work:** Uses signup, session_scope, scalar, get, patch, select, delete.

### `test_settings_validate_persist_reset_and_audit` — line 27

**Signature:** `test_settings_validate_persist_reset_and_audit(client)`  
**Kind:** Python  
**Work:** Uses promote, json, patch, next, get.

### `test_cross_site_rate_limits_and_invitations` — line 37

**Signature:** `test_cross_site_rate_limits_and_invitations(client)`  
**Kind:** Python  
**Work:** Uses promote, post, range, json, patch.

### `test_import_duplicate_metadata_delete_and_range_identity` — line 53

**Signature:** `test_import_duplicate_metadata_delete_and_range_identity(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, _fake_acquire, post, get, process_next, patch, json.

### `test_queue_concurrency_pause_cancel_retry_and_storage` — line 79

**Signature:** `test_queue_concurrency_pause_cancel_retry_and_storage(client)`  
**Kind:** Python  
**Work:** Uses promote, patch, claim_job, post.

### `test_stream_limits_user_quotas_and_maintenance` — line 94

**Signature:** `test_stream_limits_user_quotas_and_maintenance(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, _fake_acquire, patch, append, process_next, get, post, json.

### `test_backup_integrity_and_resource_hysteresis` — line 113

**Signature:** `test_backup_integrity_and_resource_hysteresis(client)`  
**Kind:** Python  
**Work:** Uses promote, post, run_backup, get, json, startswith, session_scope, protect.

### `test_session_revocation_does_not_expose_token` — line 135

**Signature:** `test_session_revocation_does_not_expose_token(client)`  
**Kind:** Python  
**Work:** Uses promote, json, delete, get.

### `test_totp_enrollment_replay_and_secret_redaction` — line 142

**Signature:** `test_totp_enrollment_replay_and_secret_redaction(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, time, post, code_at, setattr, json, int, str.

### `test_audio_token_revocation_and_hidden_tracks` — line 162

**Signature:** `test_audio_token_revocation_and_hidden_tracks(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, _fake_acquire, process_next, json, patch, get, delete, post.

### `test_individual_playlist_and_favourite_quotas` — line 173

**Signature:** `test_individual_playlist_and_favourite_quotas(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, _fake_acquire, patch, post, append, process_next, json.

### `test_restore_confirmation_and_running_process_guard` — line 188

**Signature:** `test_restore_confirmation_and_running_process_guard(client)`  
**Kind:** Python  
**Work:** Uses promote, run_backup, json, raises, restore, post, get_settings.

### `test_offline_restore_creates_recovery_snapshot` — line 200

**Signature:** `test_offline_restore_creates_recovery_snapshot(make_client)`  
**Kind:** Python  
**Work:** Uses restore, make_client, promote, run_backup, patch, is_file, verify_backup, json.

### `test_url_ports_and_crash_recovery` — line 216

**Signature:** `test_url_ports_and_crash_recovery(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses promote, _fake_acquire, process_next, session_scope, get, with_name, rename, recover_deletions.

### `test_chunk_pacer_is_applied_without_buffering` — line 233

**Signature:** `test_chunk_pacer_is_applied_without_buffering()`  
**Kind:** Python  
**Work:** Returns a computed result; performs asynchronous work; uses run, scenario, range, send, append, bandwidthmiddleware, time, get_running_loop.

### `scenario` — line 236

**Signature:** `async scenario()`  
**Kind:** Python  
**Work:** Returns a computed result; performs asynchronous work; uses range, send, append, bandwidthmiddleware, time, get_running_loop.

### `app` — line 238

**Signature:** `async app(scope, receive, send)`  
**Kind:** Python  
**Work:** Performs asynchronous work; uses range, send.

### `send` — line 243

**Signature:** `async send(message)`  
**Kind:** Python  
**Work:** Uses append, time, get_running_loop.

### `receive` — line 245

**Signature:** `async receive()`  
**Kind:** Python  
**Work:** Returns a computed result.

### `test_stored_session_hash_cannot_authenticate_as_cookie` — line 251

**Signature:** `test_stored_session_hash_cannot_authenticate_as_cookie(client)`  
**Kind:** Python  
**Work:** Uses promote, clear, set, session_scope, scalar, startswith, select, get.

## `tests/test_download_recovery.py`

Source module containing application, test, or deployment behavior.

### `test_worker_recovers_from_startup_and_claim_lock_errors` — line 13

**Signature:** `test_worker_recovers_from_startup_and_claim_lock_errors(client, monkeypatch)`  
**Kind:** Python  
**Work:** Returns a computed result; uses signup, _fake_acquire, post, event, setattr, thread, start, join.

### `recover` — line 22

**Signature:** `recover()`  
**Kind:** Python  
**Work:** Returns a computed result; uses old_recover, operationalerror.

### `claim` — line 26

**Signature:** `claim()`  
**Kind:** Python  
**Work:** Returns a computed result; uses old_claim, operationalerror.

### `run` — line 30

**Signature:** `run(key)`  
**Kind:** Python  
**Work:** Returns a computed result; uses old_run, set.

### `test_busy_search_cache_does_not_wait_or_poison_request` — line 46

**Signature:** `test_busy_search_cache_does_not_wait_or_poison_request(make_client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses make_client, setattr, connect, exec_driver_sql, session_scope, rollback, get, cached_external.

### `test_rate_limit_database_work_runs_off_event_loop` — line 70

**Signature:** `test_rate_limit_database_work_runs_off_event_loop(client, monkeypatch)`  
**Kind:** Python  
**Work:** Returns a computed result; performs asynchronous work; uses run, get_ident, setattr, append, asyncclient, asgitransport, get.

### `run` — line 73

**Signature:** `async run()`  
**Kind:** Python  
**Work:** Returns a computed result; performs asynchronous work; uses get_ident, setattr, append, asyncclient, asgitransport, get.

### `budget` — line 76

**Signature:** `budget(key)`  
**Kind:** Python  
**Work:** Returns a computed result; uses append, get_ident.

### `test_download_status_reports_missing_running_and_paused_worker` — line 87

**Signature:** `test_download_status_reports_missing_running_and_paused_worker(client)`  
**Kind:** Python  
**Work:** Uses signup, post, json, heartbeat, session_scope, set_values, get.

### `test_busy_rate_limiter_returns_actionable_retry_response` — line 103

**Signature:** `test_busy_rate_limiter_returns_actionable_retry_response(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses setattr, get, operationalerror, json.

### `busy` — line 105

**Signature:** `busy(key)`  
**Kind:** Python  
**Work:** Uses operationalerror.

## `tests/test_legacy.py`

Source module containing application, test, or deployment behavior.

No function definitions detected; this file contains declarations, configuration, markup, or shell commands.

## `tests/test_muify.py`

Source module containing application, test, or deployment behavior.

### `signup` — line 14

**Signature:** `signup(client, username='ada_lovelace', password='correct horse battery')`  
**Kind:** Python  
**Work:** Returns a computed result; uses post, json, session_scope, get, time.

### `test_youtube_ids_reject_private_targets` — line 30

**Signature:** `test_youtube_ids_reject_private_targets()`  
**Kind:** Python  
**Work:** Uses parse_youtube_id.

### `test_password_matches_existing_senak_hashes` — line 42

**Signature:** `test_password_matches_existing_senak_hashes()`  
**Kind:** Python  
**Work:** Uses hash_password, startswith, verify_password.

### `test_sign_in_stays_valid_without_an_age_limit` — line 50

**Signature:** `test_sign_in_stays_valid_without_an_age_limit(client)`  
**Kind:** Python  
**Work:** Uses signup, post, session_scope, scalar, select, time, get, int.

### `test_auth_and_private_routes` — line 66

**Signature:** `test_auth_and_private_routes(client)`  
**Kind:** Python  
**Work:** Uses signup, post, get, json.

### `test_unsafe_urls_do_not_enqueue` — line 80

**Signature:** `test_unsafe_urls_do_not_enqueue(client)`  
**Kind:** Python  
**Work:** Uses signup, post.

### `_fake_acquire` — line 92

**Signature:** `_fake_acquire(monkeypatch, payload=b'0123456789abcdef')`  
**Kind:** Python  
**Work:** Returns a computed result; uses setattr, on_progress, write_bytes, acquireresult.

### `fake` — line 93

**Signature:** `fake(video_id, directory, on_progress, is_cancelled)`  
**Kind:** Python  
**Work:** Returns a computed result; uses on_progress, write_bytes, acquireresult.

### `test_queue_is_unique_and_stream_supports_ranges` — line 110

**Signature:** `test_queue_is_unique_and_stream_supports_ranges(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses _fake_acquire, signup, post, json, process_next, get, startswith, head.

### `test_cancel_retry_and_rate_limit` — line 159

**Signature:** `test_cancel_retry_and_rate_limit(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses signup, post, delete, setattr, range, json, next, ratelimited.

### `limited` — line 169

**Signature:** `limited(video_id, directory, on_progress, is_cancelled)`  
**Kind:** Python  
**Work:** Uses ratelimited.

### `test_search_uses_the_local_library_and_cached_external_results` — line 184

**Signature:** `test_search_uses_the_local_library_and_cached_external_results(client, monkeypatch)`  
**Kind:** Python  
**Work:** Returns a computed result; uses _fake_acquire, signup, post, process_next, setattr, json, get.

### `external` — line 192

**Signature:** `external(query: str)`  
**Kind:** Python  
**Work:** Returns a computed result.

### `test_local_search_does_not_wait_for_the_catalogue` — line 231

**Signature:** `test_local_search_does_not_wait_for_the_catalogue(client)`  
**Kind:** Python  
**Work:** Uses signup, get, json.

### `test_overlapping_catalogue_searches_share_one_fetch` — line 240

**Signature:** `test_overlapping_catalogue_searches_share_one_fetch(client, monkeypatch)`  
**Kind:** Python  
**Work:** Returns a computed result; uses signup, setattr, append, sleep, thread, start, join, range.

### `external` — line 249

**Signature:** `external(query: str)`  
**Kind:** Python  
**Work:** Returns a computed result; uses append, sleep.

### `run` — line 257

**Signature:** `run()`  
**Kind:** Python  
**Work:** Uses session_scope, append, cached_external.

### `test_playlists_favourites_and_history` — line 273

**Signature:** `test_playlists_favourites_and_history(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses _fake_acquire, signup, post, process_next, delete, json, get.

### `test_legacy_library_is_imported_once` — line 298

**Signature:** `test_legacy_library_is_imported_once(tmp_path, monkeypatch)`  
**Kind:** Python  
**Work:** Uses mkdir, write_bytes, hash_password, setenv, clear_settings, reset_db, connect, execute.

### `test_low_disk_and_library_cap` — line 368

**Signature:** `test_low_disk_and_library_cap(make_client, monkeypatch, tmp_path)`  
**Kind:** Python  
**Work:** Uses _fake_acquire, make_client, signup, post, process_next, json, str, get.

### `test_stale_download_is_requeued` — line 396

**Signature:** `test_stale_download_is_requeued(client)`  
**Kind:** Python  
**Work:** Uses signup, time, session_scope, track, add, flush, recover_stale, get.

## `tests/test_subscriptions.py`

Source module containing application, test, or deployment behavior.

### `register` — line 13

**Signature:** `register(client, name='listener', email='')`  
**Kind:** Python  
**Work:** Returns a computed result; uses post, json.

### `admin_cookie` — line 18

**Signature:** `admin_cookie(client)`  
**Kind:** Python  
**Work:** Returns a computed result; uses register, dict, session_scope, get.

### `as_user` — line 23

**Signature:** `as_user(client, cookies)`  
**Kind:** Python  
**Work:** Uses clear, update.

### `test_registration_inactive_and_every_music_api_protected` — line 26

**Signature:** `test_registration_inactive_and_every_music_api_protected(client)`  
**Kind:** Python  
**Work:** Uses register, get, patch, post, json.

### `test_requests_persist_unique_notify_and_approval_unlocks_without_login` — line 43

**Signature:** `test_requests_persist_unique_notify_and_approval_unlocks_without_login(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, dict, post, as_user, json, next, get.

### `test_manual_lifetime_grant_without_request_and_pending_fulfillment` — line 74

**Signature:** `test_manual_lifetime_grant_without_request_and_pending_fulfillment(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, dict, post, as_user, json, session_scope, get.

### `test_bulk_grant_revoke_atomic_limits_notes_and_admin_immunity` — line 94

**Signature:** `test_bulk_grant_revoke_atomic_limits_notes_and_admin_immunity(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, as_user, register, range, post, json, patch, str.

### `test_revoke_restore_expiry_and_signed_audio_cannot_bypass` — line 115

**Signature:** `test_revoke_restore_expiry_and_signed_audio_cannot_bypass(client, monkeypatch)`  
**Kind:** Python  
**Work:** Uses _fake_acquire, admin_cookie, register, dict, as_user, process_next, post, get.

### `test_request_settings_cooldown_rejection_revocation_and_manual_bypass` — line 156

**Signature:** `test_request_settings_cooldown_rejection_revocation_and_manual_bypass(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, dict, post, as_user, patch, clear, json.

### `test_pagination_search_history_and_cross_user_isolation` — line 187

**Signature:** `test_pagination_search_history_and_cross_user_isolation(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, dict, as_user, json, get, post, patch.

### `test_stale_actions_and_concurrent_transitions_are_serialized` — line 205

**Signature:** `test_stale_actions_and_concurrent_transitions_are_serialized(client)`  
**Kind:** Python  
**Work:** Returns a computed result; uses admin_cookie, register, post, as_user, json, session_scope, scalar, threadpoolexecutor.

### `grant` — line 217

**Signature:** `grant(days)`  
**Kind:** Python  
**Work:** Returns a computed result; uses session_scope, transition, get.

### `test_existing_user_migration_policy_preserves_accounts` — line 232

**Signature:** `test_existing_user_migration_policy_preserves_accounts(make_client, tmp_path, policy, expected)`  
**Kind:** Python  
**Work:** Uses parametrize, list, connect, execute, make_client, register, glob, hash_password.

### `test_pending_requests_notifications_and_notes_survive_restart` — line 250

**Signature:** `test_pending_requests_notifications_and_notes_survive_restart(make_client)`  
**Kind:** Python  
**Work:** Uses make_client, admin_cookie, register, dict, as_user, client_notification_count, post, json.

### `client_notification_count` — line 263

**Signature:** `client_notification_count(client, user_id)`  
**Kind:** Python  
**Work:** Returns a computed result; uses len, json, get.

### `test_administrator_role_and_expiration_events` — line 266

**Signature:** `test_administrator_role_and_expiration_events(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, dict, as_user, json, any, session_scope, scalar.

### `test_grant_validation_limit_race_and_csrf` — line 290

**Signature:** `test_grant_validation_limit_race_and_csrf(client)`  
**Kind:** Python  
**Work:** Returns a computed result; uses admin_cookie, register, as_user, patch, threadpoolexecutor, list, sorted, post.

### `grant` — line 301

**Signature:** `grant(user_id)`  
**Kind:** Python  
**Work:** Returns a computed result; uses session_scope, transition, get.

### `test_concurrent_request_is_unique_and_creates_one_notification` — line 311

**Signature:** `test_concurrent_request_is_unique_and_creates_one_notification(client)`  
**Kind:** Python  
**Work:** Returns a computed result; uses register, threadpoolexecutor, list, sorted, session_scope, map, scalar, request_subscription.

### `request` — line 315

**Signature:** `request()`  
**Kind:** Python  
**Work:** Returns a computed result; uses session_scope, request_subscription, get.

### `test_pending_account_deletion_cascades_request_and_notification` — line 327

**Signature:** `test_pending_account_deletion_cascades_request_and_notification(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, post, as_user, delete, json, get.

### `test_admin_created_regular_account_is_inactive_and_can_be_granted_directly` — line 335

**Signature:** `test_admin_created_regular_account_is_inactive_and_can_be_granted_directly(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, post, json, session_scope, scalar, get, where, select_from.

### `test_extension_never_accidentally_shortens_membership` — line 347

**Signature:** `test_extension_never_accidentally_shortens_membership(client)`  
**Kind:** Python  
**Work:** Uses admin_cookie, register, as_user, json, approx, post, patch, get.

