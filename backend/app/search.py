"""Local library search plus YouTube Music catalogue search, cached for 30 minutes."""
from __future__ import annotations

import json
import logging
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from .config import get_settings
from .admin_settings import value as runtime_value
from .models import SearchCache, Track
from .security import allowed_image_url, parse_youtube_id

log = logging.getLogger('muify.search')


def _like(query: str) -> str:
    """Provide the internal `like` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    escaped = query.casefold().replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return f'%{escaped}%'


def search_local(db: Session, query: str, limit: int = 30) -> list[Track]:
    """Implement `search local` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    raw = (query or '').strip()
    if not raw:
        return []
    video_id = parse_youtube_id(raw)
    stmt = select(Track)
    if video_id:
        stmt = stmt.where(Track.video_id == video_id)
    else:
        pattern = _like(raw)
        stmt = stmt.where(or_(
            Track.title.ilike(pattern, escape='\\'),
            Track.artist.ilike(pattern, escape='\\'),
            Track.album.ilike(pattern, escape='\\'),
        ))
    stmt = stmt.order_by(Track.title.asc()).limit(limit)
    return list(db.scalars(stmt))


def _seconds(value) -> float:
    """Provide the internal `seconds` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value or '').strip()
    if not text:
        return 0
    parts = text.split(':')
    try:
        numbers = [int(part) for part in parts]
    except ValueError:
        return 0
    total = 0
    for part in numbers:
        total = total * 60 + part
    return float(total)


def _thumb(item: dict) -> str:
    """Provide the internal `thumb` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    thumbs = item.get('thumbnails') or []
    if isinstance(thumbs, list) and thumbs:
        url = thumbs[-1].get('url') if isinstance(thumbs[-1], dict) else ''
        return allowed_image_url(url)
    return ''


def _names(artists) -> tuple[str, str]:
    """Provide the internal `names` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not isinstance(artists, list):
        return '', ''
    names = []
    artist_id = ''
    for artist in artists:
        if isinstance(artist, dict):
            if artist.get('name'):
                names.append(str(artist['name']))
            if not artist_id and artist.get('id'):
                artist_id = str(artist['id'])
        elif artist:
            names.append(str(artist))
    return ', '.join(names), artist_id


def _norm_song(item: dict) -> dict | None:
    """Provide the internal `norm song` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    video_id = str(item.get('videoId') or '')
    if len(video_id) != 11:
        return None
    artist, artist_id = _names(item.get('artists'))
    album = item.get('album') or {}
    album_name = album.get('name') if isinstance(album, dict) else ''
    album_id = album.get('id') if isinstance(album, dict) else ''
    duration = item.get('duration_seconds')
    if duration is None:
        duration = _seconds(item.get('duration'))
    return {
        'videoId': video_id,
        'title': str(item.get('title') or 'Untitled'),
        'artist': artist or 'Unknown artist',
        'album': str(album_name or ''),
        'duration': float(duration or 0),
        'thumbnail': _thumb(item),
        'artistId': artist_id,
        'albumId': str(album_id or ''),
        'resultType': 'song',
    }


def _norm_artist(item: dict) -> dict | None:
    """Provide the internal `norm artist` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    artist_id = str(item.get('browseId') or item.get('artistId') or '')
    name = str(item.get('artist') or item.get('title') or '').strip()
    if not name:
        return None
    return {
        'videoId': '',
        'title': name,
        'artist': name,
        'album': '',
        'duration': 0,
        'thumbnail': _thumb(item),
        'artistId': artist_id,
        'albumId': '',
        'resultType': 'artist',
    }


def _norm_album(item: dict) -> dict | None:
    """Provide the internal `norm album` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    album_id = str(item.get('browseId') or '')
    title = str(item.get('title') or '').strip()
    if not title:
        return None
    artist, artist_id = _names(item.get('artists'))
    return {
        'videoId': '',
        'title': title,
        'artist': artist,
        'album': title,
        'duration': 0,
        'thumbnail': _thumb(item),
        'artistId': artist_id,
        'albumId': album_id,
        'resultType': 'album',
    }


def external_search(query: str) -> dict:
    """Query YouTube Music. Tests replace this function.

    Songs, artists, and albums are separate catalogue calls. Running them one
    after another is the slow part of search, so they run together. A partial
    failure still returns the calls that succeeded.
    """
    from ytmusicapi import YTMusic

    def one(kind: str, limit: int):
        # A client per call: YTMusic's session is not safe to share across threads.
        """Implement `one` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        return YTMusic().search(query, filter=kind, limit=limit)

    with ThreadPoolExecutor(max_workers=3, thread_name_prefix='muify-yt') as pool:
        songs_f = pool.submit(one, 'songs', 12)
        artists_f = pool.submit(one, 'artists', 6)
        albums_f = pool.submit(one, 'albums', 6)
        errors: list[BaseException] = []

        def take(future: Future):
            """Implement `take` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
            try:
                return future.result()
            except Exception as exc:
                errors.append(exc)
                log.warning('catalogue search failed: %s', exc)
                return []

        songs = take(songs_f)
        artists = take(artists_f)
        albums = take(albums_f)
    if errors and not songs and not artists and not albums:
        raise errors[0]
    return {
        'songs': [hit for hit in (_norm_song(item) for item in songs) if hit],
        'artists': [hit for hit in (_norm_artist(item) for item in artists) if hit],
        'albums': [hit for hit in (_norm_album(item) for item in albums) if hit],
    }


_flights: dict[str, Future] = {}
_flight_lock = threading.Lock()


def _shared_external(key: str) -> dict:
    """One catalogue fetch per query while several keystrokes are in flight."""
    with _flight_lock:
        flight = _flights.get(key)
        if flight is None:
            flight = Future()
            _flights[key] = flight
            owner = True
        else:
            owner = False
    if not owner:
        return flight.result(timeout=15)
    try:
        payload = _call_with_timeout(key)
        flight.set_result(payload)
        return payload
    except BaseException as exc:
        flight.set_exception(exc)
        raise
    finally:
        with _flight_lock:
            if _flights.get(key) is flight:
                del _flights[key]


def _call_with_timeout(query: str, timeout: float = 12) -> dict:
    """Provide the internal `call with timeout` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix='muify-search')
    future = pool.submit(external_search, query)
    try:
        return future.result(timeout=timeout)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def cached_external(db: Session, query: str) -> dict:
    """Implement `cached external` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    key = ' '.join(query.casefold().split())
    now = time.time()
    settings = get_settings()
    row = db.get(SearchCache, key)
    if row and now - row.fetched_at < settings.search_cache_seconds:
        try:
            payload = json.loads(row.payload)
            if isinstance(payload, dict):
                return payload
        except json.JSONDecodeError:
            pass
    # End the read transaction before the catalogue call so this request does
    # not hold a SQLite snapshot for the whole network wait.
    db.rollback()
    payload = _shared_external(key)
    blob = json.dumps(payload)
    # Cache contention must never invalidate the request's session. Use a
    # separate, non-waiting connection: cached results are optional, audio is not.
    from sqlalchemy.dialects.sqlite import insert
    from .db import get_engine
    try:
        with get_engine().begin() as connection:
            connection.exec_driver_sql('PRAGMA busy_timeout=0')
            try:
                statement=insert(SearchCache).values(cache_key=key,payload=blob,fetched_at=now)
                connection.execute(statement.on_conflict_do_update(index_elements=['cache_key'],
                    set_={'payload':blob,'fetched_at':now}))
            finally:
                connection.exec_driver_sql('PRAGMA busy_timeout=5000')
        if row:
            db.expire(row)
    except (IntegrityError, OperationalError):
        log.warning('search results returned without updating the cache')
    return payload


def song_from_link(video_id: str) -> dict:
    """Implement `song from link` for local and external catalogue search. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    thumb = allowed_image_url(f'https://i.ytimg.com/vi/{video_id}/hqdefault.jpg')
    return {
        'videoId': video_id,
        'title': 'YouTube link',
        'artist': 'Ready to download',
        'album': '',
        'duration': 0,
        'thumbnail': thumb,
        'artistId': '',
        'albumId': '',
        'resultType': 'song',
    }
