"""Hybrid next-song ranking with a fixed memory budget.

Song transitions and per-song listen counters are stored sparsely and updated
one edge at a time. A request scores only a capped candidate set: indexed
lookups for Markov edges, co-listens, and metadata, then one fetch of those
rows. The catalog and the listening history are never loaded whole.

There is no background recommender thread and no ML runtime. YouTube Music
radio runs on the request worker after the database transaction is released.
"""
from __future__ import annotations

from collections import Counter, OrderedDict
from dataclasses import dataclass
import hashlib
import json
import logging
import math
import re
import threading
import time
import uuid

from sqlalchemy import bindparam, func, select, text
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .audio_features import blend_vectors, cosine_similarity, parse_vector
from .db import session_scope
from .models import (
    CatalogSong,
    Favourite,
    Follow,
    History,
    LibraryItem,
    ListenEvent,
    ListenerStat,
    RecommendationCache,
    RecommendationState,
    SongTransition,
    Track,
)
from .search import _names, _seconds, _thumb
from .security import YOUTUBE_ID, allowed_image_url, artist_key, make_audio_token, safe_file_name

log = logging.getLogger('muify.recommend')

CACHE_TTL = 10 * 60
CACHE_MAX_ROWS = 200
CATALOG_MAX_ROWS = 2000
MEMORY_MAX = 32
PROVIDER_LIMIT = 12
HISTORY_WINDOW = 400
SESSION_GAP = 6 * 3600
SESSION_CONTEXT_WINDOW = 45 * 60
SESSION_CONTEXT_LIMIT = 4
DECAY_HALF_LIFE = 30 * 24 * 3600
REDISCOVER_COOLDOWN = 5 * 24 * 3600
ACOUSTIC_SCAN_LIMIT = 200
ACOUSTIC_LIMIT = 12
CANDIDATE_CAP = 48
MARKOV_LIMIT = 12
GLOBAL_LIMIT = 8
META_LIMIT = 8
CF_NEIGHBOURS = 24
CF_LIMIT = 12
CF_WINDOW = 180 * 24 * 3600
RECENT_LIMIT = 24
_PRUNE_EVERY = 32

WEIGHTS = {
    'markov': 1.35,
    'session': 0.65,
    'markov_global': 0.55,
    'collaborative': 0.90,
    'acoustic': 0.85,
    'metadata': 0.70,
    'preference': 0.50,
    'radio': 0.85,
    'related': 0.75,
}
EDGE_WEIGHT = {
    'manual': 3.0,
    'recommendation': 0.7,
    'queue': 0.35,
    'auto': 0.5,
}
COMPLETE_EDGE = 1.5
SKIP_EDGE = -1.35
PLAY_EDGE = 0.25
_STAT_FIELD = {'play': 'plays', 'skip': 'skips', 'complete': 'completes'}
_TOKEN = re.compile(r'[a-z0-9]+')
_STOP = {
    'the', 'a', 'an', 'and', 'feat', 'ft', 'official', 'video', 'audio',
    'lyric', 'lyrics', 'remaster', 'remastered', 'mix', 'edit',
}
_TRACK_COLUMNS = (
    Track.id, Track.video_id, Track.title, Track.artist, Track.album, Track.artist_id, Track.album_id,
    Track.genre, Track.duration, Track.thumbnail_url, Track.status, Track.file_name, Track.artwork_path,
    Track.size, Track.mime, Track.created_at, Track.audio_features,
)

_memory_lock = threading.Lock()
_memory: OrderedDict[str, tuple[float, str]] = OrderedDict()
_provider_lock = threading.Lock()
_provider_client = None
_write_count = 0
last_candidate_rows = 0


class RecommendError(ValueError):
    def __init__(self, status: int, message: str):
        self.status = status
        super().__init__(message)


@dataclass
class Seed:
    video_id: str
    track_id: str | None = None
    title: str = ''
    artist: str = ''
    album: str = ''
    artist_id: str = ''
    album_id: str = ''
    genre: str = ''
    duration: float = 0
    thumbnail: str = ''
    audio_features: tuple[float, ...] | None = None


def prune_caches() -> None:
    """Delete expired and overflow cache rows. Called on demand, not from a thread."""
    with session_scope() as db:
        _prune(db)


def record_event(
    db: Session,
    user_id: str,
    event_type: str,
    video_id: str = '',
    *,
    track_id: str | None = None,
    from_video_id: str = '',
    from_track_id: str | None = None,
    source: str = '',
    position: float = 0,
    duration: float = 0,
) -> ListenEvent:
    """Store one listening event and update that listener's sparse counters."""
    video_id, track_id = _resolve_song(db, video_id, track_id)
    from_video_id = _optional_video(from_video_id)
    if from_track_id and not from_video_id:
        from_video_id, from_track_id = _resolve_song(db, '', from_track_id)
    if not math.isfinite(position) or not math.isfinite(duration) or position < 0 or duration < 0:
        raise RecommendError(400, 'Position and duration must be finite and non-negative.')
    position = min(position, 60 * 60 * 3)
    duration = min(duration, 60 * 60 * 3)
    import_history(db, user_id)
    row = ListenEvent(
        id=uuid.uuid4().hex,
        user_id=user_id,
        track_id=track_id,
        video_id=video_id,
        event_type=event_type,
        from_track_id=from_track_id or None,
        from_video_id=from_video_id,
        source=source,
        position=position,
        duration=duration,
        created_at=time.time(),
    )
    db.add(row)
    delta = _edge_delta(event_type, source, position, duration)
    if delta is not None and from_video_id and video_id and from_video_id != video_id:
        _add_transition(db, user_id, from_video_id, video_id, delta)
    field = _STAT_FIELD.get(event_type)
    if field:
        _bump_stat(db, user_id, video_id, field)
    _invalidate(db, user_id)
    db.flush()
    return row


def list_events(db: Session, user_id: str, limit: int) -> list[dict]:
    rows = db.scalars(
        select(ListenEvent)
        .where(ListenEvent.user_id == user_id)
        .order_by(ListenEvent.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            'id': row.id,
            'type': row.event_type,
            'videoId': row.video_id,
            'trackId': row.track_id,
            'fromVideoId': row.from_video_id,
            'fromTrackId': row.from_track_id,
            'source': row.source,
            'position': row.position,
            'duration': row.duration,
            'createdAt': row.created_at,
        }
        for row in rows
    ]


def recommend_next(
    db: Session,
    user_id: str,
    *,
    track_id: str = '',
    video_id: str = '',
    exclude: list[str] | None = None,
    limit: int = 8,
) -> dict:
    """Rank the next songs for this listener and seed."""
    seed = resolve_seed(db, track_id, video_id)
    excluded = [item for item in (exclude or []) if item and item != seed.video_id]
    key = _cache_key(user_id, seed.video_id, limit, excluded)
    cached = _read_cache(key, user_id, db)
    if cached is not None:
        cached['cached'] = True
        return cached
    import_history(db, user_id)
    # Radio is network I/O. Commit first so SQLite is not held while it runs.
    db.commit()
    radio, related = fetch_provider_candidates(seed.video_id)
    payload = _rank(db, user_id, seed, radio, related, excluded, limit)
    _remember_catalog(db, [song for song in radio + related if song.get('title')])
    _write_cache(db, key, user_id, payload)
    payload['cached'] = False
    return payload


def resolve_seed(db: Session, track_id: str, video_id: str) -> Seed:
    track = None
    if track_id:
        track = db.get(Track, track_id)
        if track is None:
            raise RecommendError(404, 'Song not found.')
    video_id = _optional_video(video_id) if video_id else ''
    if track is not None and video_id and track.video_id != video_id:
        raise RecommendError(400, 'That song does not match the video id.')
    if track is None and video_id:
        track = db.scalar(select(Track).where(Track.video_id == video_id))
    if track is not None:
        return Seed(
            video_id=track.video_id,
            track_id=track.id,
            title=track.title,
            artist=track.artist,
            album=track.album,
            artist_id=track.artist_id,
            album_id=track.album_id,
            genre=track.genre,
            duration=track.duration,
            thumbnail=track.thumbnail_url,
            audio_features=parse_vector(getattr(track, 'audio_features', '')),
        )
    if not video_id:
        raise RecommendError(400, 'Choose a song to recommend from.')
    catalog = db.get(CatalogSong, video_id)
    if catalog is not None:
        return Seed(
            video_id=catalog.video_id,
            title=catalog.title,
            artist=catalog.artist,
            album=catalog.album,
            artist_id=catalog.artist_id,
            album_id=catalog.album_id,
            genre=catalog.genre,
            duration=catalog.duration,
            thumbnail=catalog.thumbnail_url,
        )
    return Seed(video_id=video_id)


def import_history(db: Session, user_id: str) -> None:
    """Fold a bounded slice of older plays into sparse edges, once per listener."""
    state = db.get(RecommendationState, user_id)
    if state is not None and state.history_imported:
        return
    rows = db.execute(
        select(History.played_at, History.listened_seconds, Track.video_id, Track.duration)
        .join(Track, Track.id == History.track_id)
        .where(History.user_id == user_id)
        .order_by(History.played_at.asc())
        .limit(HISTORY_WINDOW)
    ).all()
    previous = None
    for played_at, listened, video, duration in rows:
        if previous is not None:
            gap = played_at - previous[0]
            if 0 <= gap <= SESSION_GAP and previous[2] != video:
                heard = float(previous[1] or 0)
                length = float(previous[3] or 0)
                if length > 5 and heard < min(45, length * 0.3):
                    delta = SKIP_EDGE
                elif heard >= 90 or (length > 5 and heard >= length * 0.65):
                    delta = COMPLETE_EDGE * 0.8
                else:
                    delta = PLAY_EDGE
                _add_transition(db, user_id, previous[2], video, delta)
        previous = (played_at, listened, video, duration)
    now = time.time()
    if state is None:
        db.add(RecommendationState(user_id=user_id, history_imported=1, updated_at=now))
    else:
        state.history_imported = 1
        state.updated_at = now
    db.flush()


def fetch_provider_candidates(video_id: str) -> tuple[list[dict], list[dict]]:
    """Song radio plus the related-track shelf. One shared client, no worker pool."""
    if not YOUTUBE_ID.fullmatch(video_id or ''):
        return [], []
    try:
        with _provider_lock:
            client = _client()
            radio_payload = client.get_watch_playlist(videoId=video_id, radio=True, limit=PROVIDER_LIMIT)
            radio = normalize_watch(radio_payload, video_id)
            related_id = str(radio_payload.get('related') or '') if isinstance(radio_payload, dict) else ''
            related: list[dict] = []
            if related_id:
                related = normalize_related(client.get_song_related(related_id), video_id)
            if len(related) < 4:
                watch = client.get_watch_playlist(videoId=video_id, radio=False, limit=PROVIDER_LIMIT)
                related = _dedupe(related + normalize_watch(watch, video_id))
        return radio[:PROVIDER_LIMIT], related[:PROVIDER_LIMIT]
    except Exception:
        log.warning('provider recommendations failed for %s', video_id, exc_info=True)
        return [], []


def normalize_watch(payload, seed_video_id: str = '') -> list[dict]:
    tracks = payload.get('tracks') if isinstance(payload, dict) else payload
    return _dedupe(_songs(tracks), seed_video_id)


def normalize_related(payload, seed_video_id: str = '') -> list[dict]:
    sections = payload if isinstance(payload, list) else []
    songs: list[dict] = []
    for section in sections:
        if isinstance(section, dict):
            songs.extend(_songs(section.get('contents')))
        elif isinstance(section, list):
            songs.extend(_songs(section))
    return _dedupe(songs, seed_video_id)


def _client():
    global _provider_client
    if _provider_client is None:
        from functools import partial

        from requests import Session as Requests
        from ytmusicapi import YTMusic

        session = Requests()
        session.request = partial(session.request, timeout=6)
        _provider_client = YTMusic(requests_session=session)
    return _provider_client


def recommend_home(
    db: Session,
    user_id: str,
    *,
    exclude: list[str] | None = None,
    limit: int = 20,
) -> dict:
    """Multi-seed personalized Home feed blending recent mood, rediscoveries, and taste clusters."""
    excluded = [item for item in (exclude or []) if item]
    digest = hashlib.sha256(','.join(sorted(excluded)).encode()).hexdigest()[:12]
    key = f'home:{user_id}:{limit}:{digest}'
    cached = _read_cache(key, user_id, db)
    if cached is not None:
        cached['cached'] = True
        return cached
    import_history(db, user_id)
    seeds = _home_seeds(db, user_id)
    primary = seeds[0] if seeds else None
    radio: list[dict] = []
    related: list[dict] = []
    if primary is not None:
        db.commit()
        radio, related = fetch_provider_candidates(primary.video_id)
    payload = _rank_home(db, user_id, seeds, radio, related, excluded, limit)
    if radio or related:
        _remember_catalog(db, [song for song in radio + related if song.get('title')])
    _write_cache(db, key, user_id, payload)
    payload['cached'] = False
    return payload


def _rank(
    db: Session,
    user_id: str,
    seed: Seed,
    radio: list[dict],
    related: list[dict],
    excluded: list[str],
    limit: int,
) -> dict:
    now = time.time()
    markov, penalty = _personal_markov(db, user_id, seed.video_id, now)
    session_videos = _session_context_videos(db, user_id, seed.video_id, now)
    session_markov = _session_markov(db, user_id, session_videos, now)
    global_markov = _global_markov(db, user_id, seed.video_id, now)
    collaborative = _collaborative(db, user_id, seed)
    metadata_ids = _metadata_ids(db, seed)
    centroid = _session_acoustic_centroid(db, seed, session_videos)
    acoustic_ids = _acoustic_candidates(db, centroid, seed.video_id) if centroid else {}
    radio_scores = _rank_list(radio)
    related_scores = _rank_list(related)
    parts_of = {
        'markov': markov,
        'session': session_markov,
        'markov_global': global_markov,
        'collaborative': collaborative,
        'acoustic': acoustic_ids,
        'metadata': metadata_ids,
        'radio': radio_scores,
        'related': related_scores,
    }
    blocked = set(excluded)
    blocked.add(seed.video_id)
    videos = set().union(*(scores for scores in parts_of.values()))
    videos.difference_update(blocked)
    ordered = sorted(videos, key=lambda video: _pre_score(video, parts_of), reverse=True)[:CANDIDATE_CAP]
    songs = {}
    for song in radio + related:
        video = song.get('videoId') or ''
        if video in ordered:
            songs[video] = song
    if not ordered:
        return _payload(seed, [])
    hidden = _hidden_videos(db, ordered)
    ordered = [video for video in ordered if video not in hidden]
    known = _load_tracks(db, ordered)
    for row in known:
        songs[row.video_id] = {**songs.get(row.video_id, {}), **_song_from_row(row), '_row': row}
    missing = [video for video in ordered if not songs.get(video, {}).get('title')]
    for row in _load_catalog(db, missing):
        songs.setdefault(row.video_id, {}).update(_song_from_catalog(row))
    recent = _recent_videos(db, user_id)
    skips, completes = _stats_for(db, user_id, ordered)
    favourites, followed, artists = _taste(db, user_id, ordered, songs, now)
    ranked = []
    for video in ordered:
        song = songs.get(video) or {}
        if not song.get('title'):
            continue
        metadata = _metadata_score(seed, song)
        acoustic = _acoustic_score(centroid, song.get('_vector')) if centroid else 0.0
        parts = {
            'markov': markov.get(video, 0.0),
            'session': session_markov.get(video, 0.0),
            'markov_global': global_markov.get(video, 0.0),
            'collaborative': collaborative.get(video, 0.0),
            'acoustic': acoustic,
            'metadata': metadata,
            'preference': _preference_score(video, song, favourites, followed, artists),
            'radio': radio_scores.get(video, 0.0),
            'related': related_scores.get(video, 0.0),
        }
        score = sum(WEIGHTS[name] * value for name, value in parts.items())
        score *= _repetition(video, recent)
        score *= _skip_multiplier(video, skips, completes)
        score *= penalty.get(video, 1.0)
        if score <= 0.05:
            continue
        if not any(parts[name] > 0 for name in ('markov', 'session', 'markov_global', 'collaborative', 'acoustic', 'metadata', 'radio', 'related')):
            continue
        reasons = [
            name for name, value in sorted(parts.items(), key=lambda item: WEIGHTS[item[0]] * item[1], reverse=True)
            if WEIGHTS[name] * value >= 0.2
        ]
        ranked.append((score, reasons, video, song))
    ranked.sort(key=lambda item: item[0], reverse=True)
    chosen = _diversify(ranked, limit)
    return _payload(seed, _present(db, user_id, chosen))


def _home_seeds(db: Session, user_id: str) -> list[Seed]:
    """Pick up to 3 diverse seeds across recent plays and favourites so one song never hijacks Home."""
    recent_rows = db.execute(
        select(*_TRACK_COLUMNS)
        .join(History, History.track_id == Track.id)
        .where(History.user_id == user_id, Track.hidden == 0)
        .order_by(History.played_at.desc())
        .limit(16)
    ).all()
    fav_rows = db.execute(
        select(*_TRACK_COLUMNS)
        .join(Favourite, Favourite.track_id == Track.id)
        .where(Favourite.user_id == user_id, Track.hidden == 0)
        .order_by(Favourite.created_at.desc())
        .limit(8)
    ).all()
    seeds: list[Seed] = []
    seen_videos: set[str] = set()
    seen_artists: set[str] = set()
    for row in list(recent_rows) + list(fav_rows):
        if row.video_id in seen_videos:
            continue
        akey = artist_key(row.artist or '')
        if akey and akey in seen_artists and len(seeds) >= 1:
            continue
        seen_videos.add(row.video_id)
        if akey:
            seen_artists.add(akey)
        seeds.append(Seed(
            video_id=row.video_id,
            track_id=row.id,
            title=row.title,
            artist=row.artist,
            album=row.album,
            artist_id=row.artist_id,
            album_id=row.album_id,
            genre=row.genre,
            duration=row.duration,
            thumbnail=row.thumbnail_url,
            audio_features=parse_vector(getattr(row, 'audio_features', '')),
        ))
        if len(seeds) >= 3:
            break
    return seeds


def _rank_home(
    db: Session,
    user_id: str,
    seeds: list[Seed],
    radio: list[dict],
    related: list[dict],
    excluded: list[str],
    limit: int,
) -> dict:
    now = time.time()
    blocked = set(excluded)
    markov: dict[str, float] = {}
    collaborative: dict[str, float] = {}
    metadata_ids: dict[str, float] = {}
    penalty: dict[str, float] = {}
    seed_vectors: list[tuple[tuple[float, ...], float]] = []

    for idx, seed in enumerate(seeds):
        weight = 0.7 ** idx
        m_scores, m_pen = _personal_markov(db, user_id, seed.video_id, now)
        for v, s in m_scores.items():
            markov[v] = max(markov.get(v, 0.0), s * weight)
        for v, p in m_pen.items():
            penalty[v] = min(penalty.get(v, 1.0), p)
        for v, s in _collaborative(db, user_id, seed).items():
            collaborative[v] = max(collaborative.get(v, 0.0), s * weight)
        for v, s in _metadata_ids(db, seed).items():
            metadata_ids[v] = max(metadata_ids.get(v, 0.0), s * weight)
        if seed.audio_features:
            seed_vectors.append((seed.audio_features, weight))

    centroid = blend_vectors(seed_vectors) if seed_vectors else None
    acoustic_ids = _acoustic_candidates(db, centroid, '') if centroid else {}
    rediscover_ids = _rediscover_candidates(db, user_id, now)
    radio_scores = _rank_list(radio)
    related_scores = _rank_list(related)

    parts_of = {
        'markov': markov,
        'collaborative': collaborative,
        'acoustic': acoustic_ids,
        'metadata': metadata_ids,
        'radio': radio_scores,
        'related': related_scores,
    }
    videos = set().union(*(scores for scores in parts_of.values()), rediscover_ids.keys())
    videos.difference_update(blocked)

    # Cold-start fallback when user has no history yet: surface ready library tracks
    if not videos:
        fallback_rows = db.execute(
            select(Track.video_id)
            .where(Track.status == 'ready', Track.hidden == 0)
            .order_by(Track.created_at.desc())
            .limit(limit)
        ).all()
        videos = {r[0] for r in fallback_rows if r[0] and r[0] not in blocked}
        for v in videos:
            metadata_ids[v] = 0.3

    ordered = sorted(
        videos,
        key=lambda v: _pre_score(v, parts_of) + 0.8 * rediscover_ids.get(v, 0.0),
        reverse=True,
    )[:CANDIDATE_CAP]

    if not ordered:
        return {'seed': None, 'recommendations': []}
    hidden = _hidden_videos(db, ordered)
    ordered = [v for v in ordered if v not in hidden]
    songs: dict[str, dict] = {}
    for song in radio + related:
        video = song.get('videoId') or ''
        if video in ordered:
            songs[video] = song
    for row in _load_tracks(db, ordered):
        songs[row.video_id] = {**songs.get(row.video_id, {}), **_song_from_row(row), '_row': row}
    missing = [v for v in ordered if not songs.get(v, {}).get('title')]
    for row in _load_catalog(db, missing):
        songs.setdefault(row.video_id, {}).update(_song_from_catalog(row))

    recent = _recent_videos(db, user_id)
    skips, completes = _stats_for(db, user_id, ordered)
    favourites, followed, artists = _taste(db, user_id, ordered, songs, now)

    ranked = []
    for video in ordered:
        song = songs.get(video) or {}
        if not song.get('title'):
            continue
        meta_score = max((_metadata_score(seed, song) for seed in seeds), default=0.0)
        acoustic = _acoustic_score(centroid, song.get('_vector')) if centroid else 0.0
        rediscover = rediscover_ids.get(video, 0.0)
        parts = {
            'markov': markov.get(video, 0.0),
            'collaborative': collaborative.get(video, 0.0),
            'acoustic': acoustic,
            'metadata': meta_score,
            'preference': _preference_score(video, song, favourites, followed, artists),
            'radio': radio_scores.get(video, 0.0),
            'related': related_scores.get(video, 0.0),
        }
        score = sum(WEIGHTS[name] * value for name, value in parts.items()) + 0.95 * rediscover
        score *= _repetition(video, recent)
        score *= _skip_multiplier(video, skips, completes)
        score *= penalty.get(video, 1.0)
        if score <= 0.05:
            continue
        reasons = [
            name for name, value in sorted(parts.items(), key=lambda item: WEIGHTS[item[0]] * item[1], reverse=True)
            if WEIGHTS[name] * value >= 0.2
        ]
        if rediscover >= 0.35 and 'rediscover' not in reasons:
            reasons.insert(0, 'rediscover')
        ranked.append((score, reasons, video, song))

    ranked.sort(key=lambda item: item[0], reverse=True)
    # Balance familiar rediscoveries (up to 35%) with fresh/cluster picks
    max_rediscover = max(1, int(limit * 0.35))
    rediscover_pool = [item for item in ranked if 'rediscover' in item[1]]
    fresh_pool = [item for item in ranked if 'rediscover' not in item[1]]
    blended = _diversify(fresh_pool, limit)
    if rediscover_pool and len(blended) >= 3:
        picked_rediscover = _diversify(rediscover_pool, max_rediscover)
        merged: list[tuple] = []
        r_idx = 0
        f_idx = 0
        while len(merged) < limit and (f_idx < len(blended) or r_idx < len(picked_rediscover)):
            if len(merged) % 3 == 2 and r_idx < len(picked_rediscover):
                merged.append(picked_rediscover[r_idx])
                r_idx += 1
            elif f_idx < len(blended):
                merged.append(blended[f_idx])
                f_idx += 1
            elif r_idx < len(picked_rediscover):
                merged.append(picked_rediscover[r_idx])
                r_idx += 1
        chosen = merged[:limit]
    else:
        chosen = _diversify(ranked, limit)
    primary = seeds[0] if seeds else None
    return {
        'seed': {
            'trackId': primary.track_id,
            'videoId': primary.video_id,
            'title': primary.title,
            'artist': primary.artist,
        } if primary else None,
        'recommendations': _present(db, user_id, chosen),
    }


def _time_decay(updated_at: float | None, now: float, half_life: float = DECAY_HALF_LIFE) -> float:
    """Smooth exponential recency decay with a 25% long-term floor."""
    if not updated_at or updated_at <= 0:
        return 1.0
    age = max(0.0, now - float(updated_at))
    return 0.25 + 0.75 * math.exp(-math.log(2.0) * age / max(half_life, 1.0))


def _session_context_videos(db: Session, user_id: str, seed_video: str, now: float) -> list[str]:
    """Return up to 4 recent distinct video IDs played in the current listening session."""
    cutoff = now - SESSION_CONTEXT_WINDOW
    event_rows = db.execute(
        select(ListenEvent.video_id)
        .where(
            ListenEvent.user_id == user_id,
            ListenEvent.created_at >= cutoff,
            ListenEvent.event_type.in_(('play', 'complete', 'transition')),
            ListenEvent.video_id != seed_video,
        )
        .order_by(ListenEvent.created_at.desc())
        .limit(12)
    ).all()
    found: list[str] = []
    for (video,) in event_rows:
        if video and video != seed_video and video not in found:
            found.append(video)
            if len(found) >= SESSION_CONTEXT_LIMIT:
                return found
    if len(found) < SESSION_CONTEXT_LIMIT:
        hist_rows = db.execute(
            select(Track.video_id)
            .join(History, History.track_id == Track.id)
            .where(History.user_id == user_id, History.played_at >= cutoff, Track.video_id != seed_video)
            .order_by(History.played_at.desc())
            .limit(12)
        ).all()
        for (video,) in hist_rows:
            if video and video != seed_video and video not in found:
                found.append(video)
                if len(found) >= SESSION_CONTEXT_LIMIT:
                    break
    return found


def _session_markov(db: Session, user_id: str, session_videos: list[str], now: float) -> dict[str, float]:
    """Aggregate time-decayed transitions from recent songs in the current session."""
    if not session_videos:
        return {}
    recency = [0.55, 0.30, 0.15, 0.10]
    weight_by_from = {video: recency[i] for i, video in enumerate(session_videos[:len(recency)])}
    rows = db.execute(
        select(SongTransition.from_video_id, SongTransition.to_video_id, SongTransition.weight, SongTransition.updated_at)
        .where(
            SongTransition.user_id == user_id,
            SongTransition.from_video_id.in_(list(weight_by_from)),
            SongTransition.weight > 0,
        )
        .order_by(SongTransition.weight.desc())
        .limit(24)
    ).all()
    scores: dict[str, float] = {}
    for from_vid, to_vid, weight, updated_at in rows:
        if not to_vid or to_vid in weight_by_from:
            continue
        decayed = float(weight) * _time_decay(updated_at, now) * weight_by_from.get(from_vid, 0.1)
        scores[to_vid] = scores.get(to_vid, 0.0) + decayed
    return _unit(scores)


def _session_acoustic_centroid(db: Session, seed: Seed, session_videos: list[str]) -> tuple[float, ...] | None:
    """Blend seed acoustic vector (70%) with recent session vectors (30%)."""
    weighted: list[tuple[tuple[float, ...], float]] = []
    if seed.audio_features:
        weighted.append((seed.audio_features, 0.70))
    if session_videos:
        rows = db.execute(
            select(Track.video_id, Track.audio_features)
            .where(Track.video_id.in_(session_videos), Track.audio_features != '')
        ).all()
        by_video = {v: parse_vector(raw) for v, raw in rows}
        recency = [0.16, 0.08, 0.04, 0.02]
        for idx, vid in enumerate(session_videos[:len(recency)]):
            vec = by_video.get(vid)
            if vec:
                weighted.append((vec, recency[idx]))
    return blend_vectors(weighted)


def _acoustic_candidates(db: Session, centroid: tuple[float, ...], exclude_video: str) -> dict[str, float]:
    """Find top acoustically similar stored tracks using bounded cosine similarity."""
    rows = db.execute(
        select(Track.video_id, Track.audio_features)
        .where(Track.audio_features != '', Track.hidden == 0, Track.video_id != exclude_video)
        .order_by(Track.created_at.desc())
        .limit(ACOUSTIC_SCAN_LIMIT)
    ).all()
    scored: list[tuple[float, str]] = []
    for video, raw in rows:
        vec = parse_vector(raw)
        sim = _acoustic_score(centroid, vec)
        if sim > 0.0:
            scored.append((sim, video))
    scored.sort(reverse=True)
    return {video: sim for sim, video in scored[:ACOUSTIC_LIMIT]}


def _acoustic_score(centroid: tuple[float, ...] | None, candidate: tuple[float, ...] | None) -> float:
    if not centroid or not candidate:
        return 0.0
    raw = cosine_similarity(centroid, candidate)
    if raw <= 0.65:
        return 0.0
    return (raw - 0.65) / 0.35


def _rediscover_candidates(db: Session, user_id: str, now: float) -> dict[str, float]:
    """Liked or frequently played library tracks not played recently (>= 5 days ago)."""
    cutoff = now - REDISCOVER_COOLDOWN
    rows = db.execute(
        select(Track.video_id, LibraryItem.play_count, LibraryItem.last_played)
        .join(LibraryItem, LibraryItem.track_id == Track.id)
        .where(
            LibraryItem.user_id == user_id,
            Track.hidden == 0,
            Track.status == 'ready',
            LibraryItem.play_count >= 2,
            (LibraryItem.last_played.is_(None)) | (LibraryItem.last_played <= cutoff),
        )
        .order_by(LibraryItem.play_count.desc())
        .limit(16)
    ).all()
    fav_rows = db.execute(
        select(Track.video_id)
        .join(Favourite, Favourite.track_id == Track.id)
        .where(Favourite.user_id == user_id, Track.hidden == 0, Track.status == 'ready')
        .limit(20)
    ).all()
    fav_set = {r[0] for r in fav_rows if r[0]}
    raw: dict[str, float] = {}
    for video, plays, _last in rows:
        if video:
            raw[video] = math.log1p(float(plays or 0)) + (1.2 if video in fav_set else 0.0)
    for video in fav_set:
        if video not in raw:
            raw[video] = 1.0
    return _unit(raw)


def _personal_markov(db: Session, user_id: str, video_id: str, now: float | None = None) -> tuple[dict[str, float], dict[str, float]]:
    now = now or time.time()
    rows = db.execute(
        select(SongTransition.to_video_id, SongTransition.weight, SongTransition.updated_at)
        .where(
            SongTransition.user_id == user_id,
            SongTransition.from_video_id == video_id,
            SongTransition.weight > 0,
        )
        .order_by(SongTransition.weight.desc())
        .limit(MARKOV_LIMIT)
    ).all()
    penalty_rows = db.execute(
        select(SongTransition.to_video_id, SongTransition.weight)
        .where(
            SongTransition.user_id == user_id,
            SongTransition.from_video_id == video_id,
            SongTransition.weight < 0,
        )
        .order_by(SongTransition.weight.asc())
        .limit(8)
    ).all()
    positive = _unit({video: float(weight) * _time_decay(updated_at, now) for video, weight, updated_at in rows})
    penalty = {video: 0.3 if weight <= -1 else 0.55 for video, weight in penalty_rows}
    return positive, penalty


def _global_markov(db: Session, user_id: str, video_id: str, now: float | None = None) -> dict[str, float]:
    now = now or time.time()
    rows = db.execute(
        select(SongTransition.to_video_id, func.sum(SongTransition.weight), func.max(SongTransition.updated_at))
        .where(
            SongTransition.from_video_id == video_id,
            SongTransition.user_id != user_id,
            SongTransition.weight > 0,
        )
        .group_by(SongTransition.to_video_id)
        .order_by(func.sum(SongTransition.weight).desc())
        .limit(GLOBAL_LIMIT)
    ).all()
    return _unit({
        video: float(weight) * _time_decay(updated_at, now)
        for video, weight, updated_at in rows
        if weight and float(weight) > 0
    })


def _collaborative(db: Session, user_id: str, seed: Seed) -> dict[str, float]:
    """Co-listen counts for a few recent neighbours. The database aggregates; no matrix is built."""
    if not seed.track_id:
        return {}
    cutoff = time.time() - CF_WINDOW
    neighbours = db.execute(
        select(History.user_id)
        .where(History.track_id == seed.track_id, History.user_id != user_id, History.played_at >= cutoff)
        .group_by(History.user_id)
        .order_by(func.max(History.played_at).desc())
        .limit(CF_NEIGHBOURS)
    ).all()
    ids = [row[0] for row in neighbours]
    if not ids:
        return {}
    rows = db.execute(
        select(Track.video_id, func.count(func.distinct(History.user_id)))
        .select_from(History)
        .join(Track, Track.id == History.track_id)
        .where(
            History.user_id.in_(ids),
            History.played_at >= cutoff,
            Track.video_id != seed.video_id,
        )
        .group_by(Track.video_id)
        .order_by(func.count(func.distinct(History.user_id)).desc())
        .limit(CF_LIMIT)
    ).all()
    raw = {video: float(users) / math.log(2 + float(users)) for video, users in rows if video and users}
    return _unit(raw)


def _metadata_ids(db: Session, seed: Seed) -> dict[str, float]:
    found: dict[str, float] = {}

    def take(query, floor: float) -> None:
        for video in db.scalars(query):
            if video and video not in found:
                found[video] = floor

    if seed.artist_id:
        take(select(Track.video_id).where(Track.artist_id == seed.artist_id, Track.video_id != seed.video_id).limit(META_LIMIT), 0.8)
    if seed.artist:
        take(select(Track.video_id).where(Track.artist == seed.artist, Track.video_id != seed.video_id).limit(META_LIMIT), 0.75)
        take(
            select(CatalogSong.video_id).where(CatalogSong.artist == seed.artist, CatalogSong.video_id != seed.video_id).limit(META_LIMIT),
            0.7,
        )
    if seed.album:
        take(select(Track.video_id).where(Track.album == seed.album, Track.video_id != seed.video_id).limit(META_LIMIT), 0.65)
    if seed.genre:
        take(select(Track.video_id).where(Track.genre == seed.genre, Track.video_id != seed.video_id).limit(META_LIMIT), 0.4)
    return found


def _taste(db: Session, user_id: str, videos: list[str], songs: dict[str, dict], now: float | None = None):
    now = now or time.time()
    favourites: set[str] = set()
    if videos:
        favourites = set(db.scalars(
            select(Track.video_id)
            .join(Favourite, Favourite.track_id == Track.id)
            .where(Favourite.user_id == user_id, Track.video_id.in_(videos))
        ))
    keys = {artist_key((songs.get(video) or {}).get('artist') or '') for video in videos}
    keys.discard('')
    followed: set[str] = set()
    if keys:
        followed = set(db.scalars(
            select(Follow.artist_key).where(Follow.user_id == user_id, Follow.artist_key.in_(keys))
        ))
    top_rows = db.execute(
        select(Track.artist, LibraryItem.play_count, LibraryItem.last_played)
        .join(LibraryItem, LibraryItem.track_id == Track.id)
        .where(LibraryItem.user_id == user_id, LibraryItem.play_count > 0)
        .order_by(LibraryItem.play_count.desc())
        .limit(30)
    ).all()
    weights: dict[str, float] = {}
    for artist, plays, last_played in top_rows:
        key = artist_key(artist or '')
        if key:
            decayed = float(plays or 0) * _time_decay(last_played, now)
            weights[key] = weights.get(key, 0.0) + decayed
    top = max(weights.values(), default=0.0)
    if top:
        weights = {key: value / top for key, value in weights.items()}
    return favourites, followed, weights


def _recent_videos(db: Session, user_id: str) -> list[str]:
    rows = db.execute(
        select(Track.video_id)
        .join(History, History.track_id == Track.id)
        .where(History.user_id == user_id)
        .order_by(History.played_at.desc())
        .limit(RECENT_LIMIT)
    ).all()
    return [row[0] for row in rows if row[0]]


def _stats_for(db: Session, user_id: str, videos: list[str]) -> tuple[dict[str, int], dict[str, int]]:
    if not videos:
        return {}, {}
    rows = db.execute(
        select(ListenerStat.video_id, ListenerStat.skips, ListenerStat.completes)
        .where(ListenerStat.user_id == user_id, ListenerStat.video_id.in_(videos))
    ).all()
    skips = {video: int(skipped or 0) for video, skipped, _finished in rows}
    completes = {video: int(finished or 0) for video, _skipped, finished in rows}
    return skips, completes


def _load_tracks(db: Session, videos: list[str]):
    global last_candidate_rows
    if not videos:
        last_candidate_rows = 0
        return []
    rows = db.execute(select(*_TRACK_COLUMNS).where(Track.video_id.in_(videos))).all()
    last_candidate_rows = len(rows)
    return rows


def _load_catalog(db: Session, videos: list[str]):
    if not videos:
        return []
    return db.execute(
        select(
            CatalogSong.video_id, CatalogSong.title, CatalogSong.artist, CatalogSong.album,
            CatalogSong.artist_id, CatalogSong.album_id, CatalogSong.genre, CatalogSong.duration,
            CatalogSong.thumbnail_url,
        ).where(CatalogSong.video_id.in_(videos))
    ).all()


def _hidden_videos(db: Session, videos: list[str]) -> set[str]:
    if not videos:
        return set()
    statement = text(
        'SELECT video_id FROM tracks WHERE hidden = 1 AND video_id IN :videos'
    ).bindparams(bindparam('videos', expanding=True))
    return {row[0] for row in db.execute(statement, {'videos': videos})}


def _present(db: Session, user_id: str, chosen: list[tuple]) -> list[dict]:
    rows = [song['_row'] for _score, _reasons, _video, song in chosen if song.get('_row') is not None]
    ids = [row.id for row in rows]
    library = {}
    favourites: set[str] = set()
    if ids:
        library = {
            item.track_id: item
            for item in db.scalars(select(LibraryItem).where(LibraryItem.user_id == user_id, LibraryItem.track_id.in_(ids)))
        }
        favourites = set(db.scalars(
            select(Favourite.track_id).where(Favourite.user_id == user_id, Favourite.track_id.in_(ids))
        ))
    presented = []
    for score, reasons, video, song in chosen:
        row = song.get('_row')
        if row is not None:
            track = _public_track(row, user_id, library.get(row.id), row.id in favourites)
        else:
            track = _external_track(song)
        presented.append({
            'videoId': video,
            'trackId': track.get('id') or None,
            'title': track.get('title') or song.get('title') or '',
            'artist': track.get('artist') or song.get('artist') or '',
            'album': track.get('album') or song.get('album') or '',
            'duration': track.get('duration') or song.get('duration') or 0,
            'thumbnail': song.get('thumbnail') or track.get('artworkUrl') or '',
            'inLibrary': bool(track.get('inLibrary')),
            'status': track.get('status') or 'external',
            'score': round(score, 4),
            'reasons': reasons,
            'track': track,
            '_artist': track.get('artist') or song.get('artist') or '',
        })
    for item in presented:
        item.pop('_artist', None)
    return presented


def _diversify(ranked: list[tuple], limit: int) -> list[tuple]:
    """MMR-style diversity re-ranking across artist, album adjacency, and acoustic redundancy."""
    chosen: list[tuple] = []
    counts: Counter = Counter()
    pool = list(ranked)
    last_album = ''
    last_vector: tuple[float, ...] | None = None
    while pool and len(chosen) < limit:
        window = pool[:30]
        best_at = 0
        best_score = -1.0
        for index, item in enumerate(window):
            song = item[3]
            artist = artist_key(song.get('artist') or '')
            adjusted = item[0] * (0.64 ** counts[artist])
            album = artist_key(song.get('album') or '')
            if album and album == last_album:
                adjusted *= 0.86
            vec = song.get('_vector')
            if last_vector and vec and cosine_similarity(last_vector, vec) > 0.97:
                adjusted *= 0.88
            if adjusted > best_score:
                best_score = adjusted
                best_at = index
        pick = pool.pop(best_at)
        picked_song = pick[3]
        counts[artist_key(picked_song.get('artist') or '')] += 1
        last_album = artist_key(picked_song.get('album') or '')
        last_vector = picked_song.get('_vector')
        chosen.append(pick)
    return chosen


def _pre_score(video: str, parts_of: dict[str, dict[str, float]]) -> float:
    return sum(WEIGHTS[name] * scores.get(video, 0.0) for name, scores in parts_of.items())


def _preference_score(video_id: str, song: dict, favourites: set[str], followed: set[str], artists: dict[str, float]) -> float:
    score = 0.0
    if video_id in favourites:
        score += 1.0
    artist = artist_key(song.get('artist') or '')
    if artist and artist in followed:
        score += 0.8
    if artist and artist in artists:
        score += 0.35 + 0.45 * artists[artist]
    return min(score, 1.6) / 1.6


def _metadata_score(seed: Seed, song: dict) -> float:
    score = 0.0
    if seed.artist_id and song.get('artistId') and seed.artist_id == song.get('artistId'):
        score += 1.0
    elif seed.artist and artist_key(seed.artist) == artist_key(song.get('artist') or ''):
        score += 1.0
    if seed.album and artist_key(seed.album) == artist_key(song.get('album') or ''):
        score += 0.7
    if seed.genre and artist_key(seed.genre) == artist_key(song.get('genre') or ''):
        score += 0.45
    duration = float(song.get('duration') or 0)
    if seed.duration > 5 and duration > 5:
        ratio = min(seed.duration, duration) / max(seed.duration, duration)
        if ratio >= 0.85:
            score += 0.15
    left = _tokens(seed.title)
    right = _tokens(song.get('title') or '')
    if left and right:
        score += 0.35 * (len(left & right) / len(left | right))
    return min(score / 1.5, 1.0)


def _repetition(video_id: str, recent: list[str]) -> float:
    if not recent:
        return 1.0
    count = recent.count(video_id)
    if count >= 4:
        return 0.0
    if video_id == recent[0]:
        return 0.22
    if count == 3:
        return 0.3
    if count == 2:
        return 0.5
    if count == 1:
        return 0.78
    return 1.0


def _skip_multiplier(video_id: str, skips: dict[str, int], completes: dict[str, int]) -> float:
    skipped = skips.get(video_id, 0)
    finished = completes.get(video_id, 0)
    if skipped >= 3 and skipped > finished:
        return 0.12
    if skipped >= 1 and skipped > finished:
        return 0.4
    return 1.0


def _rank_list(songs: list[dict]) -> dict[str, float]:
    if not songs:
        return {}
    scores = {}
    last = max(len(songs) - 1, 1)
    for index, song in enumerate(songs):
        video = song.get('videoId') or ''
        if video and video not in scores:
            scores[video] = 1.0 - (index / last) * 0.65
    return scores


def _songs(items) -> list[dict]:
    if not isinstance(items, list):
        return []
    return [song for song in (_song_from_provider_item(item) for item in items) if song]


def _song_from_provider_item(item: dict) -> dict | None:
    if not isinstance(item, dict):
        return None
    video_id = str(item.get('videoId') or '')
    if not YOUTUBE_ID.fullmatch(video_id):
        return None
    artist, artist_id = _names(item.get('artists'))
    if not artist and item.get('artist'):
        artist = str(item.get('artist'))
    album = item.get('album') or {}
    if isinstance(album, dict):
        album_name = str(album.get('name') or '')
        album_id = str(album.get('id') or '')
    else:
        album_name, album_id = str(album or ''), ''
    duration = item.get('duration_seconds')
    if duration is None:
        duration = _seconds(item.get('duration') if item.get('duration') is not None else item.get('length'))
    thumbs = item.get('thumbnails') if isinstance(item.get('thumbnails'), list) else item.get('thumbnail')
    thumbnail = _thumb({'thumbnails': thumbs}) if isinstance(thumbs, list) else ''
    return {
        'videoId': video_id,
        'title': str(item.get('title') or 'Untitled'),
        'artist': artist or 'Unknown artist',
        'album': album_name,
        'artistId': artist_id,
        'albumId': album_id,
        'duration': float(duration or 0),
        'thumbnail': thumbnail,
        'genre': str(item.get('genre') or ''),
    }


def _dedupe(songs: list[dict], seed_video_id: str = '') -> list[dict]:
    found: list[dict] = []
    seen: set[str] = set()
    for song in songs:
        video = song.get('videoId') or ''
        if not video or video == seed_video_id or video in seen:
            continue
        seen.add(video)
        found.append(song)
    return found


def _song_from_row(row) -> dict:
    return {
        'videoId': row.video_id,
        'title': row.title,
        'artist': row.artist,
        'album': row.album,
        'artistId': row.artist_id,
        'albumId': row.album_id,
        'genre': row.genre,
        'duration': row.duration,
        'thumbnail': row.thumbnail_url,
        'trackId': row.id,
        'status': row.status,
        '_vector': parse_vector(getattr(row, 'audio_features', '')),
    }


def _song_from_catalog(row) -> dict:
    return {
        'videoId': row.video_id,
        'title': row.title,
        'artist': row.artist,
        'album': row.album,
        'artistId': row.artist_id,
        'albumId': row.album_id,
        'genre': row.genre,
        'duration': row.duration,
        'thumbnail': row.thumbnail_url,
    }


def _public_track(row, user_id: str, library, favourite: bool) -> dict:
    stream = None
    if row.status == 'ready' and row.file_name:
        stream = f'/api/stream/{row.id}?t={make_audio_token(row.id, user_id)}'
    artwork = f'/api/artwork/{row.id}' if row.artwork_path and safe_file_name(row.artwork_path) else (allowed_image_url(row.thumbnail_url) or None)
    return {
        'id': row.id,
        'videoId': row.video_id,
        'title': row.title,
        'artist': row.artist,
        'album': row.album,
        'artistId': row.artist_id,
        'albumId': row.album_id,
        'duration': row.duration,
        'artworkUrl': artwork,
        'status': row.status if row.file_name or row.status != 'ready' else 'missing',
        'bytes': row.size,
        'mime': row.mime,
        'playCount': library.play_count if library is not None else 0,
        'lastPlayed': library.last_played if library is not None else None,
        'inLibrary': library is not None,
        'favourite': favourite,
        'streamUrl': stream,
        'createdAt': row.created_at,
    }


def _external_track(song: dict) -> dict:
    return {
        'id': '',
        'videoId': song.get('videoId') or '',
        'title': song.get('title') or 'Untitled',
        'artist': song.get('artist') or 'Unknown artist',
        'album': song.get('album') or '',
        'artistId': song.get('artistId') or '',
        'albumId': song.get('albumId') or '',
        'duration': float(song.get('duration') or 0),
        'artworkUrl': song.get('thumbnail') or None,
        'status': 'external',
        'inLibrary': False,
        'favourite': False,
        'streamUrl': None,
        'playCount': 0,
        'lastPlayed': None,
    }


def _payload(seed: Seed, recommendations: list[dict]) -> dict:
    return {
        'seed': {
            'trackId': seed.track_id,
            'videoId': seed.video_id,
            'title': seed.title,
            'artist': seed.artist,
        },
        'recommendations': recommendations,
    }


def _edge_delta(event_type: str, source: str, position: float = 0.0, duration: float = 0.0) -> float | None:
    if event_type == 'transition':
        return EDGE_WEIGHT.get(source, 0.8)
    if event_type == 'complete':
        if duration > 5 and position > 0:
            ratio = min(1.0, position / duration)
            return COMPLETE_EDGE + (0.25 if ratio >= 0.85 else 0.0)
        return COMPLETE_EDGE
    if event_type == 'skip':
        if duration > 5 and position >= 0:
            ratio = min(1.0, position / duration)
            if ratio < 0.15:
                return SKIP_EDGE * 1.2
            if ratio >= 0.5:
                return SKIP_EDGE * 0.6
        return SKIP_EDGE
    if event_type == 'play':
        return PLAY_EDGE
    return None


def _add_transition(db: Session, user_id: str, from_video: str, to_video: str, delta: float) -> None:
    now = time.time()
    statement = sqlite_insert(SongTransition).values(
        id=uuid.uuid4().hex,
        user_id=user_id,
        from_video_id=from_video,
        to_video_id=to_video,
        weight=delta,
        hits=1,
        updated_at=now,
    )
    statement = statement.on_conflict_do_update(
        index_elements=['user_id', 'from_video_id', 'to_video_id'],
        set_={
            'weight': SongTransition.weight + delta,
            'hits': SongTransition.hits + 1,
            'updated_at': now,
        },
    )
    db.execute(statement)


def _bump_stat(db: Session, user_id: str, video_id: str, field: str) -> None:
    now = time.time()
    values = {'user_id': user_id, 'video_id': video_id, 'plays': 0, 'skips': 0, 'completes': 0, 'updated_at': now}
    values[field] = 1
    statement = sqlite_insert(ListenerStat).values(**values)
    statement = statement.on_conflict_do_update(
        index_elements=['user_id', 'video_id'],
        set_={field: getattr(ListenerStat, field) + 1, 'updated_at': now},
    )
    db.execute(statement)


def _resolve_song(db: Session, video_id: str, track_id: str | None) -> tuple[str, str | None]:
    track = None
    if track_id:
        track = db.get(Track, track_id)
        if track is None:
            raise RecommendError(404, 'Song not found.')
    if video_id:
        video_id = _optional_video(video_id)
        if not video_id:
            raise RecommendError(400, 'Use a YouTube song id.')
    if track is not None and video_id and track.video_id != video_id:
        raise RecommendError(400, 'That song does not match the video id.')
    if track is not None:
        return track.video_id, track.id
    if not video_id:
        raise RecommendError(400, 'Name the song this event is about.')
    return video_id, None


def _optional_video(value: str) -> str:
    value = (value or '').strip()
    if not value:
        return ''
    if not YOUTUBE_ID.fullmatch(value):
        raise RecommendError(400, 'Use a YouTube song id.')
    return value


def _tokens(value: str) -> set[str]:
    return {token for token in _TOKEN.findall((value or '').casefold()) if len(token) > 1 and token not in _STOP}


def _unit(scores: dict[str, float]) -> dict[str, float]:
    if not scores:
        return {}
    top = max(scores.values())
    if top <= 0:
        return {}
    return {key: value / top for key, value in scores.items() if value > 0}


def _remember_catalog(db: Session, songs: list[dict]) -> None:
    now = time.time()
    for song in songs:
        video = song.get('videoId') or ''
        title = song.get('title') or ''
        if not YOUTUBE_ID.fullmatch(video) or not title:
            continue
        statement = sqlite_insert(CatalogSong).values(
            video_id=video,
            title=title[:300],
            artist=(song.get('artist') or '')[:300],
            album=(song.get('album') or '')[:300],
            artist_id=(song.get('artistId') or '')[:80],
            album_id=(song.get('albumId') or '')[:80],
            genre=(song.get('genre') or '')[:80],
            duration=float(song.get('duration') or 0),
            thumbnail_url=song.get('thumbnail') or '',
            updated_at=now,
        )
        statement = statement.on_conflict_do_update(
            index_elements=['video_id'],
            set_={
                'title': title[:300],
                'artist': (song.get('artist') or '')[:300],
                'album': (song.get('album') or '')[:300],
                'artist_id': (song.get('artistId') or '')[:80],
                'album_id': (song.get('albumId') or '')[:80],
                'genre': (song.get('genre') or '')[:80],
                'duration': float(song.get('duration') or 0),
                'thumbnail_url': song.get('thumbnail') or '',
                'updated_at': now,
            },
        )
        db.execute(statement)


def _cache_key(user_id: str, video_id: str, limit: int, exclude: list[str]) -> str:
    digest = hashlib.sha256(','.join(sorted(exclude)).encode()).hexdigest()[:12]
    return f'{user_id}:{video_id}:{limit}:{digest}'


def _read_cache(key: str, user_id: str, db: Session) -> dict | None:
    now = time.time()
    with _memory_lock:
        hit = _memory.get(key)
        if hit and now - hit[0] < CACHE_TTL:
            _memory.move_to_end(key)
            blob = hit[1]
        else:
            blob = ''
            if hit:
                _memory.pop(key, None)
    if blob:
        payload = json.loads(blob)
        return payload if isinstance(payload, dict) else None
    row = db.get(RecommendationCache, key)
    if row is None or row.user_id != user_id or now - row.fetched_at >= CACHE_TTL:
        return None
    try:
        payload = json.loads(row.payload)
    except json.JSONDecodeError:
        return None
    if not isinstance(payload, dict):
        return None
    _remember_memory(key, row.payload)
    return json.loads(row.payload)


def _write_cache(db: Session, key: str, user_id: str, payload: dict) -> None:
    global _write_count
    stored = {item: value for item, value in payload.items() if item != 'cached'}
    blob = json.dumps(stored)
    now = time.time()
    statement = sqlite_insert(RecommendationCache).values(
        cache_key=key, user_id=user_id, payload=blob, fetched_at=now,
    )
    statement = statement.on_conflict_do_update(
        index_elements=['cache_key'],
        set_={'payload': blob, 'fetched_at': now, 'user_id': user_id},
    )
    db.execute(statement)
    _remember_memory(key, blob)
    _write_count += 1
    if _write_count % _PRUNE_EVERY == 0:
        _prune(db)


def _remember_memory(key: str, blob: str) -> None:
    with _memory_lock:
        _memory[key] = (time.time(), blob)
        _memory.move_to_end(key)
        while len(_memory) > MEMORY_MAX:
            _memory.popitem(last=False)


def _invalidate(db: Session, user_id: str) -> None:
    db.query(RecommendationCache).filter(RecommendationCache.user_id == user_id).delete(synchronize_session=False)
    prefixes = (f'{user_id}:', f'home:{user_id}:')
    with _memory_lock:
        for key in [item for item in _memory if item.startswith(prefixes)]:
            _memory.pop(key, None)


def _prune(db: Session) -> None:
    cutoff = time.time() - CACHE_TTL
    db.execute(text('DELETE FROM recommendation_cache WHERE fetched_at < :cutoff'), {'cutoff': cutoff})
    total = int(db.scalar(select(func.count()).select_from(RecommendationCache)) or 0)
    extra = total - CACHE_MAX_ROWS
    if extra > 0:
        db.execute(text(
            'DELETE FROM recommendation_cache WHERE cache_key IN ('
            'SELECT cache_key FROM recommendation_cache ORDER BY fetched_at ASC LIMIT :extra)'
        ), {'extra': extra})
    catalog = int(db.scalar(select(func.count()).select_from(CatalogSong)) or 0)
    overflow = catalog - CATALOG_MAX_ROWS
    if overflow > 0:
        db.execute(text(
            'DELETE FROM catalog_songs WHERE video_id IN ('
            'SELECT video_id FROM catalog_songs ORDER BY updated_at ASC LIMIT :overflow)'
        ), {'overflow': overflow})
