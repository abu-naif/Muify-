"""One-at-a-time download worker. The queue lives in SQLite and survives restarts."""
from __future__ import annotations

from dataclasses import dataclass
import logging
import json
import shutil
import threading
import time

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from .config import get_settings
from .db import download_jobs_changed, get_engine, session_scope
from .models import Job, Track
from .security import safe_file_name
from .youtube import AcquireError, Cancelled, RateLimited, acquire, save_thumbnail

from .playback_timing import mark, span

log = logging.getLogger('muify.worker')


@dataclass
class ProcessResult:
    did: bool
    backoff: float


def recover_stale() -> int:
    """Requeue downloads that died mid-flight. Active jobs heartbeat while running."""
    cutoff = time.time() - 90
    settings = get_settings()
    changed = 0
    with session_scope() as db:
        jobs = db.scalars(
            select(Job).where(Job.status.in_(('downloading', 'processing')))
        ).all()
        now = time.time()
        for job in jobs:
            beat = job.heartbeat_at or job.started_at or 0
            if beat >= cutoff:
                continue
            job.attempts += 1
            job.heartbeat_at = now
            track = db.get(Track, job.track_id)
            from .admin_settings import value
            if job.attempts >= value(db, 'download_retries'):
                job.status = 'failed'
                job.error = job.error or 'Download was interrupted. Try again.'
                job.finished_at = now
                if track is not None and track.status != 'ready':
                    track.status = 'failed'
            else:
                job.status = 'queued'
                job.progress = 0
                job.error = 'Download was interrupted and will resume.'
                if track is not None and track.status != 'ready':
                    track.status = 'pending'
            changed += 1
    if changed:
        log.info('recovered %s stale download(s)', changed)
    return changed


def claim_job() -> str | None:
    """Implement `claim job` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    engine = get_engine()
    now = time.time()
    with engine.connect().execution_options(isolation_level='AUTOCOMMIT') as conn:
        conn.exec_driver_sql('BEGIN IMMEDIATE')
        from .admin_settings import SPECS
        def setting(key):
            """Implement `setting` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
            found = conn.exec_driver_sql('SELECT value FROM admin_settings WHERE key=?', (key,)).fetchone()
            return json.loads(found[0]) if found else SPECS[key].default
        from . import admin_ops
        sample = conn.exec_driver_sql('SELECT payload FROM metric_samples ORDER BY timestamp DESC LIMIT 1').fetchone()
        paused = admin_ops.resource_paused or (sample and json.loads(sample[0]).get('resourcePaused', False))
        active = conn.exec_driver_sql("SELECT count(*) FROM jobs WHERE status IN ('downloading','processing')").scalar()
        if setting('queue_paused') or setting('maintenance') or paused or active >= setting('download_concurrency'):
            conn.exec_driver_sql('COMMIT')
            return None
        row = conn.exec_driver_sql(
            "SELECT id FROM jobs WHERE status = 'queued' ORDER BY priority DESC, created_at LIMIT 1"
        ).fetchone()
        if row is None:
            conn.exec_driver_sql('COMMIT')
            return None
        updated = conn.exec_driver_sql(
            """UPDATE jobs
               SET status = 'downloading', started_at = ?, heartbeat_at = ?, progress = 0
               WHERE id = ? AND status = 'queued'""",
            (now, now, row[0]),
        )
        conn.exec_driver_sql('COMMIT')
        if updated.rowcount != 1:
            return None
        mark("worker_claimed", job_id=str(row[0]))
        return str(row[0])


def _touch(job_id: str, **fields) -> Job | None:
    """Provide the internal `touch` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        job = db.get(Job, job_id)
        if job is None:
            return None
        for key, value in fields.items():
            setattr(job, key, value)
        job.heartbeat_at = time.time()
        return job


def _fail(job_id: str, message: str) -> None:
    """Provide the internal `fail` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        job = db.get(Job, job_id)
        if job is None or job.status == 'cancelled':
            return
        job.status = 'failed'
        job.error = message[:240]
        job.finished_at = time.time()
        job.attempts += 1
        from .admin_settings import audit
        from .admin_ops import alert
        audit(db, 'worker', 'download.failure', job.id, message[:240], result='failure')
        alert(db, 'download.'+job.id, 'warning', 'A download failed: '+job.title[:100])
        track = db.get(Track, job.track_id)
        if track is not None and track.status != 'ready':
            track.status = 'failed'


def _rate_limit(job_id: str, message: str) -> str:
    """Provide the internal `rate limit` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings = get_settings()
    with session_scope() as db:
        job = db.get(Job, job_id)
        if job is None or job.status == 'cancelled':
            return 'cancel'
        job.attempts += 1
        job.error = message[:240]
        job.heartbeat_at = time.time()
        track = db.get(Track, job.track_id)
        from .admin_settings import value
        if job.attempts < value(db, 'download_retries'):
            job.status = 'queued'
            job.progress = 0
            if track is not None and track.status != 'ready':
                track.status = 'pending'
            return 'rate'
        job.status = 'failed'
        job.finished_at = time.time()
        if track is not None and track.status != 'ready':
            track.status = 'failed'
        return 'fail'


def _run(job_id: str) -> str:
    """Provide the internal `run` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    mark("worker_task_started", job_id=job_id)
    with session_scope() as db:
        job = db.get(Job, job_id)
        if job is None or job.status == 'cancelled':
            return 'cancel'
        video_id = job.video_id
        track_id = job.track_id

    settings = get_settings()
    work = settings.temp_dir / job_id
    if work.exists():
        shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True, exist_ok=True)

    def on_progress(pct: int, speed: float = 0, eta: float = 0) -> None:
        """Implement `on progress` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        with session_scope() as db:
            job = db.get(Job, job_id)
            if job is None or job.status == 'cancelled':
                raise Cancelled()
            job.status = 'downloading'
            job.progress = max(0, min(89, int(pct)))
            job.download_speed = max(0, float(speed or 0))
            job.eta_seconds = max(0, float(eta or 0))
            job.heartbeat_at = time.time()

    def is_cancelled() -> bool:
        """Implement `is cancelled` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        with session_scope() as db:
            job = db.get(Job, job_id)
            return job is None or job.status == 'cancelled'

    try:
        result = acquire(video_id, work, on_progress, is_cancelled)
        if is_cancelled():
            raise Cancelled()
        final_name = f'{track_id}{result.path.suffix.lower()}'
        if not safe_file_name(final_name):
            raise AcquireError('Could not store that audio file.')
        with session_scope() as db:
            job = db.get(Job, job_id)
            if job is None or job.status == 'cancelled':
                raise Cancelled()
            job.status = 'processing'
            job.progress = 92
            job.heartbeat_at = time.time()
        from .admin_settings import value
        from .admin_ops import dir_size
        with session_scope() as db:
            if result.path.stat().st_size > value(db, 'song_bytes') or result.duration > value(db, 'duration_seconds'):
                raise AcquireError('Song exceeds the configured size or duration limit.')
            maximum = value(db, 'storage_bytes')
            if maximum and dir_size(settings.music_dir)+result.path.stat().st_size > maximum:
                raise AcquireError('Music storage quota reached.')
        settings.music_dir.mkdir(parents=True, exist_ok=True)
        temporary = settings.music_dir / f'.{final_name}.part'
        target = settings.music_dir / final_name
        if result.path.stat().st_nlink > 1:
            shutil.copyfile(result.path, temporary)
        else:
            shutil.move(str(result.path), temporary)
        temporary.replace(target)
        with span("artwork", job_id=job_id):
            art_name = save_thumbnail(track_id, result.thumbnail) if result.thumbnail else ''
        audio_vec = ''
        try:
            from .audio_features import extract_features, serialize_vector
            audio_vec = serialize_vector(extract_features(target, result.duration))
        except Exception:
            log.debug('acoustic features skipped for %s', video_id, exc_info=True)
        with session_scope() as db:
            job = db.get(Job, job_id)
            track = db.get(Track, track_id)
            if job is None or track is None or job.status == 'cancelled':
                target.unlink(missing_ok=True)
                return 'cancel'
            previous = track.file_name
            track.file_name = final_name
            track.mime = result.mime
            track.size = target.stat().st_size
            track.status = 'ready'
            if audio_vec:
                track.audio_features = audio_vec
            track.title = result.title or track.title
            track.artist = result.artist or track.artist
            if result.album:
                track.album = result.album
            if result.duration:
                track.duration = result.duration
            if result.thumbnail:
                track.thumbnail_url = result.thumbnail
            if art_name:
                track.artwork_path = art_name
            if previous and previous != final_name and safe_file_name(previous):
                leftover = settings.music_dir / previous
                if leftover.is_file():
                    leftover.unlink()
            job.status = 'ready'
            job.progress = 100
            job.error = ''
            job.title = track.title
            job.artist = track.artist
            job.album = track.album
            job.finished_at = time.time()
            job.heartbeat_at = time.time()
        mark('permanent_processing_completed', job_id=job_id)
        log.info('stored %s as %s', video_id, final_name)
        return 'ok'
    except Cancelled:
        with session_scope() as db:
            job = db.get(Job, job_id)
            if job is not None and job.status != 'cancelled':
                job.status = 'cancelled'
                job.finished_at = time.time()
            track = db.get(Track, track_id)
            if track is not None and track.status != 'ready':
                track.status = 'missing'
        return 'cancel'
    except RateLimited as error:
        return _rate_limit(job_id, str(error))
    except AcquireError as error:
        _fail(job_id, str(error))
        return 'fail'
    finally:
        shutil.rmtree(work, ignore_errors=True)
        from .hybrid import cleanup
        try:
            with session_scope() as db:
                cleanup(db, job_id)
        except (OSError, SQLAlchemyError):
            log.warning('Original cleanup deferred for job %s', job_id)
        if settings.music_dir.exists():
            for leftover in settings.music_dir.glob(f'.{track_id}.*'):
                if leftover.name.endswith('.part'):
                    leftover.unlink(missing_ok=True)


def process_next() -> ProcessResult:
    """Implement `process next` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings = get_settings()
    recover_stale()
    job_id = claim_job()
    if not job_id:
        return ProcessResult(False, settings.job_delay_seconds)
    try:
        outcome = _run(job_id)
    except Exception as error:
        log.exception('download crashed')
        _fail(job_id, str(error) or 'Download failed.')
        outcome = 'fail'
    backoff = settings.rate_backoff_seconds if outcome == 'rate' else settings.job_delay_seconds
    return ProcessResult(True, backoff)


def worker_loop(stop: threading.Event) -> None:
    """Implement `worker loop` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from concurrent.futures import ThreadPoolExecutor
    log.info('download worker started')
    last_recovery = 0.0
    last_heartbeat = 0.0
    from .worker_health import heartbeat
    failures = 0
    # Claims enforce the global cap, including separately deployed workers.
    with ThreadPoolExecutor(max_workers=8, thread_name_prefix='muify-job') as pool:
        futures = set()

        def run_claimed(key):
            """Implement `run claimed` for download worker coordination. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
            try:
                outcome = _run(key)
            except Exception:
                log.exception('download task interrupted')
                try:
                    _fail(key, 'Download failed; inspect service logs or retry this job.')
                except Exception:
                    # Do not crash the scheduler or abandon this active record:
                    # periodic heartbeat recovery will requeue it after contention.
                    log.exception('could not record download failure; heartbeat recovery will retry')
                outcome = 'fail'
            stop.wait(get_settings().rate_backoff_seconds if outcome == 'rate' else get_settings().job_delay_seconds)

        while not stop.is_set():
            # Clear before checking SQLite so commits racing the claim wake the next pass.
            download_jobs_changed.clear()
            try:
                if time.monotonic()-last_heartbeat >= 5:
                    heartbeat()
                    last_heartbeat = time.monotonic()
                if time.monotonic()-last_recovery >= 30:
                    recover_stale()
                    last_recovery = time.monotonic()
                finished = {f for f in futures if f.done()}
                for future in finished:
                    try:
                        future.result()
                    except Exception:
                        log.exception('download task failed')
                futures -= finished
                if len(futures) < 8:
                    job_id = claim_job()
                    if job_id:
                        futures.add(pool.submit(run_claimed, job_id))
                        failures = 0
                        continue
                failures = 0
            except Exception:
                # A temporary SQLite lock must not kill the only queue consumer.
                failures += 1
                log.exception('download scheduler temporarily unavailable; retrying')
                try:
                    heartbeat('retrying')
                except Exception:
                    log.warning('worker heartbeat could not be saved during database contention')
                stop.wait(min(30, 2 ** min(failures-1, 5)))
                continue
            download_jobs_changed.wait(1)
    try:
        heartbeat('stopped')
    except Exception:
        log.warning('could not record worker shutdown')
    log.info('download worker stopped')
