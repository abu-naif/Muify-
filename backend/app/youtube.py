"""Authorized audio acquisition.

The only URL passed to yt-dlp is built from a checked video id. Source audio is
kept when the browser can play it; otherwise ffmpeg writes MP3 at 192 kbps.
"""
from __future__ import annotations

from dataclasses import dataclass
import logging
import time
import shutil
import subprocess
from pathlib import Path

from .playback_timing import mark, span
from .config import get_settings
from .security import allowed_image_url, watch_url

log = logging.getLogger('muify.youtube')


class Cancelled(Exception):
    pass


class RateLimited(Exception):
    pass


class AcquireError(Exception):
    pass


@dataclass
class AcquireResult:
    path: Path
    mime: str
    title: str
    artist: str
    album: str
    duration: float
    thumbnail: str


def _ffmpeg() -> str | None:
    """Provide the internal `ffmpeg` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return shutil.which('ffmpeg')


def _run_ffmpeg(cmd: list[str], dest: Path) -> bool:
    """Provide the internal `run ffmpeg` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    tmp = dest.with_suffix(dest.suffix + '.part')
    try:
        subprocess.run(cmd + [str(tmp)], check=True, capture_output=True, text=True, timeout=300)
        if not tmp.exists() or tmp.stat().st_size <= 0:
            tmp.unlink(missing_ok=True)
            return False
        tmp.replace(dest)
        return True
    except (OSError, subprocess.SubprocessError) as error:
        log.warning('ffmpeg failed: %s', error)
        tmp.unlink(missing_ok=True)
        return False


def remux_progressive(source: Path, dest: Path) -> bool:
    """Implement `remux progressive` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    ffmpeg = _ffmpeg()
    if not ffmpeg:
        return False
    cmd = [
        ffmpeg, '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe', '-i', str(source),
        '-vn', '-c:a', 'copy',
        '-movflags', '+faststart',
        '-f', 'ipod',
    ]
    return _run_ffmpeg(cmd, dest)


def transcode_mp3(source: Path, dest: Path) -> bool:
    """Implement `transcode mp3` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    ffmpeg = _ffmpeg()
    if not ffmpeg:
        return False
    from .db import session_scope
    from .admin_settings import value
    with session_scope() as db:
        bitrate = value(db, 'audio_bitrate')
    cmd = [ffmpeg, '-y', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-i', str(source),
           '-threads', '1', '-vn', '-c:a', 'libmp3lame', '-b:a', str(bitrate)+'k', '-f', 'mp3']
    return _run_ffmpeg(cmd, dest)


def _public_message(error: Exception) -> str:
    """Provide the internal `public message` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    text = str(error).strip().splitlines()
    line = text[-1] if text else 'Could not download that song.'
    import re
    return re.sub(r'https?://[^\s<>]+', '[redacted URL]', line)[:240]


def _is_rate_limit(error: Exception) -> bool:
    """Provide the internal `is rate limit` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    message = str(error).lower()
    return '429' in message or 'too many requests' in message or 'rate-limited' in message or 'rate limited' in message


def _caused_by_cancel(error: BaseException | None) -> bool:
    """Provide the internal `caused by cancel` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        if isinstance(current, Cancelled):
            return True
        seen.add(id(current))
        current = current.__cause__ or current.__context__
    return False


def _move_into_place(source: Path, dest: Path) -> Path:
    """Provide the internal `move into place` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if source.resolve() == dest.resolve():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(source), dest)
    return dest


def normalize_audio(source: Path, dest_dir: Path, key: str) -> tuple[Path, str]:
    """Implement `normalize audio` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .conversions import conversion_slot
    with conversion_slot(dest_dir.name):
        return _normalize_audio(source, dest_dir, key)


def _normalize_audio(source: Path, dest_dir: Path, key: str) -> tuple[Path, str]:
    """Produce a browser-friendly file and return its path and MIME type."""
    ext = source.suffix.lower()
    settings = get_settings()
    from .db import session_scope
    from .admin_settings import value
    with session_scope() as db:
        audio_format = value(db, 'audio_format')
    if audio_format == 'mp3':
        dest = dest_dir / f'{key}.mp3'
        if source.resolve() == dest.resolve():
            staged = dest_dir / f'{key}.source.mp3'
            source.rename(staged)
            source = staged
        if transcode_mp3(source, dest):
            source.unlink(missing_ok=True)
            return dest, 'audio/mpeg'
        raise AcquireError('MP3 conversion failed. Check ffmpeg installation.')
    if ext in {'.m4a', '.mp4', '.aac'}:
        dest = dest_dir / f'{key}.m4a'
        staged = dest_dir / f'{key}.source{ext}'
        if source.resolve() != staged.resolve():
            shutil.move(str(source), staged)
            source = staged
        if remux_progressive(source, dest):
            if source.resolve() != dest.resolve():
                source.unlink(missing_ok=True)
            return dest, 'audio/mp4'
        if ext in {'.m4a', '.mp4'} and source.stat().st_size <= settings.max_bytes:
            return _move_into_place(source, dest), 'audio/mp4'
    if ext == '.mp3' and source.stat().st_size <= settings.max_bytes:
        dest = dest_dir / f'{key}.mp3'
        return _move_into_place(source, dest), 'audio/mpeg'
    dest = dest_dir / f'{key}.mp3'
    if transcode_mp3(source, dest):
        if source.resolve() != dest.resolve():
            source.unlink(missing_ok=True)
        return dest, 'audio/mpeg'
    raise AcquireError('Audio needs ffmpeg before it can be stored. Install ffmpeg and try again.')


def acquire(video_id: str, directory: Path, on_progress, is_cancelled) -> AcquireResult:
    """Implement `acquire` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    try:
        import yt_dlp
    except ImportError as error:
        raise AcquireError('yt-dlp is not installed.') from error

    from .db import session_scope
    from .admin_settings import value
    from .admin_ops import dir_size
    with session_scope() as db:
        limits = {key:value(db,key) for key in ('song_bytes','temporary_bytes','duration_seconds','download_timeout','download_rate','reserve_bytes')}
    started = time.monotonic()
    url = watch_url(video_id)
    directory.mkdir(parents=True, exist_ok=True)
    outtmpl = str(directory / f'{video_id}.%(ext)s')

    def hook(event: dict) -> None:
        """Implement `hook` for YouTube acquisition and media handling. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        if is_cancelled():
            raise Cancelled()
        if time.monotonic()-started > limits['download_timeout']:
            raise AcquireError('Download execution time limit reached.')
        if (event.get('downloaded_bytes') or 0) > limits['song_bytes']:
            raise AcquireError('Maximum song file size exceeded.')
        if dir_size(get_settings().temp_dir) > limits['temporary_bytes']:
            raise AcquireError('Temporary storage limit reached.')
        status = event.get('status')
        if status == 'downloading':
            total = event.get('total_bytes') or event.get('total_bytes_estimate') or 0
            done = event.get('downloaded_bytes') or 0
            if total:
                on_progress(min(85, int(done * 85 / total)), speed=event.get('speed') or 0, eta=event.get('eta') or 0)
        elif status == 'finished':
            on_progress(88)

    options = {
        'ratelimit': limits['download_rate'] or None,
        'max_filesize': limits['song_bytes'],
        'match_filter': lambda info, **kwargs: 'Maximum song duration exceeded.' if (info.get('duration') or 0) > limits['duration_seconds'] else None,
        'format': 'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best',
        'outtmpl': outtmpl,
        'noplaylist': True,
        'quiet': True,
        'no_warnings': True,
        'noprogress': True,
        'progress_hooks': [hook],
        'restrictfilenames': True,
        'socket_timeout': 30,
        'retries': 2,
        'fragment_retries': 2,
        'skip_download': False,
    }
    try:
        from . import hybrid
        source = None
        info = {}
        if hybrid.reusable(directory):
            source = hybrid.acquire_original({}, directory, limits, hook)
        if source is None:
            supported, prefer_140 = hybrid.preferences(directory)
            if supported:
                # Keep yt-dlp's default clients and webpage checks. The hybrid path
                # can only use progressive formats, so skip HLS and DASH here.
                progressive = {**options, 'extractor_args': {'youtube': {'skip': ['hls', 'dash']}}}
                with yt_dlp.YoutubeDL(progressive) as ydl:
                    try:
                        with span('extraction', job_id=directory.name, configuration='progressive', resolver='yt-dlp'):
                            info = ydl.extract_info(url, download=False) or {}
                    except yt_dlp.utils.DownloadError as error:
                        if _is_rate_limit(error) or _caused_by_cancel(error):
                            raise
                    try:
                        source = hybrid.acquire_original(
                            info, directory, limits, hook, supported, record_failure=False, prefer_140=prefer_140,
                        )
                    except AcquireError:
                        hybrid.fail_original(directory.name, 'resource_limit')
            if source is None:
                if is_cancelled():
                    raise Cancelled()
                with yt_dlp.YoutubeDL(options) as ydl:
                    if supported:
                        with span('extraction', job_id=directory.name, configuration='default', resolver='yt-dlp'):
                            info = ydl.extract_info(url, download=False) or {}
                        try:
                            source = hybrid.acquire_original(
                                info, directory, limits, hook, supported, prefer_140=prefer_140,
                            )
                        except AcquireError:
                            hybrid.fail_original(directory.name, 'resource_limit')
                        if source is None:
                            with span('fallback_download', job_id=directory.name):
                                ydl.process_info(info)
                    else:
                        with span('extraction_and_fallback_download', job_id=directory.name):
                            info = ydl.extract_info(url, download=True) or {}
    except Cancelled:
        raise
    except Exception as error:
        if _caused_by_cancel(error):
            raise Cancelled() from error
        if _is_rate_limit(error):
            raise RateLimited(_public_message(error)) from error
        raise AcquireError(_public_message(error)) from error

    if is_cancelled():
        raise Cancelled()

    if source is None:
        matches = [path for path in directory.glob(f'{video_id}.*') if path.is_file() and not path.name.endswith('.part')]
        if not matches:
            raise AcquireError('yt-dlp finished without an audio file.')
        source = max(matches, key=lambda path: path.stat().st_size)
    if source.stat().st_size <= 0:
        raise AcquireError('Downloaded file was empty.')

    mark("permanent_processing_started", job_id=directory.name)
    with span("normalize_audio", job_id=directory.name):
        path, mime = normalize_audio(source, directory, video_id)
    size = path.stat().st_size
    if size <= 0:
        path.unlink(missing_ok=True)
        raise AcquireError('Processed audio was empty.')
    if size > limits['song_bytes']:
        path.unlink(missing_ok=True)
        raise AcquireError(f'That audio is {size / 1024 / 1024:.1f} MB, over the storage limit.')

    artists = info.get('artists') or []
    if isinstance(artists, list):
        artist = ', '.join(str(item) for item in artists if item)
    else:
        artist = ''
    artist = artist or str(info.get('artist') or info.get('uploader') or info.get('creator') or '').strip()
    album = info.get('album') or ''
    if isinstance(album, dict):
        album = album.get('name') or ''
    thumbnail = allowed_image_url(str(info.get('thumbnail') or ''))
    try:
        duration = float(info.get('duration') or 0)
    except (TypeError, ValueError):
        duration = 0
    title = str(info.get('title') or '').strip() or (f'YouTube {video_id}' if info else '')
    return AcquireResult(
        path=path,
        mime=mime,
        title=title,
        artist=artist or ('Unknown artist' if info else ''),
        album=str(album or '').strip(),
        duration=duration,
        thumbnail=thumbnail,
    )


def save_thumbnail(track_id: str, url: str) -> str:
    """Store artwork locally. Returns the file name, or '' when it cannot be saved."""
    safe = allowed_image_url(url)
    if not safe:
        return ''
    try:
        import httpx
    except ImportError:
        return ''
    settings = get_settings()
    settings.artwork_dir.mkdir(parents=True, exist_ok=True)
    try:
        with httpx.Client(timeout=12, follow_redirects=False) as client:
            response = client.get(safe)
        final = allowed_image_url(str(response.url))
        if response.status_code != 200 or not final:
            return ''
        content = response.content
        if not content or len(content) > 2_000_000:
            return ''
    except Exception as error:
        log.info('artwork skipped: %s', error)
        return ''
    name = f'{track_id}.jpg'
    dest = settings.artwork_dir / name
    tmp = dest.with_suffix('.part')
    tmp.write_bytes(content)
    tmp.replace(dest)
    return name
