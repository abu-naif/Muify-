"""Quota admission under SQLite's writer lock; no permanent media eviction."""
from datetime import datetime, timezone
import json
import time
from fastapi import HTTPException
from sqlalchemy import func, select
from .models import Job, Track, User
from .admin_models import AuditEvent, StreamLease, UsageDay
from .admin_settings import value
from .config import get_settings

def lock(db):
    # Call before any writes. A deferred SQLite transaction can safely upgrade here.
    """Implement `lock` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not db.info.get('admin_writer_lock'):
        connection = db.connection()
        if not connection.connection.driver_connection.in_transaction:
            connection.exec_driver_sql('BEGIN IMMEDIATE')
        db.info['admin_writer_lock'] = True

def quota(db, user, key):
    """Implement `quota` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    overrides = json.loads(user.quotas or '{}')
    return overrides.get(key, value(db, key))

def registration(db, invitation=''):
    """Implement `registration` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    import hashlib
    from .admin_models import Invitation
    lock(db)
    existing_users = db.scalar(select(func.count()).select_from(User)) or 0
    if existing_users == 0:
        return True
    if not value(db, 'registration_enabled') or value(db, 'maintenance'):
        raise HTTPException(403, 'Registration is currently closed.')
    maximum = value(db, 'max_users')
    if maximum and existing_users >= maximum:
        raise HTTPException(409, 'Registered user limit reached.')
    if value(db, 'invitation_only'):
        code = (invitation or '').strip()
        row = db.get(Invitation, hashlib.sha256(code.encode()).hexdigest()) if code else None
        if not row or row.revoked or row.used_at or row.expires_at <= time.time():
            raise HTTPException(403, 'A valid invitation is required.')
        row.used_at = time.time()
    return False

def import_admission(db, user, payload):
    """Implement `import admission` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_ops import dir_size
    from .library import free_disk
    lock(db)
    if value(db, 'maintenance') or not value(db, 'imports_enabled'):
        raise HTTPException(503, 'New imports are paused.')
    if user.role == 'user' and not value(db, 'user_imports'):
        raise HTTPException(403, 'Imports by regular users are disabled.')
    maximum = quota(db, user, 'daily_imports')
    day = datetime.now(timezone.utc).replace(hour=0,minute=0,second=0,microsecond=0).timestamp()
    if user.role == 'user' and maximum and db.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.actor==user.username, AuditEvent.action=='song.import', AuditEvent.timestamp>=day)) >= maximum:
        raise HTTPException(429, 'Daily import quota reached.')
    queued = db.scalar(select(func.count()).select_from(Job).where(Job.status.in_(('queued','downloading','processing')))) or 0
    if queued >= value(db, 'queue_limit'):
        raise HTTPException(429, 'The download queue is full.')
    settings = get_settings()
    # Reserve one maximum-size file per admitted job to prevent oversubscription.
    reserved = (queued+1)*value(db, 'song_bytes')
    total = value(db, 'storage_bytes')
    if total and dir_size(settings.music_dir)+reserved > total:
        raise HTTPException(507, 'Music storage quota reached.')
    reserve = value(db, 'reserve_bytes')
    # Legacy environment override remains supported for managed installations/tests.
    import os
    if 'MUIFY_MIN_FREE_BYTES' in os.environ:
        reserve = min(reserve, settings.min_free_bytes)
    if free_disk() < reserve+reserved:
        raise HTTPException(507, 'Not enough free space above the disk reserve.')
    if dir_size(settings.temp_dir) >= value(db, 'temporary_bytes'):
        raise HTTPException(507, 'Temporary storage quota reached.')
    try:
        duration = float(payload.get('duration') or 0)
    except (ValueError, TypeError):
        raise HTTPException(400, 'Invalid duration.')
    if duration > value(db, 'duration_seconds'):
        raise HTTPException(400, 'Song exceeds maximum duration.')

def stream_admission(db, user, track, request, size, *, allow_prefetch=True):
    """Implement `stream admission` for operational limits. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_auth import allowed_account
    if not user or not allowed_account(user):
        raise HTTPException(401, 'Account is unavailable.')
    if track.hidden and user.role == 'user':
        raise HTTPException(404, 'Audio is not available.')
    lock(db)
    now = time.time()
    cutoff = now-value(db, 'stream_timeout')
    db.query(StreamLease).filter(StreamLease.touched_at < cutoff).delete()
    lease_id = user.id+':'+track.id
    lease = db.get(StreamLease, lease_id)
    prefetch = allow_prefetch and request.headers.get('x-muify-prefetch') == '1'
    if not lease:
        if value(db, 'maintenance') or not value(db, 'streams_enabled'):
            raise HTTPException(503, 'New playback sessions are paused.')
        cap = quota(db, user, 'streams_per_user')
        account_streams = db.scalar(select(func.count()).select_from(StreamLease).where(StreamLease.user_id==user.id)) or 0
        listeners = db.scalar(select(func.count(func.distinct(StreamLease.user_id)))) or 0
        if not account_streams and listeners >= value(db, 'listeners'):
            raise HTTPException(429, 'Concurrent listener limit reached.')
        if account_streams >= cap:
            if prefetch:
                lease = None
            else:
                # The song just tapped replaces the oldest one so play is not refused.
                oldest = db.scalars(select(StreamLease).where(StreamLease.user_id==user.id).order_by(StreamLease.touched_at.asc())).all()
                for old in oldest:
                    if account_streams < cap:
                        break
                    db.delete(old)
                    account_streams -= 1
                db.flush()
                lease = StreamLease(id=lease_id,user_id=user.id,track_id=track.id,touched_at=now)
                db.add(lease)
        else:
            lease = StreamLease(id=lease_id,user_id=user.id,track_id=track.id,touched_at=now)
            db.add(lease)
    if lease is not None:
        lease.touched_at = now
    # Reserve the response byte range once per request, never per audio chunk.
    amount = size
    raw = request.headers.get('range', '')
    if raw:
        import re
        match = re.fullmatch(r'bytes=(\d*)-(\d*)', raw.strip())
        if match and any(match.groups()):
            start_raw, end_raw = match.groups()
            if start_raw:
                start = int(start_raw)
                end = min(int(end_raw), size - 1) if end_raw else size - 1
                amount = end - start + 1 if 0 <= start < size and end >= start else 0
            else:
                amount = min(size, int(end_raw or '0'))
        # Unparsed or unsatisfiable ranges are FileResponse's decision (206/416).
    if request.headers.get('if-range'):
        amount = size  # FileResponse may ignore Range when the validator differs.
    if request.method == 'HEAD':
        amount = 0
    day = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    usage_id = user.id+':'+day
    usage = db.get(UsageDay, usage_id)
    current = usage.bytes_sent if usage else 0
    daily = quota(db, user, 'daily_stream_bytes')
    monthly = quota(db, user, 'monthly_stream_bytes')
    month_bytes = db.scalar(select(func.sum(UsageDay.bytes_sent)).where(UsageDay.user_id==user.id, UsageDay.day>=day[:7]+'-01')) or 0
    if (daily and current+amount>daily) or (monthly and month_bytes+amount>monthly):
        raise HTTPException(429, 'Streaming byte quota reached.')
    if usage:
        usage.bytes_sent += amount
    else:
        db.add(UsageDay(id=usage_id,user_id=user.id,day=day,bytes_sent=amount))
    db.flush()
