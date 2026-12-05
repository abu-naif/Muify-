"""Linux monitoring, cooperative resource protection, and private SQLite backups."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import threading
import time
import uuid
from sqlalchemy import select
from .config import get_settings
from .db import session_scope
from .admin_models import Alert, AuditEvent, Backup, MetricSample, RateBucket, UsageDay
from .admin_settings import audit, value

STARTED = time.time()
_lock = threading.Lock()
_last_cpu = None
_last_net = None
critical_since = None
healthy_since = None
resource_paused = False

def dir_size(path):
    """Implement `dir size` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return sum(p.stat().st_size for p in path.rglob('*') if p.is_file() and not p.is_symlink()) if path.exists() else 0

def health():
    """Implement `health` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global _last_cpu, _last_net
    settings = get_settings()
    cpu = None
    upload = download = None
    temperature = None
    memory = {}
    uptime = None
    now = time.time()
    with _lock:
        try:
            counters = list(map(int, Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
            total, idle = sum(counters), counters[3] + counters[4]
            if _last_cpu and total > _last_cpu[0]:
                cpu = round(100 * (1 - (idle-_last_cpu[1])/(total-_last_cpu[0])), 1)
            _last_cpu = (total, idle)
            for line in Path('/proc/meminfo').read_text().splitlines():
                name, raw = line.split(':', 1)
                memory[name] = int(raw.split()[0]) * 1024
            uptime = float(Path('/proc/uptime').read_text().split()[0])
            rx = tx = 0
            for line in Path('/proc/net/dev').read_text().splitlines()[2:]:
                name, raw = line.split(':', 1)
                if name.strip() == 'lo':
                    continue
                fields = raw.split()
                rx += int(fields[0]); tx += int(fields[8])
            if _last_net and now > _last_net[0]:
                download = max(0, (rx-_last_net[1])/(now-_last_net[0]))
                upload = max(0, (tx-_last_net[2])/(now-_last_net[0]))
            _last_net = (now, rx, tx)
        except (OSError, ValueError, IndexError):
            pass
    for sensor in Path('/sys/class/thermal').glob('thermal_zone*'):
        try:
            kind = (sensor/'type').read_text().strip()
            if any(x in kind.lower() for x in ('cpu', 'x86_pkg', 'soc')):
                temperature = max(temperature or 0, int((sensor/'temp').read_text())/1000)
        except (OSError, ValueError):
            pass
    disk = shutil.disk_usage(settings.music_dir)
    total = memory.get('MemTotal', 0)
    available = memory.get('MemAvailable', 0)
    return {'cpuPercent': cpu, 'temperatureC': temperature,
            'ramTotal': total, 'ramAvailable': available,
            'ramPercent': round(100*(total-available)/total, 1) if total else None,
            'swapTotal': memory.get('SwapTotal'), 'swapUsed': memory.get('SwapTotal',0)-memory.get('SwapFree',0),
            'diskTotal': disk.total, 'diskFree': disk.free, 'diskUsed': disk.used,
            'networkUpload': upload, 'networkDownload': download,
            'serverUptime': uptime, 'processUptime': now-STARTED,
            'databaseBytes': settings.database.stat().st_size if settings.database.exists() else 0,
            'resourcePaused': resource_paused}

def alert(db, key, level, message):
    """Implement `alert` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = db.scalar(select(Alert).where(Alert.key == key))
    if not row:
        db.add(Alert(id=uuid.uuid4().hex, key=key, level=level, message=message, timestamp=time.time()))
        db.flush()
    elif row.state == 'resolved' and row.timestamp < time.time()-3600:
        row.state, row.timestamp, row.message = 'unread', time.time(), message

def protect(db, sample, now=None):
    """Implement `protect` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global critical_since, healthy_since, resource_paused
    now = now or time.time()
    critical = False
    for key, field in [('cpu','cpuPercent'),('ram','ramPercent'),('temperature','temperatureC')]:
        measured = sample.get(field)
        if measured is not None and measured >= value(db, key+'_warning'):
            is_critical = measured >= value(db, key+'_critical')
            critical |= is_critical
            alert(db, 'resource.'+key, 'critical' if is_critical else 'warning', f'{key}: {measured}')
    if critical:
        healthy_since = None
        critical_since = critical_since or now
        if now-critical_since >= value(db, 'critical_seconds') and not resource_paused:
            resource_paused = True
            audit(db, 'system', 'resource.pause')
    else:
        critical_since = None
        healthy_since = healthy_since or now
        if resource_paused and now-healthy_since >= value(db, 'recovery_seconds'):
            resource_paused = False
            audit(db, 'system', 'resource.resume')

def backup_dir():
    """Implement `backup dir` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    path = get_settings().database.parent / 'backups'
    path.mkdir(mode=0o700, exist_ok=True)
    path.chmod(0o700)
    return path

def backup_path(backup_id):
    """Implement `backup path` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if len(backup_id) != 32 or any(x not in '0123456789abcdef' for x in backup_id):
        raise ValueError('Invalid backup ID')
    return backup_dir() / (backup_id+'.sqlite3')

def digest_file(path):
    """Implement `digest file` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024), b''):
            digest.update(block)
    return digest.hexdigest()

def verify_backup(path):
    """Implement `verify backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with sqlite3.connect(f'file:{path}?mode=ro', uri=True) as db:
        return db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'

def run_backup(backup_id):
    """Implement `run backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_limits import lock
    path = backup_path(backup_id)
    partial = path.with_suffix('.partial')
    with session_scope() as db:
        lock(db)
        row = db.get(Backup, backup_id)
        if not row or row.status != 'pending':
            return
        row.status = 'running'
    try:
        if not path.exists():
            partial.unlink(missing_ok=True)
            fd = os.open(partial, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
            with sqlite3.connect(get_settings().database) as source, sqlite3.connect(partial) as target:
                source.backup(target, pages=256, sleep=0.05)
            if not verify_backup(partial):
                raise RuntimeError('Backup integrity check failed')
            partial.replace(path)
        if not verify_backup(path):
            raise RuntimeError('Backup integrity check failed')
        digest = digest_file(path)
        with session_scope() as db:
            row = db.get(Backup, backup_id)
            row.status, row.size, row.sha256 = 'ready', path.stat().st_size, digest
            audit(db, 'system', 'backup.complete', backup_id)
    except Exception:
        partial.unlink(missing_ok=True)
        with session_scope() as db:
            row = db.get(Backup, backup_id)
            row.status, row.error = 'failed', 'Backup failed; inspect service logs.'
            alert(db, 'backup.failed', 'critical', 'A database backup failed.')
            audit(db, 'system', 'backup.failed', backup_id, result='failure')

def queue_backup(db, actor):
    """Implement `queue backup` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    existing = db.scalar(select(Backup).where(Backup.status.in_(('pending','running'))))
    if existing:
        return existing
    row = Backup(id=uuid.uuid4().hex, created_at=time.time())
    db.add(row); db.flush()
    audit(db, actor, 'backup.request', row.id)
    return row

def cleanup_temporary(db):
    """Implement `cleanup temporary` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .models import Job
    from .hybrid import cleanup
    cleanup(db)
    active = set(db.scalars(select(Job.id).where(Job.status.in_(('queued','downloading','processing')))))
    removed = 0
    for path in get_settings().temp_dir.iterdir():
        if path.is_symlink() or path.name.startswith('original-') or path.name in active or path.stat().st_mtime > time.time()-86400:
            continue
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
        removed += 1
    return removed

def monitor_loop(stop):
    """One small sampler per API process. Deploy one API process for SQLite."""
    last_sample = 0
    with session_scope() as db:
        db.query(Backup).filter(Backup.status == 'running').update({'status':'pending'})
    while not stop.is_set():
        try:
            sample = health()
            with session_scope() as db:
                protect(db, sample)
                if time.time()-last_sample >= 60:
                    sample['musicBytes'] = dir_size(get_settings().music_dir)
                    sample['temporaryBytes'] = dir_size(get_settings().temp_dir)
                    maximum = value(db, 'storage_bytes')
                    if sample['diskFree'] < value(db, 'reserve_bytes'):
                        alert(db, 'disk.reserve', 'critical', 'Free disk space is below the reserve.')
                    if maximum and sample['musicBytes']/maximum*100 >= value(db, 'storage_warning'):
                        alert(db, 'storage.quota', 'critical' if sample['musicBytes']/maximum*100 >= value(db, 'storage_critical') else 'warning', 'Music storage is approaching its quota.')
                    db.add(MetricSample(id=uuid.uuid4().hex, timestamp=time.time(), payload=json.dumps(sample)))
                    from .subscriptions import expire_due
                    expire_due(db)
                    cutoff = time.time()-value(db, 'log_retention_days')*86400
                    for model, column in [(AuditEvent,AuditEvent.timestamp), (MetricSample,MetricSample.timestamp)]:
                        db.query(model).filter(column < cutoff).delete()
                    from .models import History
                    db.query(History).filter(History.played_at < cutoff).delete()
                    db.query(UsageDay).filter(UsageDay.day < time.strftime('%Y-%m-%d',time.gmtime(cutoff))).delete()
                    db.query(Alert).filter(Alert.timestamp < cutoff, Alert.state == 'resolved').delete()
                    db.query(RateBucket).filter(RateBucket.start < time.time()-86400).delete()
                    if value(db, 'cleanup_enabled'):
                        cleanup_temporary(db)
                    else:
                        from .hybrid import cleanup
                        cleanup(db)
                    last = db.scalar(select(Backup).order_by(Backup.created_at.desc()).limit(1))
                    if value(db, 'backup_enabled') and (not last or last.created_at < time.time()-86400):
                        queue_backup(db, 'scheduler')
                    last_sample = time.time()
                pending = db.scalar(select(Backup).where(Backup.status == 'pending').order_by(Backup.created_at).limit(1))
                backup_id = pending.id if pending else None
            if backup_id:
                run_backup(backup_id)
            retain_backups()
        except Exception:
            import logging
            logging.getLogger('muify.monitor').exception('monitor failed')
        stop.wait(5)

def retain_backups():
    """Implement `retain backups` for administrative maintenance. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        daily = value(db, 'backup_daily_days')*86400
        weekly = value(db, 'backup_weekly_weeks')*7*86400
        kept = set()
        for row in db.scalars(select(Backup).where(Backup.status == 'ready').order_by(Backup.created_at.desc())):
            age = time.time()-row.created_at
            week = time.strftime('%Y-%W', time.gmtime(row.created_at))
            if age <= daily or (age <= weekly and week not in kept):
                kept.add(week); continue
            backup_path(row.id).unlink(missing_ok=True)
            db.delete(row)
