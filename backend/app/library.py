"""Library, queue, and playback records shared by the API and the worker."""
from __future__ import annotations

import shutil
import time
import uuid
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import get_settings
from .models import (
    Favourite,
    Follow,
    History,
    Job,
    LibraryItem,
    Playlist,
    PlaylistTrack,
    Track,
    User,
    UserSetting,
)
from .security import YOUTUBE_ID, allowed_image_url, artist_key, make_audio_token, parse_youtube_id, safe_file_name

ACTIVE = ('queued', 'downloading', 'processing')
STARTER_COUNT = 8
POPULAR_POOL = 20


def http_error(status: int, message: str) -> HTTPException:
    """Implement `http error` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return HTTPException(status_code=status, detail=message)


def music_path(file_name: str):
    """Implement `music path` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not safe_file_name(file_name):
        raise http_error(400, 'Invalid audio path.')
    root = get_settings().music_dir.resolve()
    path = (root / file_name).resolve()
    if path.parent != root:
        raise http_error(400, 'Invalid audio path.')
    return path


def artwork_file(track: Track):
    """Implement `artwork file` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    name = track.artwork_path
    if not safe_file_name(name):
        return None
    root = get_settings().artwork_dir.resolve()
    path = (root / name).resolve()
    if path.parent != root or not path.is_file():
        return None
    return path


def artwork_url(track: Track) -> str | None:
    """Implement `artwork url` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if track.artwork_path and safe_file_name(track.artwork_path):
        return f'/api/artwork/{track.id}'
    remote = allowed_image_url(track.thumbnail_url)
    return remote or None


def user_context(db: Session, user_id: str) -> tuple[set[str], set[str], dict[str, LibraryItem]]:
    """Implement `user context` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    items = db.scalars(select(LibraryItem).where(LibraryItem.user_id == user_id)).all()
    library = {item.track_id: item for item in items}
    favourites = set(db.scalars(select(Favourite.track_id).where(Favourite.user_id == user_id)).all())
    return set(library), favourites, library


def track_dict(track: Track, user_id: str, library_ids: set[str], favourite_ids: set[str], library: dict[str, LibraryItem]) -> dict:
    """Implement `track dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    item = library.get(track.id)
    stream = None
    if track.status == 'ready' and track.file_name:
        token = make_audio_token(track.id, user_id)
        stream = f'/api/stream/{track.id}?t={token}'
    return {
        'id': track.id,
        'videoId': track.video_id,
        'title': track.title,
        'artist': track.artist,
        'album': track.album,
        'artistId': track.artist_id,
        'albumId': track.album_id,
        'duration': track.duration,
        'artworkUrl': artwork_url(track),
        'status': track.status if track.file_name or track.status != 'ready' else 'missing',
        'bytes': track.size,
        'mime': track.mime,
        'playCount': item.play_count if item else 0,
        'lastPlayed': item.last_played if item else None,
        'inLibrary': track.id in library_ids,
        'favourite': track.id in favourite_ids,
        'streamUrl': stream,
        'createdAt': track.created_at,
    }


def dump_tracks(
    db: Session,
    user_id: str,
    tracks: list[Track],
    context: tuple[set[str], set[str], dict[str, LibraryItem]] | None = None,
) -> list[dict]:
    """Implement `dump tracks` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    library_ids, favourite_ids, library = context or user_context(db, user_id)
    return [track_dict(track, user_id, library_ids, favourite_ids, library) for track in tracks]


def playlist_summaries(db: Session, user_id: str) -> list[dict]:
    """Implement `playlist summaries` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.execute(
        select(
            Playlist.id,
            Playlist.name,
            Playlist.description,
            Playlist.created_at,
            func.count(PlaylistTrack.track_id),
        )
        .outerjoin(PlaylistTrack, PlaylistTrack.playlist_id == Playlist.id)
        .where(Playlist.user_id == user_id)
        .group_by(Playlist.id)
        .order_by(Playlist.created_at.desc())
    ).all()
    return [
        {
            'id': playlist_id,
            'name': name,
            'description': description,
            'createdAt': created_at,
            'count': int(count or 0),
            'artworkUrl': None,
            'tracks': [],
        }
        for playlist_id, name, description, created_at, count in rows
    ]


def job_dict(job: Job) -> dict:
    """Implement `job dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {
        'id': job.id,
        'trackId': job.track_id,
        'videoId': job.video_id,
        'userId': job.user_id,
        'status': job.status,
        'progress': job.progress,
        'attempts': job.attempts,
        'error': job.error,
        'title': job.title,
        'artist': job.artist,
        'album': job.album,
        'thumbnail': allowed_image_url(job.thumbnail_url) or None,
        'createdAt': job.created_at,
        'startedAt': job.started_at,
        'finishedAt': job.finished_at,
    }


def ensure_settings(db: Session, user_id: str) -> UserSetting:
    """Implement `ensure settings` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = db.get(UserSetting, user_id)
    if row:
        return row
    row = UserSetting(user_id=user_id, auto_download=1, volume=0.9)
    db.add(row)
    db.flush()
    return row


def seed_shelf(db: Session, user_id: str) -> None:
    """Give a listener who has never pressed play a sample of songs already stored."""
    owned = db.scalars(select(LibraryItem).where(LibraryItem.user_id == user_id)).all()
    if any(item.play_count for item in owned) or len(owned) >= STARTER_COUNT:
        return
    have = {item.track_id for item in owned}
    popular = db.execute(
        select(Track, func.coalesce(func.sum(LibraryItem.play_count), 0).label('plays'))
        .join(LibraryItem, LibraryItem.track_id == Track.id)
        .where(Track.status == 'ready')
        .group_by(Track.id)
        .order_by(func.sum(LibraryItem.play_count).desc())
        .limit(POPULAR_POOL)
    ).all()
    import random
    choices = [track for track, _plays in popular if track.id not in have]
    random.shuffle(choices)
    now = time.time()
    for track in choices[: STARTER_COUNT - len(owned)]:
        db.add(LibraryItem(
            id=uuid.uuid4().hex,
            user_id=user_id,
            track_id=track.id,
            play_count=0,
            last_played=None,
            created_at=now,
        ))
    db.flush()


def ready_count(db: Session) -> int:
    """Implement `ready count` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return int(db.scalar(select(func.count()).select_from(Track).where(Track.status == 'ready', Track.file_name != '')) or 0)


def _delete_track_files(track: Track) -> None:
    """Provide the internal `delete track files` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if track.file_name and safe_file_name(track.file_name):
        path = get_settings().music_dir / track.file_name
        if path.is_file():
            path.unlink()
    if track.artwork_path and safe_file_name(track.artwork_path):
        art = get_settings().artwork_dir / track.artwork_path
        if art.is_file():
            art.unlink()


def _purge_track(db: Session, track: Track) -> None:
    """Provide the internal `purge track` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    db.query(LibraryItem).filter(LibraryItem.track_id == track.id).delete()
    db.query(Favourite).filter(Favourite.track_id == track.id).delete()
    db.query(PlaylistTrack).filter(PlaylistTrack.track_id == track.id).delete()
    db.query(History).filter(History.track_id == track.id).delete()
    db.query(Job).filter(Job.track_id == track.id).delete()
    _delete_track_files(track)
    db.delete(track)


def effective_max_tracks(db: Session) -> int:
    """Return the configured song limit from Admin settings, falling back to MUIFY_MAX_TRACKS / 1000."""
    import json
    from .admin_models import AdminSetting
    row = db.get(AdminSetting, 'max_tracks')
    if row is not None:
        return int(json.loads(row.value))
    return get_settings().max_tracks


def enforce_cap(db: Session, *, room_for: int = 0) -> None:
    """Implement `enforce cap` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    limit = effective_max_tracks(db)
    if limit > 0 and ready_count(db) + max(0, room_for) > limit:
        raise http_error(507, 'Library capacity reached. Remove songs or increase Limit songs numbers in Admin → Limits & Quotas.')


def free_disk() -> int:
    """Implement `free disk` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    usage = shutil.disk_usage(get_settings().music_dir)
    return int(usage.free)


def resolve_video_id(payload: dict) -> str:
    """Implement `resolve video id` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    video_id = parse_youtube_id(str(payload.get('videoId') or payload.get('url') or ''))
    if not video_id or not YOUTUBE_ID.fullmatch(video_id):
        raise http_error(400, 'Use a YouTube song link or pick a song from search.')
    return video_id


def _fill_track_meta(track: Track, payload: dict) -> None:
    """Provide the internal `fill track meta` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    title = str(payload.get('title') or '').strip()
    artist = str(payload.get('artist') or '').strip()
    album = str(payload.get('album') or '').strip()
    if title and (not track.title or track.title in {'YouTube link', 'Untitled'}):
        track.title = title[:300]
    elif title and track.status != 'ready' and track.title != title:
        track.title = title[:300]
    if artist and (not track.artist or track.artist in {'Unknown artist', 'Ready to download'}):
        track.artist = artist[:300]
    elif artist and track.status != 'ready':
        track.artist = artist[:300]
    if album and not track.album:
        track.album = album[:300]
    if payload.get('artistId') and not track.artist_id:
        track.artist_id = str(payload['artistId'])[:80]
    if payload.get('albumId') and not track.album_id:
        track.album_id = str(payload['albumId'])[:80]
    try:
        duration = float(payload.get('duration') or 0)
    except (TypeError, ValueError):
        duration = 0
    if duration and not track.duration:
        track.duration = duration
    thumb = allowed_image_url(str(payload.get('thumbnail') or ''))
    if thumb and not track.thumbnail_url:
        track.thumbnail_url = thumb


def add_to_library(db: Session, user_id: str, track: Track) -> LibraryItem:
    """Implement `add to library` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    existing = db.scalar(
        select(LibraryItem).where(LibraryItem.user_id == user_id, LibraryItem.track_id == track.id)
    )
    if existing:
        return existing
    item = LibraryItem(
        id=uuid.uuid4().hex,
        user_id=user_id,
        track_id=track.id,
        play_count=0,
        last_played=None,
        created_at=time.time(),
    )
    db.add(item)
    db.flush()
    return item


def enqueue(db: Session, user: User, payload: dict, *, timing_request=None) -> tuple[Track, Job | None, bool]:
    """Create one job per video. Returns track, job, and whether a new job was created."""
    from .admin_limits import lock
    lock(db)
    video_id = resolve_video_id(payload)
    settings = get_settings()
    track = db.scalar(select(Track).where(Track.video_id == video_id))
    created_track = False
    if track is None:
        track = Track(
            id=uuid.uuid4().hex,
            video_id=video_id,
            title=str(payload.get('title') or 'YouTube link')[:300],
            artist=str(payload.get('artist') or 'Unknown artist')[:300],
            album=str(payload.get('album') or '')[:300],
            artist_id=str(payload.get('artistId') or '')[:80],
            album_id=str(payload.get('albumId') or '')[:80],
            duration=float(payload.get('duration') or 0) if _is_number(payload.get('duration')) else 0,
            thumbnail_url=allowed_image_url(str(payload.get('thumbnail') or '')),
            status='missing',
            created_at=time.time(),
        )
        db.add(track)
        db.flush()
        created_track = True
    else:
        _fill_track_meta(track, payload)
    add_to_library(db, user.id, track)

    def has_audio():
        path = music_path(track.file_name) if track.file_name else None
        return path and path.is_file() and path.stat().st_size > 0

    if track.status == 'ready' and has_audio():
        job = db.scalar(select(Job).where(Job.video_id == video_id))
        return track, job, False

    if track.file_name and not has_audio():
        track.status = 'missing'
        track.file_name = ''

    job = db.scalar(select(Job).where(Job.video_id == video_id))
    if job and job.status in ACTIVE:
        return track, job, False
    if job and job.status == 'ready' and track.status == 'ready':
        return track, job, False

    from .admin_limits import import_admission
    from .playback_timing import request_mark
    if timing_request is not None:
        request_mark(timing_request, "import_quota_started")
    import_admission(db, user, payload)
    pending = int(db.scalar(
        select(func.count()).select_from(Job).where(Job.user_id == user.id, Job.status.in_(ACTIVE))
    ) or 0)
    if pending >= settings.pending_limit and not (job and job.status in ACTIVE):
        raise http_error(429, f'Your download queue already has {settings.pending_limit} songs. Wait for some to finish.')

    if created_track or track.status != 'ready':
        if free_disk() < settings.min_free_bytes:
            raise http_error(507, 'Not enough free disk space to store more music.')
        if track.status != 'ready':
            enforce_cap(db, room_for=1)

    if timing_request is not None:
        request_mark(timing_request, "import_quota_completed")
    now = time.time()
    if job is None:
        job = Job(
            id=uuid.uuid4().hex,
            user_id=user.id,
            track_id=track.id,
            video_id=video_id,
            status='queued',
            progress=0,
            attempts=0,
            error='',
            title=track.title,
            artist=track.artist,
            album=track.album,
            thumbnail_url=track.thumbnail_url,
            created_at=now,
        )
        db.add(job)
        try:
            db.flush()
        except IntegrityError as error:
            db.rollback()
            raise http_error(409, 'That song is already queued.') from error
        created = True
    else:
        job.user_id = user.id
        job.track_id = track.id
        job.status = 'queued'
        job.progress = 0
        job.error = ''
        job.attempts = 0
        job.title = track.title
        job.artist = track.artist
        job.album = track.album
        job.thumbnail_url = track.thumbnail_url
        job.created_at = now
        job.started_at = None
        job.finished_at = None
        job.heartbeat_at = None
        created = True
    track.status = 'pending'
    from .admin_settings import audit
    audit(db, user.username, 'song.import', track.id)
    db.flush()
    db.info["download_job_queued"] = True
    return track, job, created


def _is_number(value) -> bool:
    """Provide the internal `is number` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    try:
        float(value)
        return True
    except (TypeError, ValueError):
        return False


def remove_from_library(db: Session, user_id: str, track_id: str) -> None:
    """Implement `remove from library` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    item = db.scalar(select(LibraryItem).where(LibraryItem.user_id == user_id, LibraryItem.track_id == track_id))
    if item is None:
        raise http_error(404, 'That song is not in your library.')
    db.delete(item)
    db.flush()
    still = db.scalar(select(func.count()).select_from(LibraryItem).where(LibraryItem.track_id == track_id))
    playlisted = db.scalar(select(func.count()).select_from(PlaylistTrack).where(PlaylistTrack.track_id == track_id))
    loved = db.scalar(select(func.count()).select_from(Favourite).where(Favourite.track_id == track_id))
    if still or playlisted or loved:
        return
    track = db.get(Track, track_id)
    if track is None:
        return
    active = db.scalar(select(Job.id).where(Job.track_id == track.id, Job.status.in_(ACTIVE)))
    if active:
        return
    _purge_track(db, track)


def mark_play(db: Session, user_id: str, track_id: str) -> History:
    """Implement `mark play` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track = db.get(Track, track_id)
    if track is None:
        raise http_error(404, 'Song not found.')
    item = add_to_library(db, user_id, track)
    now = time.time()
    item.play_count += 1
    item.last_played = now
    row = History(
        id=uuid.uuid4().hex,
        user_id=user_id,
        track_id=track_id,
        played_at=now,
        listened_seconds=0,
    )
    db.add(row)
    db.flush()
    return row


def add_listen_time(db: Session, user_id: str, history_id: str, seconds: float) -> None:
    """Implement `add listen time` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = db.get(History, history_id)
    if row is None or row.user_id != user_id:
        raise http_error(404, 'Play session not found.')
    import math
    if not math.isfinite(seconds) or seconds < 0:
        raise http_error(400, "Listening seconds must be finite and non-negative.")
    row.listened_seconds = max(row.listened_seconds, min(seconds, 60 * 60 * 3))
    from .admin_models import StreamLease
    lease = db.get(StreamLease, user_id+':'+row.track_id)
    if lease: lease.touched_at = time.time()
    from .models import User
    user = db.get(User,user_id)
    if user: user.last_activity = time.time()


def toggle_favourite(db: Session, user_id: str, track_id: str) -> bool:
    """Implement `toggle favourite` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_limits import lock
    lock(db)
    track = db.get(Track, track_id)
    if track is None:
        raise http_error(404, 'Song not found.')
    existing = db.scalar(select(Favourite).where(Favourite.user_id == user_id, Favourite.track_id == track_id))
    if existing:
        db.delete(existing)
        db.flush()
        return False
    check_favourite_quota(db, user_id)
    db.add(Favourite(id=uuid.uuid4().hex, user_id=user_id, track_id=track_id, created_at=time.time()))
    db.flush()
    return True


def follow_artist(db: Session, user_id: str, name: str) -> bool:
    """Implement `follow artist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    cleaned = ' '.join((name or '').split())
    if not cleaned or len(cleaned) > 200:
        raise http_error(400, 'Enter an artist name.')
    key = artist_key(cleaned)
    existing = db.scalar(select(Follow).where(Follow.user_id == user_id, Follow.artist_key == key))
    if existing:
        return True
    db.add(Follow(id=uuid.uuid4().hex, user_id=user_id, artist_key=key, artist_name=cleaned, created_at=time.time()))
    db.flush()
    return True


def unfollow_artist(db: Session, user_id: str, name: str) -> None:
    """Implement `unfollow artist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    key = artist_key(name)
    row = db.scalar(select(Follow).where(Follow.user_id == user_id, Follow.artist_key == key))
    if row:
        db.delete(row)


def is_following(db: Session, user_id: str, name: str) -> bool:
    """Implement `is following` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    key = artist_key(name)
    return db.scalar(select(Follow.id).where(Follow.user_id == user_id, Follow.artist_key == key)) is not None


def playlist_dict(db: Session, playlist: Playlist, user_id: str) -> dict:
    """Implement `playlist dict` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.execute(
        select(PlaylistTrack, Track)
        .join(Track, Track.id == PlaylistTrack.track_id)
        .where(PlaylistTrack.playlist_id == playlist.id)
        .order_by(PlaylistTrack.position.asc(), PlaylistTrack.created_at.asc())
    ).all()
    tracks = dump_tracks(db, user_id, [track for _link, track in rows])
    artwork = next((track['artworkUrl'] for track in tracks if track['artworkUrl']), None)
    return {
        'id': playlist.id,
        'name': playlist.name,
        'description': playlist.description,
        'createdAt': playlist.created_at,
        'count': len(tracks),
        'artworkUrl': artwork,
        'tracks': tracks,
    }


def create_playlist(db: Session, user_id: str, name: str, description: str = '') -> Playlist:
    """Implement `create playlist` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_limits import lock, quota
    from .models import User
    lock(db)
    maximum = quota(db, db.get(User, user_id), 'max_playlists')
    if maximum and db.scalar(select(func.count()).select_from(Playlist).where(Playlist.user_id==user_id)) >= maximum:
        raise http_error(429, 'Playlist quota reached.')
    cleaned = ' '.join((name or '').split())
    if not cleaned or len(cleaned) > 80:
        raise http_error(400, 'Give the playlist a name up to 80 characters.')
    if len(description) > 200:
        raise http_error(400, 'Description is too long.')
    row = Playlist(
        id=uuid.uuid4().hex,
        user_id=user_id,
        name=cleaned,
        description=description.strip(),
        created_at=time.time(),
    )
    db.add(row)
    db.flush()
    return row


def add_playlist_track(db: Session, user_id: str, playlist_id: str, track_id: str) -> None:
    """Implement `add playlist track` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    playlist = db.get(Playlist, playlist_id)
    if playlist is None or playlist.user_id != user_id:
        raise http_error(404, 'Playlist not found.')
    track = db.get(Track, track_id)
    if track is None:
        raise http_error(404, 'Song not found.')
    exists = db.scalar(
        select(PlaylistTrack).where(PlaylistTrack.playlist_id == playlist_id, PlaylistTrack.track_id == track_id)
    )
    if exists:
        return
    from .admin_limits import lock, quota
    from .models import User
    lock(db)
    maximum = quota(db, db.get(User, user_id), 'max_playlist_songs')
    if maximum and db.scalar(select(func.count()).select_from(PlaylistTrack).where(PlaylistTrack.playlist_id==playlist_id)) >= maximum:
        raise http_error(429, 'Playlist song quota reached.')
    position = int(db.scalar(
        select(func.coalesce(func.max(PlaylistTrack.position), -1)).where(PlaylistTrack.playlist_id == playlist_id)
    ) or -1) + 1
    db.add(PlaylistTrack(
        id=uuid.uuid4().hex,
        playlist_id=playlist_id,
        track_id=track_id,
        position=position,
        created_at=time.time(),
    ))
    db.flush()


def remove_playlist_track(db: Session, user_id: str, playlist_id: str, track_id: str) -> None:
    """Implement `remove playlist track` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    playlist = db.get(Playlist, playlist_id)
    if playlist is None or playlist.user_id != user_id:
        raise http_error(404, 'Playlist not found.')
    row = db.scalar(
        select(PlaylistTrack).where(PlaylistTrack.playlist_id == playlist_id, PlaylistTrack.track_id == track_id)
    )
    if row:
        db.delete(row)


def library_tracks(db: Session, user_id: str, limit: int | None = None, offset: int = 0) -> list[Track]:
    """Implement `library tracks` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    statement = (
        select(Track)
        .join(LibraryItem, LibraryItem.track_id == Track.id)
        .where(LibraryItem.user_id == user_id)
        .order_by(LibraryItem.play_count.desc(), func.coalesce(LibraryItem.last_played, 0).desc(), Track.title.asc())
    )
    if offset:
        statement = statement.offset(offset)
    if limit is not None:
        statement = statement.limit(limit)
    return list(db.execute(statement).scalars().all())


def greeting(now: datetime | None = None) -> str:
    """Implement `greeting` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    hour = (now or datetime.now()).hour
    if hour < 12:
        return 'Good morning'
    if hour < 18:
        return 'Good afternoon'
    return 'Good evening'


def stats_for(db: Session, user_id: str) -> dict:
    """Implement `stats for` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    plays = int(db.scalar(
        select(func.coalesce(func.sum(LibraryItem.play_count), 0)).where(LibraryItem.user_id == user_id)
    ) or 0)
    likes = int(db.scalar(select(func.count()).select_from(Favourite).where(Favourite.user_id == user_id)) or 0)
    tracks = int(db.scalar(select(func.count()).select_from(LibraryItem).where(LibraryItem.user_id == user_id)) or 0)
    listened = float(db.scalar(
        select(func.coalesce(func.sum(History.listened_seconds), 0)).where(History.user_id == user_id)
    ) or 0)
    return {
        'plays': plays,
        'likes': likes,
        'tracks': tracks,
        'listenedSeconds': listened,
    }


def download_counts(db: Session, user_id: str) -> dict:
    """Implement `download counts` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.execute(
        select(Job.status, func.count()).where(Job.user_id == user_id).group_by(Job.status)
    ).all()
    counts = {status: count for status, count in rows}
    active = sum(counts.get(status, 0) for status in ('downloading', 'processing'))
    return {
        'active': active,
        'queued': counts.get('queued', 0),
        'failed': counts.get('failed', 0) + counts.get('cancelled', 0),
        'completed': counts.get('ready', 0),
    }


_storage_at = 0.0
_storage_key = ''
_storage_value: dict | None = None


def storage_summary() -> dict:
    """Implement `storage summary` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global _storage_at, _storage_key, _storage_value
    settings = get_settings()
    key = str(settings.music_dir)
    now = time.monotonic()
    if _storage_value is not None and _storage_key == key and now - _storage_at < 60:
        return _storage_value
    usage = shutil.disk_usage(settings.music_dir)
    _storage_value = {
        'musicBytes': _dir_size(settings.music_dir),
        'artworkBytes': _dir_size(settings.artwork_dir),
        'diskFree': usage.free,
        'diskTotal': usage.total,
        'maxTracks': settings.max_tracks,
        'maxBytes': settings.max_bytes,
    }
    _storage_key = key
    _storage_at = now
    return _storage_value


def _dir_size(path) -> int:
    """Provide the internal `dir size` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not path.exists():
        return 0
    total = 0
    for item in path.iterdir():
        if item.is_file():
            total += item.stat().st_size
    return total


def check_favourite_quota(db, user_id):
    """Implement `check favourite quota` for shared library and playback domain rules. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_limits import lock, quota
    from .models import User
    lock(db)
    maximum = quota(db, db.get(User,user_id), 'max_favourites')
    if maximum and db.scalar(select(func.count()).select_from(Favourite).where(Favourite.user_id==user_id)) >= maximum:
        raise http_error(429, 'Favourite song quota reached.')
