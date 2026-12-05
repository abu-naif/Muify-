"""Immutable originals owned by the download queue and leased to Android."""
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
import re
import shutil
import time
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from http.client import HTTPException as UpstreamHTTPError, HTTPSConnection
from fastapi import HTTPException
from sqlalchemy import delete, select

from .admin_limits import lock, quota
from .admin_settings import value
from .config import get_settings
from .db import session_scope
from .models import HybridSession, Job, OriginalAudio, Track, User

BLOCK_SIZE = 65536
MAX_BYTES = 64 * 1024 * 1024
LEASE = 120
RECOVERY = 3600
KEYS = {'m4a/aac', 'webm/opus'}
ACTIVE = ('queued', 'downloading', 'processing')


class Unavailable(Exception):
    pass


def error(code):
    return {'code': code, 'retryable': code in {
        'upstream_unavailable', 'upstream_expired', 'original_not_ready',
        'session_expired', 'download_failed', 'conversion_failed', 'resource_limit',
    }}


def reject(status, code):
    raise HTTPException(status, error(code), headers={'Cache-Control': 'private, no-store'})


def direct_allowed(db, user):
    return (not value(db, 'aggregate_stream_mbps')
            and not any(quota(db, user, key) for key in
                        ('user_stream_kbps', 'daily_stream_bytes', 'monthly_stream_bytes')))


def directory(rep_id):
    return get_settings().temp_dir / ('original-' + rep_id)


def audio_path(rep_id, descriptor):
    return directory(rep_id) / ('original.' + descriptor['container'])


@contextmanager
def pin(path, exclusive=False):
    """Coordinate reads, processing and cleanup across API and worker processes."""
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, (fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH) | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def eligible(row, now):
    return row.expires_at > now and bool(row.representations) and not row.error


def preferences(work):
    with session_scope() as db:
        if not value(db, 'hybrid_playback_enabled') or db.get(OriginalAudio, work.name):
            return set()
        sessions = db.scalars(select(HybridSession).where(
            HybridSession.job_id == work.name, HybridSession.expires_at > time.time()))
        candidates = [
            set(row.representations.split(',')) for row in sessions
            if eligible(row, time.time()) and direct_allowed(db, db.get(User, row.user_id))
        ]
        if not candidates:
            return set()
        return set.intersection(*candidates) or set.union(*candidates)


def select_format(info, supported, limits):
    for key in ('m4a/aac', 'webm/opus'):
        if key not in supported:
            continue
        for fmt in reversed(info.get('formats') or []):
            selected = {**info, **fmt}
            try:
                descriptor = resolve(selected, limits)
            except (Unavailable, ValueError):
                continue
            if key == f"{descriptor['container']}/{descriptor['codec']}":
                return selected
    return info


def resolve(info, limits):
    container = info.get('ext')
    codec = info.get('acodec') or ''
    if container == 'm4a' and re.fullmatch(r'mp4a\.40\.(2|5|29)|aac', codec):
        codec = 'aac'
    if (f'{container}/{codec}' not in KEYS or info.get('vcodec') != 'none'
            or info.get('protocol') != 'https' or info.get('fragments')
            or info.get('is_live') or info.get('live_status') not in (None, 'not_live')
            or info.get('availability') != 'public' or info.get('has_drm')):
        raise Unavailable('unsupported_representation')
    url = info.get('url') or ''
    parts = urlsplit(url)
    query = parse_qs(parts.query)
    if (parts.scheme != 'https' or parts.port not in (None, 443)
            or not parts.hostname or not parts.hostname.endswith('.googlevideo.com')
            or parts.username or parts.password or parts.path != '/videoplayback'
            or parts.fragment
            or {'range', 'sq', 'pot', 'po_token', 'access_token'}.intersection(query)
            or any(key.lower() in {'cookie', 'authorization', 'proxy-authorization'}
                   for key in (info.get('http_headers') or {}))):
        raise Unavailable('unsupported_representation')
    try:
        expiry = int(query['expire'][0])
        expires_at = datetime.fromtimestamp(expiry, timezone.utc).isoformat()
        duration = float(info.get('duration') or 0)
    except (KeyError, ValueError, OverflowError, OSError):
        raise Unavailable('unsupported_representation') from None
    if expiry <= time.time() + LEASE:
        raise Unavailable('upstream_expired')
    if not 0 < duration <= limits['duration_seconds'] or not info.get('format_id'):
        raise Unavailable('resource_limit')
    return {
        'id': uuid4().hex, 'formatId': str(info['format_id']), 'container': container,
        'codec': codec, 'mimeType': 'audio/mp4' if container == 'm4a' else 'audio/webm',
        'durationMs': round(duration * 1000), 'sourceUrl': url, 'sourceHeaders': {},
        'expiresAt': expires_at, 'upstreamValidator': None, 'blockSize': BLOCK_SIZE,
    }


def validate_range(response, expected):
    if (response.status != 206 or response.headers.get('content-range') != expected
            or response.headers.get('content-encoding', 'identity').lower() != 'identity'):
        raise Unavailable('invalid_range_response')


@contextmanager
def upstream_range(url, headers):
    # No redirects, ambient cookies, proxy credentials, or signed URLs in logs.
    parts = urlsplit(url)
    connection = HTTPSConnection(parts.hostname, timeout=15)
    try:
        connection.request('GET', parts.path + '?' + parts.query,
                           headers={'Accept-Encoding': 'identity', **headers})
        with connection.getresponse() as response:
            yield response
    finally:
        connection.close()


def source_url(rep_id, descriptor):
    if datetime.fromisoformat(descriptor['expiresAt']).timestamp() <= time.time():
        return None
    return (directory(rep_id) / 'source.url').read_text()


def download(info, work, limits, hook):
    descriptor = resolve(info, limits)
    rep_id = descriptor['id']
    path = audio_path(rep_id, descriptor)
    url = descriptor['sourceUrl']
    from .admin_ops import dir_size
    from .library import free_disk

    with upstream_range(url, headers={'Range': 'bytes=0-0'}) as probe:
        match = re.fullmatch(r'bytes 0-0/([1-9][0-9]{0,11})',
                             probe.headers.get('content-range', ''))
        if not match:
            raise Unavailable('invalid_range_response')
        length = int(match[1])
        validate_range(probe, f'bytes 0-0/{length}')
        if probe.headers.get('content-length') != '1':
            raise Unavailable('invalid_range_response')
        first = probe.read(2)
        if len(first) != 1:
            raise Unavailable('invalid_range_response')
        validator = probe.headers.get('etag', '')
        if re.fullmatch(r'"[\x21\x23-\x7e]{1,256}"', validator):
            descriptor['upstreamValidator'] = validator
    settings = get_settings()
    reserve = limits['reserve_bytes']
    if 'MUIFY_MIN_FREE_BYTES' in os.environ:
        reserve = min(reserve, settings.min_free_bytes)
    if length > min(MAX_BYTES, limits['song_bytes']) or (
        dir_size(settings.temp_dir) + length > limits['temporary_bytes']
    ) or free_disk() < reserve + length:
        raise Unavailable('resource_limit')
    if info.get('filesize') and info['filesize'] != length:
        raise Unavailable('representation_mismatch')
    descriptor['contentLength'] = length
    headers = {'Range': f'bytes=0-{length - 1}'}
    if descriptor['upstreamValidator']:
        headers['If-Match'] = validator
    with upstream_range(url, headers=headers) as response:
        validate_range(response, f'bytes 0-{length - 1}/{length}')
        if response.headers.get('content-length') != str(length):
            raise Unavailable('invalid_range_response')
        if descriptor['upstreamValidator'] and response.headers.get('etag') != validator:
            raise Unavailable('representation_mismatch')
        path.parent.mkdir(mode=0o700)
        with pin(path.parent):
            (path.parent / 'source.url').write_text(url)
            descriptor.pop('sourceUrl')
            with session_scope() as db:
                db.add(OriginalAudio(job_id=work.name, id=rep_id,
                                     descriptor=json.dumps(descriptor), created_at=time.time()))
            digest, hashes = receive(response, path, length, first, hook, limits['download_rate'])
            manifest = {
                'representationId': rep_id, 'contentLength': length, 'blockSize': BLOCK_SIZE,
                'hashAlgorithm': 'SHA-256', 'fileSha256': digest, 'blockHashes': hashes,
            }
            sidecar = path.parent / 'manifest.json.part'
            sidecar.write_text(json.dumps(manifest, separators=(',', ':')))
            sidecar.replace(path.parent / 'manifest.json')
            with session_scope() as db:
                db.get(OriginalAudio, work.name).digest = digest
    return path


def receive(response, path, length, first, hook, rate):
    digest = hashlib.sha256()
    hashes = []
    partial = path.with_suffix('.part')
    done = 0
    started = last = time.monotonic()
    with partial.open('xb') as output:
        for block in iter(lambda: response.read(BLOCK_SIZE), b''):
            if not done and block[:1] != first:
                raise Unavailable('representation_mismatch')
            done += len(block)
            if done > length:
                raise Unavailable('representation_mismatch')
            output.write(block)
            digest.update(block)
            hashes.append(hashlib.sha256(block).hexdigest())
            now = time.monotonic()
            if now - last >= 1 or done == length:
                hook({'status': 'downloading', 'downloaded_bytes': done, 'total_bytes': length,
                      'speed': done / max(now - started, 0.001)})
                last = now
            while rate and done / rate > time.monotonic() - started:
                time.sleep(min(1, done / rate - (time.monotonic() - started)))
                if time.monotonic() - last >= 1:
                    hook({'status': 'downloading', 'downloaded_bytes': done, 'total_bytes': length})
                    last = time.monotonic()
        if done != length:
            raise Unavailable('representation_mismatch')
    partial.replace(path)
    return digest.hexdigest(), hashes


def acquire_original(info, work, limits, hook):
    """Reuse a verified original on conversion retry, otherwise attempt direct delivery."""
    with session_scope() as db:
        original = db.get(OriginalAudio, work.name)
    if original:
        if not original.digest:
            if not original.error:
                with session_scope() as db:
                    db.get(OriginalAudio, work.name).error = 'download_failed'
            return None
        path = audio_path(original.id, json.loads(original.descriptor))
    else:
        try:
            path = download(info, work, limits, hook)
        except (Unavailable, OSError, ValueError, UpstreamHTTPError) as exc:
            code = str(exc) if isinstance(exc, Unavailable) else 'upstream_unavailable'
            with session_scope() as db:
                lock(db)
                row = db.get(OriginalAudio, work.name)
                if row is None:
                    row = OriginalAudio(job_id=work.name, id=uuid4().hex, created_at=time.time())
                    db.add(row)
                row.error = code
            return None
    try:
        with pin(path.parent):
            staged = work / path.name
            os.link(path, staged)
            return staged
    except OSError:
        return None


def ready_file(row, descriptor):
    path = audio_path(row.id, descriptor)
    try:
        return (row.digest and path.stat().st_size == descriptor['contentLength']
                and (path.parent / 'manifest.json').is_file())
    except FileNotFoundError:
        return False


def reusable(work):
    with session_scope() as db:
        row = db.get(OriginalAudio, work.name)
        return bool(row and row.digest and ready_file(row, json.loads(row.descriptor)))


def cleanup(db, only_job=None):
    if only_job and db.scalar(select(OriginalAudio.id).where(OriginalAudio.job_id == only_job)) is None:
        return
    lock(db)
    now = time.time()
    originals = select(OriginalAudio)
    if only_job:
        originals = originals.where(OriginalAudio.job_id == only_job)
    for row in db.scalars(originals):
        job = db.get(Job, row.job_id)
        active = db.scalar(select(HybridSession.id).where(
            HybridSession.job_id == row.job_id, HybridSession.expires_at > now,
            HybridSession.error == '', HybridSession.representations != '').limit(1))
        path = directory(row.id)
        if (job and job.status in ACTIVE) or active:
            continue
        if job and row.digest:
            if job.status == 'failed' and now < (job.finished_at or row.created_at) + RECOVERY:
                continue
            if job.status == 'ready':
                from .library import music_path
                track = db.get(Track, job.track_id)
                permanent = music_path(track.file_name) if track and track.file_name else None
                if (not permanent or not permanent.is_file()) and now < (job.finished_at or row.created_at) + RECOVERY:
                    continue
        try:
            with pin(path, exclusive=True):
                shutil.rmtree(path)
        except FileNotFoundError:
            pass
        except BlockingIOError:
            continue
        db.delete(row)
    if not only_job:
        db.execute(delete(HybridSession).where(HybridSession.expires_at < now - 86400))
        known = set(db.scalars(select(OriginalAudio.id)))
        for path in get_settings().temp_dir.glob('original-*'):
            if path.name[9:] in known:
                continue
            try:
                if path.stat().st_mtime < now - RECOVERY:
                    with pin(path, exclusive=True):
                        shutil.rmtree(path)
            except (FileNotFoundError, BlockingIOError, NotADirectoryError):
                continue


def fail_original(job_id, code):
    with session_scope() as db:
        row = db.get(OriginalAudio, job_id)
        if row and not row.digest:
            row.error = code
