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


_catalogue_worker = threading.local()
_catalogue_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix='muify-yt')
_catalogue_filters = {
    'songs': (12, _norm_song),
    'artists': (6, _norm_artist),
    'albums': (6, _norm_album),
}


def _search_catalogue(query: str, kind: str) -> list[dict]:
    from functools import partial

    from requests import Session
    from ytmusicapi import YTMusic

    # Each worker keeps its own client and HTTP connections across queries.
    if not hasattr(_catalogue_worker, 'client'):
        session = Session()
        session.request = partial(session.request, timeout=8)
        _catalogue_worker.client = YTMusic(requests_session=session)

    limit, normalize = _catalogue_filters[kind]
    results = _catalogue_worker.client.search(query, filter=kind, limit=limit)
    return [hit for hit in map(normalize, results) if hit]


def external_search(query: str, scope: str = '') -> dict:
    """Fetch the requested part of the catalogue on reusable workers."""
    kinds = {
        'songs': ('songs',),
        'details': ('artists', 'albums'),
    }.get(scope, tuple(_catalogue_filters))
    futures = {kind: _catalogue_pool.submit(_search_catalogue, query, kind) for kind in kinds}
    deadline = time.monotonic() + 12
    results = {}
    errors = []
    for kind, future in futures.items():
        try:
            results[kind] = future.result(timeout=max(0, deadline - time.monotonic()))
        except Exception as exc:
            future.cancel()
            errors.append(exc)
            log.warning('catalogue %s search failed: %s', kind, exc)
    if errors and not any(results.values()):
        raise errors[0]
    return results


_flights: dict[str, Future] = {}
_flight_lock = threading.Lock()


def _shared_external(key: str, query: str, scope: str) -> dict:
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
        payload = external_search(query, scope) if scope else external_search(query)
        flight.set_result(payload)
        return payload
    except BaseException as exc:
        flight.set_exception(exc)
        raise
    finally:
        with _flight_lock:
            if _flights.get(key) is flight:
                del _flights[key]


def cached_external(db: Session, query: str, scope: str = '') -> dict:
    query_key = ' '.join(query.casefold().split())
    key = f'{scope}\n{query_key}' if scope else query_key
    now = time.time()
    settings = get_settings()
    cache_keys = (key, query_key) if scope else (key,)
    for cache_key in cache_keys:
        row = db.get(SearchCache, cache_key)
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
    payload = _shared_external(key, query_key, scope)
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
