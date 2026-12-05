"""Immutable originals owned by the download queue and leased to Android."""
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import logging
import os
import re
import shutil
import time
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from http.client import HTTPException as UpstreamHTTPError, HTTPSConnection, IncompleteRead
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
from .playback_timing import mark, span

log = logging.getLogger('muify.hybrid')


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
    # Server egress rate limits apply at /api/stream/, including original audio.
    # Accounts with byte quotas still require server-metered delivery.
    return not any(quota(db, user, key) for key in ('daily_stream_bytes', 'monthly_stream_bytes'))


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
            return set(), False
        sessions = db.scalars(select(HybridSession).where(
            HybridSession.job_id == work.name, HybridSession.expires_at > time.time()))
        eligible_sessions = [
            row for row in sessions
            if eligible(row, time.time()) and direct_allowed(db, db.get(User, row.user_id))
        ]
        if not eligible_sessions:
            return set(), False
        supported = [set(row.representations.split(',')) for row in eligible_sessions]
        prefer_140 = value(db, 'native_extraction_enabled') and all(
            row.native_extraction for row in eligible_sessions
        )
        return set.intersection(*supported) or set.union(*supported), prefer_140


def candidates(info, supported, limits, *, prefer_140=False):
    if any(key.lower() in {'cookie', 'authorization', 'proxy-authorization'}
           for key in (info.get('http_headers') or {})):
        return
    seen = set()
    formats = (*reversed(info.get('formats') or []), {})
    for key in ('m4a/aac', 'webm/opus'):
        if key not in supported:
            continue
        count = 0
        ordered = formats
        if prefer_140 and key == 'm4a/aac':
            ordered = sorted(formats, key=lambda fmt: str((fmt or info).get('format_id')) != '140')
        for fmt in ordered:
            selected = {**info, **fmt}
            # Do not inherit the default format's transport fields on alternatives.
            for field in ('fragments', 'filesize', 'asr', 'audio_channels'):
                if fmt and field not in fmt:
                    selected.pop(field, None)
            try:
                descriptor = resolve(selected, limits)
            except (Unavailable, ValueError):
                continue
            url = descriptor['sourceUrl']
            if key != f"{descriptor['container']}/{descriptor['codec']}" or url in seen:
                continue
            seen.add(url)
            yield selected, descriptor
            count += 1
            if count == 2:
                break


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
        '_audioCharacteristics': {
            'codecIdentifier': info['acodec'],
            'sampleRateHz': info.get('asr'),
            'channels': info.get('audio_channels'),
        },
    }


def range_failure(response, descriptor, requested, expected_length, reason,
                  body_length=None, code='invalid_range_response'):
    # Whitelist the syntax of logged values. Malformed headers can contain URLs
    # or other secrets, so report their presence without emitting their contents.
    def safe(raw, pattern):
        if raw is None:
            return None
        return raw if re.fullmatch(pattern, raw) else '<malformed>'

    log.warning('hybrid_upstream_range %s', json.dumps({
        'formatId': safe(descriptor['formatId'], r'[A-Za-z0-9_.-]{1,64}'),
        'container': descriptor['container'], 'codec': descriptor['codec'],
        'expectedContentLength': expected_length, 'requestedRange': requested,
        'httpStatus': response.status,
        'contentRange': safe(response.headers.get('content-range'), r'[A-Za-z]{1,16} [0-9 */-]{1,64}'),
        'contentLength': safe(response.headers.get('content-length'), r'[0-9]{1,20}'),
        'bodyLength': body_length, 'reason': reason, 'code': code,
    }, separators=(',', ':')))
    raise Unavailable(code)


def validate_range(response, descriptor, requested, start, end, length=None):
    def fail(reason):
        range_failure(response, descriptor, requested, length, reason)

    if response.status != 206:
        fail('redirect' if 300 <= response.status < 400 else 'unexpected_status')
    if response.headers.get('content-encoding', 'identity').lower() != 'identity':
        fail('non_identity_encoding')
    content_range = response.headers.get('content-range')
    if content_range is None:
        fail('missing_content_range')
    match = re.fullmatch(r'bytes ([0-9]{1,12})-([0-9]{1,12})/([1-9][0-9]{0,11})', content_range)
    if not match:
        fail('invalid_content_range')
    actual_start, actual_end, total = map(int, match.groups())
    if (actual_start, actual_end) != (start, end) or end >= total:
        fail('incorrect_offsets')
    if length is not None and total != length:
        range_failure(response, descriptor, requested, length, 'total_length_mismatch',
                      code='representation_mismatch')
    content_length = response.headers.get('content-length')
    if content_length != str(end - start + 1):
        range_failure(response, descriptor, requested, total,
                      'missing_content_length' if content_length is None else 'incorrect_content_length')
    return total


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


def download(info, descriptor, work, limits, hook):
    rep_id = descriptor['id']
    path = audio_path(rep_id, descriptor)
    url = descriptor['sourceUrl']
    from .admin_ops import dir_size
    from .library import free_disk

    requested = 'bytes=0-0'
    extracted_length = info.get('filesize')
    timing = dict(job_id=work.name, representation_id=rep_id, format_id=descriptor['formatId'])
    with span('probe_range_validation', **timing):
        with upstream_range(url, headers={'Range': requested}) as probe:
            length = validate_range(probe, descriptor, requested, 0, 0, extracted_length or None)
            try:
                first = probe.read(2)
            except IncompleteRead as exc:
                range_failure(probe, descriptor, requested, length, 'probe_body_length_mismatch', len(exc.partial))
            if len(first) != 1:
                range_failure(probe, descriptor, requested, length, 'probe_body_length_mismatch', len(first))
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
    descriptor['contentLength'] = length
    headers = {'Range': f'bytes=0-{length - 1}'}
    if descriptor['upstreamValidator']:
        headers['If-Match'] = validator
    with span('original_download', **timing), ExitStack() as stack:
        with span('full_range_validation', **timing):
            response = stack.enter_context(upstream_range(url, headers=headers))
            validate_range(response, descriptor, headers['Range'], 0, length - 1, length)
            if descriptor['upstreamValidator'] and response.headers.get('etag') != validator:
                range_failure(response, descriptor, headers['Range'], length, 'validator_mismatch',
                              code='representation_mismatch')
        path.parent.mkdir(mode=0o700)
        with pin(path.parent):
            (path.parent / 'source.url').write_text(url)
            descriptor.pop('sourceUrl')
            with session_scope() as db:
                db.add(OriginalAudio(job_id=work.name, id=rep_id,
                                     descriptor=json.dumps(descriptor), created_at=time.time()))
            mark('representation_published', **timing)
            with span('original_body', **timing):
                digest, hashes = receive(response, descriptor, headers['Range'], path, length,
                                         first, hook, limits['download_rate'])
            manifest = {
                'representationId': rep_id, 'contentLength': length, 'blockSize': BLOCK_SIZE,
                'hashAlgorithm': 'SHA-256', 'fileSha256': digest, 'blockHashes': hashes,
            }
            sidecar = path.parent / 'manifest.json.part'
            sidecar.write_text(json.dumps(manifest, separators=(',', ':')))
            sidecar.replace(path.parent / 'manifest.json')
            with session_scope() as db:
                db.get(OriginalAudio, work.name).digest = digest
            mark('manifest_ready', **timing)
            mark('original_ready', **timing)
    return path


def receive(response, descriptor, requested, path, length, first, hook, rate):
    digest = hashlib.sha256()
    hashes = []
    partial = path.with_suffix('.part')
    done = 0
    started = last = time.monotonic()
    def read_block():
        try:
            return response.read(BLOCK_SIZE)
        except IncompleteRead as exc:
            range_failure(response, descriptor, requested, length, 'download_body_length_mismatch',
                          done + len(exc.partial), code='representation_mismatch')

    with partial.open('xb') as output:
        for block in iter(read_block, b''):
            if not done and block[:1] != first:
                range_failure(response, descriptor, requested, length, 'probe_prefix_mismatch', len(block),
                              code='representation_mismatch')
            done += len(block)
            if done > length:
                range_failure(response, descriptor, requested, length, 'download_body_length_mismatch', done,
                              code='representation_mismatch')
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
            range_failure(response, descriptor, requested, length, 'download_body_length_mismatch', done,
                          code='representation_mismatch')
    partial.replace(path)
    return digest.hexdigest(), hashes


def acquire_original(info, work, limits, hook, supported=(), *, record_failure=True, prefer_140=False):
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
        code = 'unsupported_representation'
        path = None
        choices = iter(candidates(info, supported, limits, prefer_140=prefer_140))
        while True:
            with span("representation_selection", job_id=work.name):
                choice = next(choices, None)
            if choice is None:
                break
            selected, descriptor = choice
            hook({'status': 'downloading', 'downloaded_bytes': 0, 'total_bytes': 1})
            try:
                path = download(selected, descriptor, work, limits, hook)
                break
            except (Unavailable, OSError, ValueError, UpstreamHTTPError) as exc:
                code = str(exc) if isinstance(exc, Unavailable) else 'upstream_unavailable'
                with session_scope() as db:
                    row = db.get(OriginalAudio, work.name)
                    if row is not None:
                        # The app may already have consumed this representation.
                        row.error = code
                        return None
        if path is None:
            if not record_failure:
                return None
            if code == 'unsupported_representation':
                try:
                    resolve(info, limits)
                except Unavailable as exc:
                    code = str(exc)
                except ValueError:
                    pass
            with session_scope() as db:
                db.add(OriginalAudio(job_id=work.name, id=uuid4().hex, created_at=time.time(), error=code))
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
