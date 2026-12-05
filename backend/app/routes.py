"""HTTP API. Same-origin cookies, no mock catalogue."""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import get_settings
from .db import commit_session, get_db
from .library import (
    ACTIVE,
    add_listen_time,
    add_playlist_track,
    artwork_file,
    create_playlist,
    download_counts,
    dump_tracks,
    enqueue,
    ensure_settings,
    follow_artist,
    greeting,
    http_error,
    is_following,
    job_dict,
    library_tracks,
    mark_play,
    music_path,
    playlist_dict,
    playlist_summaries,
    remove_from_library,
    remove_playlist_track,
    seed_shelf,
    stats_for,
    storage_summary,
    toggle_favourite,
    track_dict,
    unfollow_artist,
    user_context,
)
from .models import Favourite, Follow, History, Job, LibraryItem, PlaybackPosition, Playlist, PlaylistTrack, PushSubscription, Track, User
from .playback_timing import request_mark
from .updates import frontend_revision, vapid_public_key
from .search import cached_external, search_local, song_from_link
from .security import (
    SESSION_COOKIE,
    SESSION_MAX_AGE,
    hash_password,
    make_audio_token,
    new_session_token,
    normalize_username,
    parse_youtube_id,
    verify_audio_token,
    verify_password,
)

log = logging.getLogger('muify.api')
def visible_tracks(request: Request, db: Session = Depends(get_db)):
    """Handle the `visible tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from sqlalchemy import event
    from sqlalchemy.orm import with_loader_criteria
    def criteria(state):
        """Handle the `criteria` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        if state.is_select:
            state.statement = state.statement.options(with_loader_criteria(Track, Track.hidden == 0))
    request_mark(request, "visibility_auth_started")
    actor = load_user(request, db)
    request_mark(request, "visibility_auth_completed")
    if actor and actor.role in ('admin', 'superadmin'):
        yield
        return
    event.listen(db, 'do_orm_execute', criteria)
    try:
        yield
    finally:
        event.remove(db, 'do_orm_execute', criteria)

def subscription_access(request: Request, db: Session = Depends(get_db)):
    """Handle the `subscription access` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    public = {'/api/signup','/api/login','/api/logout','/api/me','/api/health','/api/version','/api/updates','/api/push/key','/api/push/subscribe'}
    if request.url.path in public:
        return
    request_mark(request, "subscription_auth_started")
    user = load_user(request,db)
    request_mark(request, "subscription_auth_completed")
    if user is None and request.url.path.startswith(('/api/stream/','/api/artwork/')):
        user_id = verify_audio_token(request.url.path.rsplit('/',1)[-1],request.query_params.get('t',''))
        user = db.get(User,user_id) if user_id else None
    if user is None: raise http_error(401,'Sign in to use Muify.')
    from .subscriptions import require_access
    request_mark(request, "membership_started")
    require_access(db,user)
    request_mark(request, "membership_completed")

router = APIRouter(prefix='/api', dependencies=[Depends(subscription_access),Depends(visible_tracks)])
ID_RE_LENGTH = 32


def load_user(request: Request, db: Session) -> User | None:
    """Handle the `load user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .models import Session as SessionRow
    token = request.cookies.get(SESSION_COOKIE) or ''
    if len(token) < 20 or token.startswith('sha256:'):
        return None
    digest = 'sha256:' + hashlib.sha256(token.encode()).hexdigest()
    user = db.execute(
        select(User)
        .join(SessionRow, SessionRow.user_id == User.id)
        .where(SessionRow.token.in_((token, digest)))
    ).scalar_one_or_none()
    from .admin_auth import allowed_account
    if user is None or not allowed_account(user):
        return None
    row = db.get(SessionRow, digest) or db.get(SessionRow, token)
    if row is not None and row.expires_at < time.time() + 365 * 24 * 60 * 60:
        row.expires_at = time.time() + SESSION_MAX_AGE
    return user


def require_user(request: Request, db: Session = Depends(get_db)) -> User:
    """Handle the `require user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    request_mark(request, 'endpoint_auth_started')
    user = load_user(request, db)
    if user is None:
        raise http_error(401, 'Sign in to use your library.')
    request_mark(request, 'authentication_completed')
    return user


def _cookie_secure(request: Request) -> bool:
    """Provide the internal `cookie secure` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    forwarded = (request.headers.get('x-forwarded-proto') or '').split(',')[0].strip().lower()
    if forwarded == 'https' or request.url.scheme == 'https':
        return True
    host = (request.headers.get('host') or '').split(':')[0].lower()
    return host not in {'', 'localhost', '127.0.0.1', 'testserver'}


def _attach_session(response: JSONResponse, request: Request, token: str) -> JSONResponse:
    """Provide the internal `attach session` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite='lax',
        secure=_cookie_secure(request),
        path='/',
    )
    return response


def refresh_session_cookie(request: Request, response) -> None:
    """Keep the browser cookie alive for as long as the account stays signed in."""
    token = request.cookies.get(SESSION_COOKIE) or ''
    if len(token) < 20 or token.startswith('sha256:'):
        return
    if any(SESSION_COOKIE in item for item in response.headers.getlist('set-cookie')):
        return
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite='lax',
        secure=_cookie_secure(request),
        path='/',
    )


def _user_payload(user: User, db: Session) -> dict:
    """Provide the internal `user payload` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .subscriptions import public_payload
    return {'id': user.id, 'username': user.username, 'displayName': user.display_name, 'role': user.role, 'email': user.email, 'avatarUrl': user.avatar_url,
            'subscription': public_payload(db,user)}


def _check_id(value: str) -> str:
    """Provide the internal `check id` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if len(value) != ID_RE_LENGTH or any(ch not in '0123456789abcdef' for ch in value):
        raise http_error(404, 'Not found.')
    return value


def _present_hits(db: Session, user_id: str, hits: list[dict], context=None) -> list[dict]:
    """Provide the internal `present hits` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    video_ids = [hit.get('videoId') for hit in hits if hit.get('videoId')]
    found: dict[str, Track] = {}
    if video_ids:
        rows = db.scalars(select(Track).where(Track.video_id.in_(video_ids))).all()
        found = {row.video_id: row for row in rows}
    library_ids, favourite_ids, library = context or user_context(db, user_id)
    output = []
    for hit in hits:
        item = dict(hit)
        track = found.get(item.get('videoId') or '')
        if track is not None:
            item['available'] = track.status == 'ready' and bool(track.file_name)
            item['trackId'] = track.id
            item['status'] = track.status
            item['track'] = track_dict(track, user_id, library_ids, favourite_ids, library)
        else:
            item['available'] = False
            item['trackId'] = None
            item['status'] = 'missing'
            item['track'] = None
        output.append(item)
    return output


def _can_hear(db: Session, user_id: str, track_id: str) -> bool:
    """Provide the internal `can hear` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if db.scalar(select(LibraryItem.id).where(LibraryItem.user_id == user_id, LibraryItem.track_id == track_id)):
        return True
    if db.scalar(select(Favourite.id).where(Favourite.user_id == user_id, Favourite.track_id == track_id)):
        return True
    playlist_ids = select(Playlist.id).where(Playlist.user_id == user_id)
    return db.scalar(
        select(PlaylistTrack.id).where(PlaylistTrack.track_id == track_id, PlaylistTrack.playlist_id.in_(playlist_ids))
    ) is not None


@router.get('/health')
def health(db: Session = Depends(get_db)):
    """Handle the `health` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings = get_settings()
    from .worker_health import status as worker_status
    return {'ok': True, 'build': settings.build, 'subscriptionApiVersion': 1, 'embeddedWorker': settings.embed_worker, 'downloadWorker': worker_status(db), 'maxTracks': settings.max_tracks, 'maxBytes': settings.max_bytes}


@router.get('/version')
def version():
    """Handle the `version` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'build': get_settings().build, 'revision': frontend_revision()}


@router.get('/updates')
async def updates(request: Request):
    """Handle the `updates` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    async def events():
        """Handle the `events` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        last = None
        shutdown = request.app.state.shutting_down
        while not shutdown.is_set():
            current = frontend_revision()
            if current != last:
                last = current
                yield f"data: {json.dumps({'revision': current})}\n\n"
            else:
                yield "event: ping\ndata: {}\n\n"
            try:
                await asyncio.wait_for(shutdown.wait(), timeout=2)
            except TimeoutError:
                continue

    return StreamingResponse(events(), media_type='text/event-stream', headers={
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
    })


@router.get('/push/key')
def push_key():
    """Handle the `push key` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'publicKey': vapid_public_key()}


@router.post('/push/subscribe')
def push_subscribe(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `push subscribe` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    endpoint = str(payload.get('endpoint') or '')
    keys = payload.get('keys') if isinstance(payload.get('keys'), dict) else {}
    p256dh = str(keys.get('p256dh') or '')
    auth = str(keys.get('auth') or '')
    if not endpoint.startswith('https://') or len(endpoint) > 2000 or not p256dh or not auth:
        raise http_error(400, 'That push subscription is not valid.')
    row = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == endpoint))
    if row is None:
        db.add(PushSubscription(
            id=uuid.uuid4().hex,
            user_id=user.id,
            endpoint=endpoint,
            p256dh=p256dh[:200],
            auth=auth[:200],
            created_at=time.time(),
        ))
    else:
        row.user_id = user.id
        row.p256dh = p256dh[:200]
        row.auth = auth[:200]
    return {'ok': True}


@router.post('/signup')
def signup(payload: dict, request: Request, db: Session = Depends(get_db)):
    """Handle the `signup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_limits import registration
    registration(db, str(payload.get('invitation') or ''))
    username = normalize_username(str(payload.get('username') or ''))
    password = str(payload.get('password') or '')
    display = str(payload.get('displayName') or '').strip()
    if not username:
        raise http_error(400, 'Use 3–24 letters, numbers, or underscores for the username.')
    if len(password) < 8 or len(password) > 200:
        raise http_error(400, 'Use a password of at least 8 characters.')
    if len(display) > 40:
        raise http_error(400, 'Name is too long.')
    from .subscription_api import account_fields
    extra = account_fields({k:payload[k] for k in ('email','avatarUrl') if k in payload})
    user = User(
        **extra,
        id=uuid.uuid4().hex,
        username=username,
        display_name=display or username,
        password_hash=hash_password(password),
        created_at=time.time(),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        raise http_error(409, 'That username is already taken.') from error
    ensure_settings(db, user.id)
    from .subscriptions import ensure
    ensure(db,user.id)
    token = _issue(db, user.id)
    response = JSONResponse({'user': _user_payload(user, db)}, status_code=201)
    return _attach_session(response, request, token)


@router.post('/login')
def login(payload: dict, request: Request, db: Session = Depends(get_db)):
    """Handle the `login` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_auth import take_rate, client_key, login_event, allowed_account
    from .admin_settings import value
    if not take_rate('login:'+client_key(request), value(db, 'login_attempts'), 900):
        raise http_error(429, 'Too many login attempts. Try again in 15 minutes.')
    username = normalize_username(str(payload.get('username') or ''))
    password = str(payload.get('password') or '')
    if not username or not password:
        raise http_error(400, 'Enter your username and password.')
    user = db.scalar(select(User).where(User.username == username))
    stored = user.password_hash if user else hash_password('placeholder-pass')
    if user is None or not verify_password(password, stored) or not allowed_account(user):
        login_event(username, False)
        raise http_error(401, 'Username or password is incorrect.')
    if user.totp_secret:
        from .totp import verify
        from .admin_limits import lock
        lock(db)
        db.refresh(user)
        step = verify(user.totp_secret, payload.get('otp'), user.totp_last_step)
        if step is None:
            db.rollback()
            login_event(username, False)
            raise http_error(401, 'Enter a valid authenticator code.')
        user.totp_last_step = step
    from .admin_settings import audit
    audit(db, username, 'auth.login')
    user.last_activity = time.time()
    from .subscriptions import has_access
    if has_access(db,user): seed_shelf(db, user.id)
    token = _issue(db, user.id)
    response = JSONResponse({'user': _user_payload(user, db)})
    return _attach_session(response, request, token)


def _issue(db: Session, user_id: str) -> str:
    """Provide the internal `issue` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .models import Session as SessionRow
    token = new_session_token()
    now = time.time()
    db.add(SessionRow(token='sha256:'+hashlib.sha256(token.encode()).hexdigest(), user_id=user_id, expires_at=now + SESSION_MAX_AGE, created_at=now))
    db.flush()
    return token


@router.post('/logout')
def logout(request: Request, db: Session = Depends(get_db)):
    """Handle the `logout` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .models import Session as SessionRow
    token = request.cookies.get(SESSION_COOKIE) or ''
    if token:
        row = db.get(SessionRow, 'sha256:'+hashlib.sha256(token.encode()).hexdigest()) or (db.get(SessionRow, token) if not token.startswith('sha256:') else None)
        if row is not None:
            db.delete(row)
    response = JSONResponse({'ok': True})
    response.delete_cookie(SESSION_COOKIE, path='/')
    return response


@router.get('/me')
def me(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `me` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .subscriptions import has_access
    if has_access(db,user): seed_shelf(db, user.id)
    settings_row = ensure_settings(db, user.id)
    return {
        'user': _user_payload(user, db),
        'settings': _settings_payload(settings_row),
        'stats': stats_for(db, user.id) if has_access(db,user) else None,
    }


def _settings_payload(row) -> dict:
    """Provide the internal `settings payload` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'autoDownload': bool(row.auto_download), 'volume': row.volume}


@router.get('/settings')
def get_settings_route(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `get settings route` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = ensure_settings(db, user.id)
    stored = int(db.scalar(select(func.count()).select_from(Track).where(Track.status == 'ready')) or 0)
    return {
        'user': _user_payload(user, db),
        'settings': _settings_payload(row),
        'stats': stats_for(db, user.id),
        'storage': storage_summary(),
        'storedTracks': stored,
        'build': get_settings().build,
    }


@router.patch('/settings')
def patch_settings(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `patch settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = ensure_settings(db, user.id)
    if 'autoDownload' in payload:
        row.auto_download = 1 if payload.get('autoDownload') else 0
    if 'volume' in payload:
        try:
            row.volume = min(1.0, max(0.0, float(payload.get('volume'))))
        except (TypeError, ValueError):
            raise http_error(400, 'Volume must be a number.')
    if 'displayName' in payload:
        display = str(payload.get('displayName') or '').strip()
        if not display or len(display) > 40:
            raise http_error(400, 'Use a name up to 40 characters.')
        user.display_name = display
    db.flush()
    return {'user': _user_payload(user, db), 'settings': _settings_payload(row)}


@router.get('/search')
def search(q: str = '', scope: str = '', user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `search` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query = ' '.join((q or '').split())
    if len(query) > 200:
        raise http_error(400, 'Search is too long.')
    if not query:
        return {'query': '', 'local': [], 'songs': [], 'artists': [], 'albums': [], 'error': None}
    context = user_context(db, user.id)
    local_rows = search_local(db, query) if scope not in ('songs', 'details') else []
    local = dump_tracks(db, user.id, local_rows, context)
    if scope == 'local':
        return {'query': query, 'local': local, 'songs': [], 'artists': [], 'albums': [], 'error': None}
    video_id = parse_youtube_id(query)
    error = None
    songs: list[dict] = []
    artists: list[dict] = []
    albums: list[dict] = []
    if video_id:
        known = {row.video_id for row in local_rows}
        if scope != 'details' and video_id not in known:
            songs = _present_hits(db, user.id, [song_from_link(video_id)], context)
    else:
        try:
            external = cached_external(db, query, scope if scope in ('songs', 'details') else '')
            if scope != 'details':
                songs = _present_hits(db, user.id, list(external.get('songs') or []), context)
            if scope != 'songs':
                artists = list(external.get('artists') or [])
                albums = list(external.get('albums') or [])
        except Exception as exc:
            log.warning('external search failed: %s', exc)
            error = (
                'Could not load artists and albums.' if scope == 'details'
                else 'Music search is unavailable right now. Songs already stored are still listed.'
            )
    return {'query': query, 'local': local, 'songs': songs, 'artists': artists, 'albums': albums, 'error': error}


@router.get('/home')
def home(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `home` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    seed_shelf(db, user.id)
    tracks = library_tracks(db, user.id)
    context = user_context(db, user.id)
    dumped = dump_tracks(db, user.id, tracks, context)
    recent_rows = db.execute(
        select(Track)
        .join(LibraryItem, LibraryItem.track_id == Track.id)
        .where(LibraryItem.user_id == user.id, LibraryItem.last_played.is_not(None))
        .order_by(LibraryItem.last_played.desc())
        .limit(8)
    ).scalars().all()
    hero_tracks = dumped[:8]
    hero = None
    if hero_tracks:
        top = hero_tracks[0]
        hero = {
            'title': top['album'] or top['title'],
            'subtitle': top['artist'],
            'kicker': 'Album of the day' if top['album'] else 'On your shelf',
            'artworkUrl': top['artworkUrl'],
            'tracks': hero_tracks,
        }
    return {
        'greeting': greeting(),
        'name': user.display_name,
        'hero': hero,
        'weekly': _weekly(tracks),
        'dailyMix': dumped[:10],
        'recent': dump_tracks(db, user.id, list(recent_rows), context),
        'playlists': playlist_summaries(db, user.id),
        'stats': stats_for(db, user.id),
        'downloads': download_counts(db, user.id),
        'storage': storage_summary() | {'storedTracks': int(db.scalar(select(func.count()).select_from(Track).where(Track.status == 'ready')) or 0)},
    }


def _weekly(tracks: list[Track]) -> list[dict]:
    """Provide the internal `weekly` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from urllib.parse import quote
    groups: dict[tuple[str, str], dict] = {}
    for track in tracks:
        if track.album.strip():
            key = ('album', track.album.casefold())
            title = track.album.strip()
            kind = 'album'
        else:
            key = ('artist', (track.artist or 'Unknown artist').casefold())
            title = track.artist.strip() or 'Unknown artist'
            kind = 'artist'
        bucket = groups.setdefault(key, {'title': title, 'kind': kind, 'tracks': []})
        bucket['tracks'].append(track)
    cards = []
    for bucket in groups.values():
        arts = bucket['tracks']
        cards.append({
            'title': bucket['title'],
            'kind': bucket['kind'],
            'artist': arts[0].artist if bucket['kind'] == 'album' else f'{len(arts)} songs',
            'count': len(arts),
            'artworkUrl': _first_art(arts),
            'href': f"/{bucket['kind']}/{quote(bucket['title'])}",
        })
    cards.sort(key=lambda card: (-card['count'], card['title']))
    return cards[:8]


def _first_art(tracks: list[Track]) -> str | None:
    """Provide the internal `first art` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import artwork_url
    for track in tracks:
        url = artwork_url(track)
        if url:
            return url
    return None


@router.get('/tracks')
def tracks(
    scope: str = 'library',
    limit: int = 1000,
    offset: int = 0,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Handle the `tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    seed_shelf(db, user.id)
    from .admin_settings import value
    page_size = min(value(db, 'api_page_size'), max(1, limit))
    page_offset = max(0, offset)
    if scope == 'all':
        total = int(db.scalar(select(func.count()).select_from(Track).where(Track.status == 'ready')) or 0)
        rows = list(db.scalars(
            select(Track).where(Track.status == 'ready').order_by(Track.title.asc()).offset(page_offset).limit(page_size)
        ).all())
    else:
        total = int(db.scalar(select(func.count()).select_from(LibraryItem).where(LibraryItem.user_id == user.id)) or 0)
        rows = library_tracks(db, user.id, limit=page_size, offset=page_offset)
    stored = int(db.scalar(select(func.count()).select_from(Track).where(Track.status == 'ready')) or 0)
    return {
        'tracks': dump_tracks(db, user.id, rows),
        'limit': get_settings().max_tracks,
        'stored': stored,
        'offset': page_offset,
        'total': total,
    }


@router.get('/tracks/{track_id}')
def track_detail(track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `track detail` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track = db.get(Track, _check_id(track_id))
    if track is None:
        raise http_error(404, 'Song not found.')
    return {'track': dump_tracks(db, user.id, [track])[0]}


@router.delete('/tracks/{track_id}')
def delete_track(track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `delete track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    remove_from_library(db, user.id, _check_id(track_id))
    return {'ok': True}


@router.post('/tracks/{track_id}/play')
def play(track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `play` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = mark_play(db, user.id, _check_id(track_id))
    track = db.get(Track, track_id)
    return {'historyId': row.id, 'track': dump_tracks(db, user.id, [track])[0] if track else None}


@router.post('/history/{history_id}')
def history_progress(history_id: str, payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `history progress` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    try:
        seconds = float(payload.get('seconds') or 0)
    except (TypeError, ValueError):
        raise http_error(400, 'Seconds must be a number.')
    add_listen_time(db, user.id, _check_id(history_id), seconds)
    return {'ok': True}


@router.get('/history')
def history(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.execute(
        select(History, Track)
        .join(Track, Track.id == History.track_id)
        .where(History.user_id == user.id)
        .order_by(History.played_at.desc())
        .limit(60)
    ).all()
    dumped = dump_tracks(db, user.id, [track for _row, track in rows])
    events = []
    for (row, _track), payload in zip(rows, dumped):
        events.append({
            'id': row.id,
            'playedAt': row.played_at,
            'listenedSeconds': row.listened_seconds,
            'track': payload,
        })
    return {'history': events, 'stats': stats_for(db, user.id)}


_EVENT_TYPES = {'play', 'skip', 'complete', 'like', 'unlike', 'transition'}
_EVENT_SOURCES = {'', 'manual', 'auto', 'queue', 'recommendation'}


def _exclude_ids(raw: str) -> list[str]:
    found = []
    for part in (raw or '').split(','):
        part = part.strip()
        if parse_youtube_id(part) == part and part not in found:
            found.append(part)
        if len(found) >= 40:
            break
    return found


def _note_taste(db: Session, user_id: str, track_id: str, liked: bool) -> None:
    from .recommend import RecommendError, record_event
    try:
        record_event(db, user_id, 'like' if liked else 'unlike', track_id=track_id, source='manual')
    except RecommendError:
        return


@router.get('/recommendations/next')
def recommendations_next(
    trackId: str = '',
    videoId: str = '',
    limit: int = 8,
    exclude: str = '',
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Next songs for the current track, including ones the listener has not saved."""
    from .recommend import RecommendError, recommend_next
    if limit < 1 or limit > 20:
        raise http_error(400, 'Limit must be between 1 and 20.')
    if trackId:
        trackId = _check_id(trackId)
    try:
        return recommend_next(
            db,
            user.id,
            track_id=trackId,
            video_id=videoId,
            exclude=_exclude_ids(exclude),
            limit=limit,
        )
    except RecommendError as exc:
        raise http_error(exc.status, str(exc)) from exc


@router.post('/listening-events')
def create_listening_event(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Record a play, skip, completion, like, or a manually chosen song transition."""
    from .recommend import RecommendError, record_event
    event_type = str(payload.get('type') or payload.get('eventType') or '').strip().lower()
    if event_type not in _EVENT_TYPES:
        raise http_error(400, 'Event type must be play, skip, complete, like, unlike, or transition.')
    source = str(payload.get('source') or '').strip().lower()
    if source not in _EVENT_SOURCES:
        raise http_error(400, 'Event source is not recognized.')
    track_id = str(payload.get('trackId') or '')
    from_track = str(payload.get('fromTrackId') or '')
    if track_id:
        track_id = _check_id(track_id)
    if from_track:
        from_track = _check_id(from_track)
    try:
        position = float(payload.get('position') or 0)
        duration = float(payload.get('duration') or 0)
    except (TypeError, ValueError):
        raise http_error(400, 'Position and duration must be numbers.')
    try:
        row = record_event(
            db,
            user.id,
            event_type,
            str(payload.get('videoId') or ''),
            track_id=track_id or None,
            from_video_id=str(payload.get('fromVideoId') or ''),
            from_track_id=from_track or None,
            source=source,
            position=position,
            duration=duration,
        )
    except RecommendError as exc:
        raise http_error(exc.status, str(exc)) from exc
    return {'ok': True, 'id': row.id}


@router.get('/listening-events')
def listening_events(limit: int = 50, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Recent listening events for the signed-in listener."""
    from .recommend import list_events
    if limit < 1 or limit > 100:
        raise http_error(400, 'Limit must be between 1 and 100.')
    return {'events': list_events(db, user.id, limit)}


@router.get('/favourites')
def favourites(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `favourites` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.execute(
        select(Track)
        .join(Favourite, Favourite.track_id == Track.id)
        .where(Favourite.user_id == user.id)
        .order_by(Favourite.created_at.desc())
    ).scalars().all()
    return {'tracks': dump_tracks(db, user.id, list(rows))}


@router.post('/favourites')
def add_favourite(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `add favourite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track_id = _check_id(str(payload.get('trackId') or ''))
    loved = toggle_favourite(db, user.id, track_id) if payload.get('toggle') else True
    if not payload.get('toggle'):
        track = db.get(Track, track_id)
        if track is None:
            raise http_error(404, 'Song not found.')
        existing = db.scalar(select(Favourite).where(Favourite.user_id == user.id, Favourite.track_id == track_id))
        if existing is None:
            from .library import check_favourite_quota
            check_favourite_quota(db, user.id)
            db.add(Favourite(id=uuid.uuid4().hex, user_id=user.id, track_id=track_id, created_at=time.time()))
            loved = True
        else:
            loved = True
    _note_taste(db, user.id, track_id, loved)
    return {'favourite': loved, 'trackId': track_id}


@router.delete('/favourites/{track_id}')
def delete_favourite(track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `delete favourite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track_id = _check_id(track_id)
    row = db.scalar(select(Favourite).where(Favourite.user_id == user.id, Favourite.track_id == track_id))
    if row is not None:
        db.delete(row)
        _note_taste(db, user.id, track_id, False)
    return {'favourite': False, 'trackId': track_id}


@router.post('/favourites/{track_id}')
def favourite_toggle(track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `favourite toggle` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track_id = _check_id(track_id)
    loved = toggle_favourite(db, user.id, track_id)
    _note_taste(db, user.id, track_id, loved)
    return {'favourite': loved, 'trackId': track_id}


@router.get('/downloads')
def downloads(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `downloads` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    library_ids = select(LibraryItem.track_id).where(LibraryItem.user_id == user.id)
    rows = db.scalars(
        select(Job)
        .where(Job.status != 'ready')
        .where(or_(
            Job.user_id == user.id,
            (Job.track_id.in_(library_ids)) & (Job.status.in_(ACTIVE)),
        ))
        .order_by(Job.created_at.desc())
        .limit(120)
    ).all()
    from .worker_health import status as worker_status
    return {'jobs': [job_dict(job) for job in rows], 'summary': download_counts(db, user.id), 'worker': worker_status(db)}


@router.post('/downloads')
def create_download(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `create download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track, job, created = enqueue(db, user, payload or {})
    body = {
        'track': dump_tracks(db, user.id, [track])[0],
        'job': job_dict(job) if job is not None else None,
        'created': created,
    }
    return JSONResponse(body, status_code=201 if created else 200)


@router.delete('/downloads/{job_id}')
def cancel_download(job_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `cancel download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    job = _own_job(db, user.id, _check_id(job_id))
    if job.status in ACTIVE:
        job.status = 'cancelled'
        job.finished_at = time.time()
        job.error = 'Cancelled'
        track = db.get(Track, job.track_id)
        if track is not None and track.status != 'ready':
            track.status = 'missing'
        return {'job': job_dict(job)}
    if job.status in {'failed', 'cancelled'}:
        db.delete(job)
        return {'ok': True}
    raise http_error(409, 'That song is already stored. Remove it from your library to delete the file.')


@router.post('/downloads/{job_id}/retry')
def retry_download(job_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `retry download` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    job = _own_job(db, user.id, _check_id(job_id))
    if job.status not in {'failed', 'cancelled'}:
        raise http_error(409, 'That download is not waiting for a retry.')
    from .admin_limits import import_admission
    import_admission(db, user, {})
    from .admin_settings import audit
    audit(db,user.username,'song.import',job.track_id,'Retry')
    if free_or_raise():
        pass
    job.status = 'queued'
    db.info['download_job_queued'] = True
    job.progress = 0
    job.error = ''
    job.attempts = 0
    job.started_at = None
    job.finished_at = None
    job.heartbeat_at = None
    job.created_at = time.time()
    track = db.get(Track, job.track_id)
    if track is not None and track.status != 'ready':
        track.status = 'pending'
    return {'job': job_dict(job), 'track': dump_tracks(db, user.id, [track])[0] if track else None}


def free_or_raise() -> bool:
    """Handle the `free or raise` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import free_disk
    if free_disk() < get_settings().min_free_bytes:
        raise http_error(507, 'Not enough free disk space to store more music.')
    return True


def _own_job(db: Session, user_id: str, job_id: str) -> Job:
    """Provide the internal `own job` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    job = db.get(Job, job_id)
    if job is None:
        raise http_error(404, 'Download not found.')
    in_library = db.scalar(
        select(LibraryItem.id).where(LibraryItem.user_id == user_id, LibraryItem.track_id == job.track_id)
    )
    if job.user_id != user_id and not in_library:
        raise http_error(404, 'Download not found.')
    return job


@router.get('/playlists')
def playlists(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `playlists` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'playlists': playlist_summaries(db, user.id)}


@router.post('/playlists')
def post_playlist(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `post playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = create_playlist(db, user.id, str(payload.get('name') or ''), str(payload.get('description') or ''))
    return JSONResponse(playlist_dict(db, row, user.id), status_code=201)


@router.get('/playlists/{playlist_id}')
def get_playlist(playlist_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `get playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = _own_playlist(db, user.id, _check_id(playlist_id))
    return playlist_dict(db, row, user.id)


@router.patch('/playlists/{playlist_id}')
def patch_playlist(playlist_id: str, payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `patch playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = _own_playlist(db, user.id, _check_id(playlist_id))
    if 'name' in payload:
        name = ' '.join(str(payload.get('name') or '').split())
        if not name or len(name) > 80:
            raise http_error(400, 'Give the playlist a name up to 80 characters.')
        row.name = name
    if 'description' in payload:
        description = str(payload.get('description') or '').strip()
        if len(description) > 200:
            raise http_error(400, 'Description is too long.')
        row.description = description
    return playlist_dict(db, row, user.id)


@router.delete('/playlists/{playlist_id}')
def delete_playlist(playlist_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `delete playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = _own_playlist(db, user.id, _check_id(playlist_id))
    db.query(PlaylistTrack).filter(PlaylistTrack.playlist_id == row.id).delete()
    db.delete(row)
    return {'ok': True}


@router.post('/playlists/{playlist_id}/tracks')
def post_playlist_track(playlist_id: str, payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `post playlist track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    add_playlist_track(db, user.id, _check_id(playlist_id), _check_id(str(payload.get('trackId') or '')))
    return playlist_dict(db, _own_playlist(db, user.id, playlist_id), user.id)


@router.delete('/playlists/{playlist_id}/tracks/{track_id}')
def delete_playlist_track(playlist_id: str, track_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `delete playlist track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    remove_playlist_track(db, user.id, _check_id(playlist_id), _check_id(track_id))
    return {'ok': True}


def _own_playlist(db: Session, user_id: str, playlist_id: str) -> Playlist:
    """Provide the internal `own playlist` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = db.get(Playlist, playlist_id)
    if row is None or row.user_id != user_id:
        raise http_error(404, 'Playlist not found.')
    return row


@router.get('/explore')
def explore(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `explore` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    ranked = db.execute(
        select(Track, func.coalesce(func.sum(LibraryItem.play_count), 0).label('plays'))
        .outerjoin(LibraryItem, LibraryItem.track_id == Track.id)
        .where(Track.status == 'ready')
        .group_by(Track.id)
        .order_by(func.coalesce(func.sum(LibraryItem.play_count), 0).desc(), Track.title.asc())
        .limit(24)
    ).all()
    artists = db.execute(
        select(Track.artist, func.count(Track.id))
        .where(Track.status == 'ready', Track.artist != '')
        .group_by(func.lower(Track.artist))
        .order_by(func.count(Track.id).desc(), Track.artist.asc())
        .limit(12)
    ).all()
    return {
        'trending': dump_tracks(db, user.id, [track for track, _plays in ranked]),
        'artists': [{'name': name, 'count': count} for name, count in artists],
        'playlists': playlist_summaries(db, user.id),
    }


@router.get('/artists/{name}')
def artist(name: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `artist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    decoded = name.strip()
    if not decoded or len(decoded) > 200:
        raise http_error(400, 'Unknown artist.')
    rows = list(db.scalars(
        select(Track).where(func.lower(Track.artist) == decoded.casefold()).order_by(Track.title.asc())
    ).all())
    songs: list[dict] = []
    error = None
    try:
        external = cached_external(db, decoded, 'songs')
        songs = _present_hits(db, user.id, list(external.get('songs') or []))
    except Exception as exc:
        log.warning('artist search failed: %s', exc)
        error = 'More songs from search are unavailable right now.'
    return {
        'name': decoded,
        'following': is_following(db, user.id, decoded),
        'tracks': dump_tracks(db, user.id, rows),
        'songs': songs,
        'error': error,
    }


@router.post('/follows')
def post_follow(payload: dict, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `post follow` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    follow_artist(db, user.id, str(payload.get('name') or ''))
    return {'following': True}


@router.delete('/follows/{name}')
def delete_follow(name: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `delete follow` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    unfollow_artist(db, user.id, name)
    return {'following': False}


@router.get('/follows')
def follows(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `follows` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows = db.scalars(select(Follow).where(Follow.user_id == user.id).order_by(Follow.artist_name.asc())).all()
    return {'artists': [{'name': row.artist_name, 'followedAt': row.created_at} for row in rows]}


@router.get('/albums/{name}')
def album(name: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `album` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    decoded = name.strip()
    if not decoded or len(decoded) > 200:
        raise http_error(400, 'Unknown album.')
    rows = list(db.scalars(
        select(Track).where(func.lower(Track.album) == decoded.casefold()).order_by(Track.title.asc())
    ).all())
    artist_name = rows[0].artist if rows else ''
    return {
        'name': decoded,
        'artist': artist_name,
        'tracks': dump_tracks(db, user.id, rows),
    }


def _audio_type(track: Track, path) -> str:
    """Provide the internal `audio type` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    mime = (track.mime or '').split(';', 1)[0].strip().lower()
    if mime.startswith('audio/'):
        return mime
    guessed = {
        '.mp3': 'audio/mpeg',
        '.m4a': 'audio/mp4',
        '.mp4': 'audio/mp4',
        '.aac': 'audio/aac',
        '.ogg': 'audio/ogg',
        '.opus': 'audio/ogg',
        '.wav': 'audio/wav',
        '.flac': 'audio/flac',
        '.webm': 'audio/webm',
    }.get(path.suffix.lower())
    return guessed or mime or 'application/octet-stream'


@router.api_route('/stream/{track_id}', methods=['GET', 'HEAD'])
def stream(track_id: str, request: Request, t: str = '', db: Session = Depends(get_db)):
    """Handle the `stream` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track_id = _check_id(track_id)
    user = load_user(request, db)
    user_id = user.id if user is not None else verify_audio_token(track_id, t)
    if not user_id:
        raise http_error(401, 'Sign in to play music.')
    track = db.get(Track, track_id)
    if track is None or not track.file_name or track.status != 'ready':
        raise http_error(404, 'Audio is not ready.')
    from .admin_settings import value
    if request.headers.get('x-muify-offline') == '1' and not value(db, 'offline_enabled'):
        raise http_error(403, 'Offline saves are disabled by the administrator.')
    path = music_path(track.file_name)
    if not path.is_file():
        raise http_error(404, 'Audio file is missing.')
    from .admin_limits import stream_admission
    stream_admission(db, db.get(User, user_id), track, request, path.stat().st_size)
    from .admin_settings import value
    request.state.stream_user = user_id
    request.state.stream_rates = (value(db, 'aggregate_stream_mbps')*1000000/8, value(db, 'user_stream_kbps')*1000/8)
    db.commit()
    # private + max-age lets the browser keep this response for Range seeks.
    # no-store makes Chrome and Safari discard the media buffer and restart at 0.
    return FileResponse(
        path,
        media_type=_audio_type(track, path),
        content_disposition_type='inline',
        headers={'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=86400'},
    )


@router.get('/artwork/{track_id}')
def artwork(track_id: str, request: Request, t: str = '', db: Session = Depends(get_db)):
    """Handle the `artwork` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    track_id = _check_id(track_id)
    user = load_user(request, db)
    user_id = user.id if user is not None else verify_audio_token(track_id, t)
    from .admin_auth import allowed_account
    token_user = db.get(User, user_id) if user_id else None
    if not token_user or not allowed_account(token_user):
        raise http_error(401, 'Sign in to use your library.')
    track = db.get(Track, track_id)
    if track is None:
        raise http_error(404, 'Artwork not found.')
    path = artwork_file(track)
    if path is None:
        raise http_error(404, 'Artwork not found.')
    return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control': 'private, no-store'})


@router.get('/playback-settings')
def playback_settings(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Handle the `playback settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_settings import value
    return {key:value(db,key) for key in ('prefetch_enabled','prefetch_bytes','offline_enabled','announcement')}


class PlaybackCheckpoint(BaseModel):
    userId: str
    trackId: str
    position: float = Field(ge=0, allow_inf_nan=False)


@router.get('/playback-position')
def get_playback_position(user: User = Depends(require_user), db: Session = Depends(get_db)):
    saved = db.get(PlaybackPosition, user.id)
    track = db.get(Track, saved.track_id) if saved else None
    position = None
    if track is not None and track.status == 'ready' and track.file_name:
        position = min(saved.position, track.duration) if track.duration > 0 else saved.position
    else:
        track = db.scalar(
            select(Track)
            .join(History, History.track_id == Track.id)
            .where(History.user_id == user.id, Track.status == 'ready', Track.file_name != '')
            .order_by(History.played_at.desc(), History.id.desc())
            .limit(1)
        )
    if track is None or track.status != 'ready' or not track.file_name:
        return {'userId': user.id, 'playback': None}
    return {
        'userId': user.id,
        'playback': {
            'track': dump_tracks(db, user.id, [track])[0],
            'position': position,
        },
    }


@router.put('/playback-position')
def save_playback_position(payload: PlaybackCheckpoint, user: User = Depends(require_user), db: Session = Depends(get_db)):
    if payload.userId != user.id:
        raise http_error(409, 'The signed-in account has changed.')
    track = db.get(Track, _check_id(payload.trackId))
    if track is None or track.status != 'ready' or not track.file_name:
        raise http_error(404, 'Audio is not ready.')
    position = min(payload.position, track.duration) if track.duration > 0 else payload.position
    statement = insert(PlaybackPosition).values(user_id=user.id, track_id=track.id, position=position)
    db.execute(statement.on_conflict_do_update(
        index_elements=[PlaybackPosition.user_id],
        set_={'track_id': track.id, 'position': position},
    ))
    db.commit()
    return {'ok': True}


class PlaybackPreparation(BaseModel):
    requestId: uuid.UUID
    client: str = Field(max_length=32)
    hybridVersion: int
    supportedRepresentations: list[str] = Field(max_length=16)
    nativeExtractionSupported: bool = False

    @model_validator(mode='before')
    @classmethod
    def validate_v2_fields(cls, data):
        if isinstance(data, dict) and data.get('hybridVersion') in (2, '2'):
            if set(data).difference(cls.model_fields):
                raise ValueError('Unexpected playback preparation field.')
        return data


def permanent_playback(track):
    path = music_path(track.file_name) if track.status == 'ready' and track.file_name else None
    if path and path.is_file() and path.stat().st_size:
        return {'status': 'ready', 'streamUrl': f'/api/stream/{track.id}', 'mimeType': _audio_type(track, path)}
    return {'status': 'failed' if track.status == 'failed' else 'pending', 'streamUrl': None, 'mimeType': None}


def playback_status(db, user, session, track, *, timing_request=None):
    from . import hybrid
    from .admin_models import StreamLease
    from .admin_settings import value
    from .models import OriginalAudio

    if timing_request is not None:
        request_mark(timing_request, "status_file_check_started")
    permanent = permanent_playback(track)
    if timing_request is not None:
        request_mark(timing_request, "status_file_check_completed")
    result = dict(state='preparing', trackId=track.id, videoId=track.video_id,
                  jobId=session.job_id, sessionId=session.id if session.job_id else None,
                  representation=None, original=None, permanent=permanent, error=None)
    if session.job_id is None:
        result['state'] = 'ready' if permanent['status'] == 'ready' else 'failed'
        if result['state'] == 'failed':
            result['error'] = hybrid.error('download_failed')
        return result

    job = db.get(Job, session.job_id)
    original = db.get(OriginalAudio, session.job_id)
    code = session.error
    if original and not code:
        code = original.error
        if original.descriptor:
            descriptor = json.loads(original.descriptor)
            characteristics = descriptor.pop('_audioCharacteristics', None)
            if session.native_extraction:
                descriptor['audioCharacteristics'] = characteristics
            if f"{descriptor['container']}/{descriptor['codec']}" not in session.representations.split(','):
                code = 'unsupported_representation'
            else:
                lease = db.get(StreamLease, f'{user.id}:{track.id}')
                can_fetch = (lease and lease.touched_at > time.time() - value(db, 'stream_timeout')
                             and hybrid.direct_allowed(db, user))
                try:
                    descriptor['sourceUrl'] = hybrid.source_url(original.id, descriptor) if can_fetch else None
                except OSError:
                    descriptor['sourceUrl'] = None
                ready = hybrid.ready_file(original, descriptor)
                if original.digest and not ready:
                    code = 'original_not_ready'
                if not descriptor['sourceUrl'] and not ready and not code:
                    code = 'upstream_expired' if can_fetch else 'hybrid_disabled'
                result['original'] = {
                    'status': 'ready' if ready else 'failed' if code else 'pending',
                    'streamUrl': f'/api/stream/original/{session.id}/{original.id}',
                    'manifestUrl': f'/api/playback/sessions/{session.id}/manifest',
                    'etag': f'"sha256-{original.digest}"' if ready else None,
                }
                result['representation'] = descriptor
                if code:
                    descriptor['sourceUrl'] = None
                if not code:
                    result['state'] = 'hybrid'
                    if job is None or job.status in ('failed', 'cancelled'):
                        result['permanent'].update(status='failed', streamUrl=None, mimeType=None)
                        result['error'] = hybrid.error('conversion_failed')
                    return result
    if permanent['status'] != 'ready' and (not job or job.status in ('failed', 'cancelled')):
        result['state'] = 'failed'
        result['permanent']['status'] = 'failed'
        code = code or 'download_failed'
    elif code or permanent['status'] == 'ready' or (job and job.status in ('processing', 'ready')):
        result['state'] = 'fallback'
        code = code or 'unsupported_representation'
    if code:
        result['error'] = hybrid.error(code)
    return result


def owned_playback(db, user, session_id):
    from . import hybrid
    from .models import HybridSession
    session = db.get(HybridSession, session_id)
    if not session or session.user_id != user.id or not session.job_id:
        hybrid.reject(404, 'session_not_found')
    if session.expires_at <= time.time():
        hybrid.reject(410, 'session_expired')
    track = db.get(Track, session.track_id)
    if not track or (track.hidden and user.role == 'user'):
        hybrid.reject(404, 'session_not_found')
    return session, track


def timed_playback_status(request, db, user, session, track):
    trace = getattr(request.state, 'playback_timing', None)
    if trace is None:
        return playback_status(db, user, session, track)
    trace.update(job_id=session.job_id, session_id=session.id)
    request_mark(request, 'status_build_started')
    result = playback_status(db, user, session, track, timing_request=request)
    trace.update(state=result['state'], permanent=result['permanent']['status'],
                 original=result['original']['status'] if result['original'] else None,
                 upstream=bool(result['representation'] and result['representation']['sourceUrl']))
    request_mark(request, 'status_build_completed')
    return result


def native_permission(db, user, payload, result, session):
    from . import hybrid
    from .admin_models import StreamLease
    from .admin_settings import value

    permission = dict(allowed=False, preferredContainer=None, preferredCodec=None,
                      preferredFormatId=None, expiresAt=None, reason=None)
    if payload.client != 'android':
        reason = 'unsupported_client'
    elif result['permanent']['status'] == 'ready':
        reason = 'permanent_ready'
    elif not payload.nativeExtractionSupported:
        reason = 'client_not_opted_in'
    elif not value(db, 'native_extraction_enabled'):
        reason = 'native_extraction_disabled'
    elif not value(db, 'hybrid_playback_enabled'):
        reason = 'hybrid_disabled'
    elif not hybrid.direct_allowed(db, user):
        reason = 'byte_quota_policy'
    elif value(db, 'maintenance') or not value(db, 'streams_enabled'):
        reason = 'playback_paused'
    elif not hybrid.KEYS.intersection(payload.supportedRepresentations):
        reason = 'unsupported_representation'
    elif not session or not session.native_extraction:
        reason = 'session_not_opted_in'
    elif result['state'] not in ('preparing', 'hybrid'):
        reason = 'hybrid_unavailable'
    else:
        supported = set(session.representations.split(',')).intersection(payload.supportedRepresentations)
        if not supported:
            return dict(permission, reason='unsupported_representation')
        lease = db.get(StreamLease, f'{user.id}:{session.track_id}')
        now = time.time()
        if lease:
            expires = min(session.expires_at, lease.touched_at + value(db, 'stream_timeout'))
            if expires > now:
                aac = 'm4a/aac' in supported
                return dict(allowed=True, preferredContainer='m4a' if aac else 'webm',
                            preferredCodec='aac' if aac else 'opus',
                            preferredFormatId='140' if aac else None,
                            expiresAt=datetime.fromtimestamp(expires, timezone.utc).isoformat(), reason=None)
        reason = 'stream_lease_unavailable'
    return dict(permission, reason=reason)


def prepare_response(db, user, payload, request, result, session=None):
    if payload.hybridVersion == 2:
        permission = native_permission(db, user, payload, result, session)
        result['nativeExtraction'] = permission
        # A native client can act on the grant as soon as the response arrives.
        commit_session(db)
        trace = getattr(request.state, 'playback_timing', None)
        if trace is not None:
            trace.update(native_allowed=permission['allowed'], native_reason=permission['reason'])
            request_mark(request, 'native_permission_completed')
    return result


@router.post('/playback/prepare/{video_id}')
def prepare_playback(video_id: str, payload: PlaybackPreparation, request: Request,
                     user: User = Depends(require_user), db: Session = Depends(get_db)):
    from . import hybrid
    from .admin_limits import lock, stream_admission
    from .admin_settings import value
    from .models import HybridSession
    from .security import watch_url

    try:
        watch_url(video_id)
    except ValueError:
        raise http_error(400, 'Invalid YouTube video ID.') from None
    request_mark(request, "writer_lock_started")
    lock(db)
    request_mark(request, "writer_lock_completed")
    request_id = str(payload.requestId)
    request_mark(request, "track_lookup_started")
    previous = db.scalar(select(HybridSession).where(
        HybridSession.user_id == user.id, HybridSession.request_id == request_id))
    if previous:
        track = db.get(Track, previous.track_id)
        request_mark(request, "track_lookup_completed")
        if not track or (track.hidden and user.role == 'user'):
            hybrid.reject(404, 'session_not_found')
        if track.video_id != video_id:
            hybrid.reject(409, 'request_conflict')
        if previous.expires_at <= time.time():
            hybrid.reject(410, 'session_expired')
        result = timed_playback_status(request, db, user, previous, track)
        return prepare_response(db, user, payload, request, result, previous)

    # Column-only lookup also finds hidden tracks filtered by the router.
    entry = db.execute(select(Track.id, Track.hidden).where(Track.video_id == video_id)).first()
    if entry and entry.hidden and user.role == 'user':
        hybrid.reject(404, 'session_not_found')
    track = db.get(Track, entry.id) if entry else None
    request_mark(request, "track_lookup_completed")
    job_id = None
    code = ''
    supported = hybrid.KEYS.intersection(payload.supportedRepresentations)
    request_mark(request, 'file_check_started')
    permanent = permanent_playback(track) if track else None
    request_mark(request, 'file_check_completed', ready=bool(permanent and permanent['status'] == 'ready'))
    if not permanent or permanent['status'] != 'ready':
        request_mark(request, 'enqueue_started')
        track, job, created = enqueue(db, user, {'videoId': video_id}, timing_request=request)
        job_id = job.id
        request_mark(request, "enqueue_completed", job_id=job_id, created=created)
        if job.status == 'queued':
            job.priority = max(1, job.priority)
        if payload.client != 'android' or payload.hybridVersion not in (1, 2):
            code = 'unsupported_protocol'
        elif not value(db, 'hybrid_playback_enabled') or not hybrid.direct_allowed(db, user):
            code = 'hybrid_disabled'
        elif not supported:
            code = 'unsupported_representation'
    request_mark(request, "stream_quota_started")
    stream_admission(db, user, track, request, 0, allow_prefetch=False)
    request_mark(request, "stream_quota_completed")
    if not job_id and payload.hybridVersion == 2:
        result = dict(state='ready', trackId=track.id, videoId=track.video_id, jobId=None,
                      sessionId=None, representation=None, original=None, permanent=permanent, error=None)
        return prepare_response(db, user, payload, request, result)
    session = HybridSession(
        id=uuid.uuid4().hex, request_id=request_id, user_id=user.id,
        track_id=track.id, job_id=job_id, expires_at=time.time() + (hybrid.LEASE if job_id else 86400),
        representations=','.join(sorted(supported)) if job_id and not code else '', error=code,
        native_extraction=bool(job_id and not code and payload.client == 'android'
                               and payload.hybridVersion == 2 and payload.nativeExtractionSupported),
    )
    db.add(session)
    db.flush()
    if job_id and getattr(request.state, "playback_timing", None) is not None:
        db.info["playback_enqueue_job"] = job_id
    result = timed_playback_status(request, db, user, session, track)
    return prepare_response(db, user, payload, request, result, session)


@router.get('/playback/sessions/{session_id}')
def get_playback_session(session_id: str, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    request_mark(request, "session_lookup_started")
    session, track = owned_playback(db, user, session_id)
    request_mark(request, "session_lookup_completed")
    return timed_playback_status(request, db, user, session, track)


@router.post('/playback/sessions/{session_id}/heartbeat')
def playback_heartbeat(session_id: str, request: Request, user: User = Depends(require_user),
                       db: Session = Depends(get_db)):
    from . import hybrid
    from .admin_limits import lock, stream_admission
    from .admin_settings import value
    now = time.time()
    session, track = owned_playback(db, user, session_id)
    interval = min(30, value(db, 'stream_timeout') / 2)
    if session.expires_at <= now + hybrid.LEASE - interval:
        lock(db)
        db.refresh(session)
        if session.expires_at <= time.time():
            hybrid.reject(410, 'session_expired')
        if session.expires_at <= now + hybrid.LEASE - interval:
            stream_admission(db, user, track, request, 0, allow_prefetch=False)
            session.expires_at = now + hybrid.LEASE
    return playback_status(db, user, session, track)


@router.delete('/playback/sessions/{session_id}', status_code=204)
def release_playback(session_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    from fastapi import Response
    from . import hybrid
    from .admin_limits import lock
    from .models import HybridSession

    lock(db)
    session = db.get(HybridSession, session_id)
    if session and session.user_id != user.id:
        hybrid.reject(404, 'session_not_found')
    if session and session.job_id:
        session.expires_at = min(session.expires_at, time.time())
        db.flush()
        hybrid.cleanup(db, session.job_id)
    return Response(status_code=204)


def require_original(db, user, session_id, representation_id=None):
    from . import hybrid
    from .models import OriginalAudio
    session, track = owned_playback(db, user, session_id)
    original = db.get(OriginalAudio, session.job_id)
    if session.error:
        hybrid.reject(403, session.error)
    if original and representation_id and original.id != representation_id:
        hybrid.reject(404, 'representation_mismatch')
    if not original or not original.descriptor:
        hybrid.reject(409, original.error if original and original.error else 'original_not_ready')
    descriptor = json.loads(original.descriptor)
    if f"{descriptor['container']}/{descriptor['codec']}" not in session.representations.split(','):
        hybrid.reject(403, 'unsupported_representation')
    if not hybrid.ready_file(original, descriptor):
        hybrid.reject(409, original.error or 'original_not_ready')
    return track, original, descriptor


@router.get('/playback/sessions/{session_id}/manifest')
def playback_manifest(session_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    from . import hybrid
    _, original, _ = require_original(db, user, session_id)
    try:
        with hybrid.pin(hybrid.directory(original.id)):
            return json.loads((hybrid.directory(original.id) / 'manifest.json').read_text())
    except OSError:
        hybrid.reject(410, 'session_expired')


class OriginalFileResponse(FileResponse):
    async def __call__(self, scope, receive, send):
        from . import hybrid
        from pathlib import Path
        with_pinned_file = hybrid.pin(Path(self.path).parent)
        try:
            with_pinned_file.__enter__()
        except OSError:
            await JSONResponse({'detail': hybrid.error('session_expired')}, status_code=410,
                               headers={'Cache-Control': 'private, no-store'})(scope, receive, send)
            return
        try:
            if not Path(self.path).is_file():
                await JSONResponse({'detail': hybrid.error('original_not_ready')}, status_code=409,
                                   headers={'Cache-Control': 'private, no-store'})(scope, receive, send)
                return
            await super().__call__(scope, receive, send)
        finally:
            with_pinned_file.__exit__(None, None, None)


@router.api_route('/stream/original/{session_id}/{representation_id}', methods=['GET', 'HEAD'])
def stream_original(session_id: str, representation_id: str, request: Request,
                    user: User = Depends(require_user), db: Session = Depends(get_db)):
    from . import hybrid
    from .admin_limits import stream_admission
    from .admin_settings import value

    track, original, descriptor = require_original(db, user, session_id, representation_id)
    if request.headers.get('x-muify-offline') == '1' and not value(db, 'offline_enabled'):
        hybrid.reject(403, 'offline_disabled')
    path = hybrid.audio_path(original.id, descriptor)
    try:
        stat = path.stat()
    except FileNotFoundError:
        hybrid.reject(409, 'original_not_ready')
    if stat.st_size != descriptor['contentLength']:
        hybrid.reject(409, 'representation_mismatch')
    stream_admission(db, user, track, request, stat.st_size, allow_prefetch=False)
    request.state.stream_user = user.id
    request.state.stream_rates = (value(db, 'aggregate_stream_mbps') * 125000,
                                  value(db, 'user_stream_kbps') * 125)
    db.commit()
    return OriginalFileResponse(path, stat_result=stat, media_type=descriptor['mimeType'],
                                headers={'ETag': f'"sha256-{original.digest}"',
                                         'Cache-Control': 'private, no-store'})
