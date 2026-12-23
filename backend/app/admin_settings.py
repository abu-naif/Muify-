"""Typed runtime settings, read within the service's current transaction."""
import json
import time
import uuid
from dataclasses import dataclass
from fastapi import HTTPException
from .admin_models import AdminSetting, AuditEvent

@dataclass(frozen=True)
class Spec:
    default: object
    group: str
    help: str
    minimum: int = 0
    maximum: int = 10**15
    choices: tuple = ()

def s(value, group, help, minimum=0, maximum=10**15, choices=()):
    """Implement `s` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return Spec(value, group, help, minimum, maximum, choices)

GIB = 1024**3
MAX_STORAGE_BYTES = 200 * GIB
SPECS = {}
def group(name, entries):
    """Implement `group` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    for key, args in entries.items():
        SPECS[key] = s(args[0], name, args[1], *args[2:])
group('Limits & Quotas', {
 'max_tracks': (1000, 'Maximum number of downloaded songs kept on the server. Default is 1000. Set 0 for unlimited.', 0, 10**15),
 'storage_bytes': (50*GIB, 'Maximum disk space for downloaded music in GB (up to 200 GB). Set 0 for unlimited.', 0, MAX_STORAGE_BYTES),
 'reserve_bytes': (10*GIB, 'Minimum free disk space reserved for the operating system in GB (up to 200 GB).', 0, MAX_STORAGE_BYTES),
 'song_bytes': (20*1024**2, 'Maximum file size per imported song in GB (up to 200 GB).', 1, MAX_STORAGE_BYTES),
 'temporary_bytes': (5*GIB, 'Maximum temporary download storage in GB (up to 200 GB).', 1, MAX_STORAGE_BYTES),
 'storage_warning': (80, 'Disk usage percentage that triggers a warning alert.', 1, 100),
 'storage_critical': (95, 'Disk usage percentage that pauses new downloads.', 1, 100),
 'cleanup_enabled': (True, 'Automatically remove inactive temporary folders older than 24 hours.'),
 'conversion_concurrency': (1, 'Maximum simultaneous audio conversion jobs.', 1, 4),
 'download_concurrency': (2, 'Maximum active downloads running at the same time.', 1, 8),
 'queue_limit': (50, 'Maximum total songs allowed in the download queue.', 1, 10000),
 'duration_seconds': (1800, 'Maximum length of an imported song in seconds (1800s = 30 min).', 1, 86400),
 'daily_imports': (10, 'Daily song imports per regular user. Set 0 for unlimited.'),
 'download_retries': (3, 'Maximum retry attempts for an interrupted download.', 1, 10),
 'download_timeout': (900, 'Maximum time allowed per download job in seconds.', 30, 7200),
 'download_rate': (0, 'Maximum download speed per job in GB/s (up to 200 GB/s). Set 0 for unlimited.', 0, MAX_STORAGE_BYTES),
 'max_users': (50, 'Maximum registered user accounts. Set 0 for unlimited.'),
 'registration_enabled': (True, 'Allow new users to create accounts.'),
 'require_admin_approval': (True, 'Require administrator approval before new users can access Reso.'),
 'invitation_only': (False, 'Require a valid single-use invitation code to register.'),
 'user_imports': (True, 'Allow regular users to import new songs.'),
 'max_playlists': (50, 'Maximum playlists each user can create. Set 0 for unlimited.'),
 'max_playlist_songs': (1000, 'Maximum songs allowed inside a single playlist. Set 0 for unlimited.'),
 'max_favourites': (1000, 'Maximum favourite songs per user. Set 0 for unlimited.'),
})
group('Streaming Settings', {
 'aggregate_stream_mbps': (15, 'Aggregate audio payload rate in Mbps. Zero means unlimited.', 0, 10000),
 'user_stream_kbps': (0, 'Per-account audio payload rate in kbps. Zero means unlimited.', 0, 1000000),
 'offline_enabled': (True, 'Allow new Save on this device operations. Previously saved files remain on devices.'),
 'hybrid_playback_enabled': (False, 'Allow Android hybrid playback when direct upstream delivery is permitted.'),
 'prefetch_enabled': (False, 'Prefetch the next stored song; consumes streaming quotas and an active song lease.'),
 'prefetch_bytes': (131072, 'Maximum bytes fetched ahead for the next stored song.', 1024, 1048576),
 'listeners': (10, 'Maximum active accounts. Existing leases survive reductions.', 1, 10000),
 'streams_per_user': (2, 'Concurrent distinct songs per account.', 1, 100),
 'stream_timeout': (120, 'Inactive playback lease expiry in seconds.', 30, 3600),
 'daily_stream_bytes': (0, 'Daily streaming quota per user in GB (up to 200 GB). Set 0 for unlimited.', 0, MAX_STORAGE_BYTES),
 'monthly_stream_bytes': (0, 'Monthly streaming quota per user in GB (up to 200 GB). Set 0 for unlimited.', 0, MAX_STORAGE_BYTES),
 'api_page_size': (200, 'Maximum page size for the library API.', 10, 1000),
 'metadata_cache_seconds': (1800, 'External search cache expiration.', 30, 86400),
})
SPECS['audio_format'] = s('source', 'Streaming Settings', 'Future imports: preserve playable source or convert to MP3.', choices=('source','mp3'))
SPECS['audio_bitrate'] = s(128, 'Streaming Settings', 'MP3 import target; does not improve source fidelity.', choices=(64,128,192,256,320))
group('Server Health', {
 'cpu_warning': (75, 'CPU warning percentage.', 1, 100),
 'cpu_critical': (90, 'CPU critical percentage.', 1, 100),
 'ram_warning': (80, 'RAM warning percentage.', 1, 100),
 'ram_critical': (90, 'RAM critical percentage.', 1, 100),
 'temperature_warning': (75, 'CPU warning temperature in Celsius.', 30, 110),
 'temperature_critical': (85, 'CPU critical temperature in Celsius.', 30, 120),
 'critical_seconds': (30, 'Sustained critical duration before pausing downloads.', 5, 600),
 'recovery_seconds': (60, 'Healthy delay before resuming downloads.', 5, 600),
})
group('Maintenance', {
 'maintenance': (False, 'Block new streams and imports; existing leases may finish.'),
 'imports_enabled': (True, 'Accept new import jobs.'),
 'queue_paused': (False, 'Pause new download jobs; active jobs may finish.'),
 'streams_enabled': (True, 'Accept new playback leases.'),
 'announcement': ('', 'Public maintenance announcement.'),
})
group('Backups', {
 'backup_enabled': (True, 'Create daily SQLite backups.'),
 'backup_daily_days': (7, 'Daily backup retention days.', 1, 365),
 'backup_weekly_weeks': (4, 'Weekly backup retention weeks.', 1, 52),
})
group('Security', {
 'log_retention_days': (90, 'Audit log and analytics retention days.', 7, 3650),
 'login_attempts': (10, 'Login attempts per client address in 15 minutes.', 3, 100),
 'api_requests_per_minute': (300, 'API requests per client address per minute.', 30, 10000),
})

group('Subscription Settings', {
 'subscription_requests_enabled': (True, 'Allow regular users to submit subscription requests.'),
 'subscription_repeat_requests': (True, 'Allow another request after an earlier resolved request.'),
 'subscription_rejected_requests': (True, 'Allow rejected users to request again after the cooldown.'),
 'subscription_revoked_requests': (False, 'Allow revoked users to request access again.'),
 'subscription_cooldown_seconds': (86400, 'Cooldown after a request is resolved, in seconds.', 0, 31536000),
 'subscription_default_days': (30, 'Default membership duration in days. Zero means lifetime.', 0, 36500),
 'subscription_limit_enabled': (False, 'Explicitly enable the maximum active subscriber limit.'),
 'subscription_max_active': (50, 'Maximum active regular subscribers when the limit is enabled.', 1, 1000000),
})

def value(db, key):
    """Implement `value` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    cache = db.info.get('runtime_settings')
    if cache is None:
        from sqlalchemy import select
        cache = {r.key: json.loads(r.value) for r in db.scalars(select(AdminSetting))}
        db.info['runtime_settings'] = cache
    return cache.get(key, SPECS[key].default)

def audit(db, actor, action, resource='', details='', result='success'):
    """Implement `audit` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    db.add(AuditEvent(id=uuid.uuid4().hex, timestamp=time.time(), actor=actor,
                     action=action, resource=resource, result=result, details=str(details)[:1000]))

def set_values(db, changes, actor):
    """Implement `set values` for typed administrative settings. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not isinstance(changes, dict) or not changes:
        raise HTTPException(400, 'Supply settings changes.')
    validated = {}
    for key, val in changes.items():
        spec = SPECS.get(key)
        if spec is None:
            raise HTTPException(400, f'Unknown setting: {key}')
        if val is None:
            val = spec.default
        if type(val) is not type(spec.default):
            raise HTTPException(400, f'{key}: expected {type(spec.default).__name__}.')
        if isinstance(val, int) and not isinstance(val, bool) and not spec.minimum <= val <= spec.maximum:
            raise HTTPException(400, f'{key}: outside allowed range.')
        if spec.choices and val not in spec.choices:
            raise HTTPException(400, f'{key}: invalid choice.')
        if isinstance(val, str) and len(val) > 500:
            raise HTTPException(400, f'{key}: maximum 500 characters.')
        validated[key] = val
    for prefix in ('cpu', 'ram', 'temperature', 'storage'):
        if validated.get(prefix+'_warning', value(db, prefix+'_warning')) >= validated.get(prefix+'_critical', value(db, prefix+'_critical')):
            raise HTTPException(400, f'{prefix}: warning must be below critical.')
    for key, val in validated.items():
        row = db.get(AdminSetting, key)
        old = value(db, key)
        if row:
            row.value = json.dumps(val)
        else:
            db.add(AdminSetting(key=key, value=json.dumps(val)))
        audit(db, actor, 'setting.update', key, json.dumps({'before': old, 'after': val}))
    db.flush()
    db.info.pop('runtime_settings', None)
