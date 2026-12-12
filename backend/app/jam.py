"""Live collaborative Jam sessions over REST + WebSockets.

Allows a Premium host to create a 6-character Jam room, share the code or
/jam/CODE link across Web and Android clients, sync playback state in real time,
and let participants collaboratively add songs or control playback.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import hashlib
import logging
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.orm import Session

from .admin_auth import allowed_account
from .db import get_db, session_scope
from .models import Session as UserSession, Track, User
from .routes import require_user
from .security import SESSION_COOKIE, allowed_image_url, make_audio_token, safe_file_name
from .subscriptions import has_access, require_access

log = logging.getLogger('muify.jam')

router = APIRouter(prefix='/api/jam', tags=['jam'])

_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
_ROOM_IDLE_SECONDS = 2 * 3600
_MAX_QUEUE = 100


def _now_ms() -> int:
    return int(time.time() * 1000)


def _normalize_code(raw: str) -> str:
    code = ''.join(ch for ch in (raw or '').upper() if ch.isalnum())
    if len(code) != 6:
        raise HTTPException(status_code=400, detail='Jam code must be 6 characters.')
    return code


def _sanitize_track(raw: dict[str, Any], added_by: str = '') -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    track_id = str(raw.get('id') or '').strip()
    video_id = str(raw.get('videoId') or '').strip()
    title = str(raw.get('title') or '').strip()[:300]
    if not title or (not track_id and not video_id):
        return None
    try:
        duration = max(0.0, float(raw.get('duration') or 0))
    except (TypeError, ValueError):
        duration = 0.0
    artwork = raw.get('artworkUrl')
    artwork_str = str(artwork).strip() if artwork else None
    return {
        'id': track_id,
        'videoId': video_id,
        'title': title,
        'artist': str(raw.get('artist') or '').strip()[:300],
        'album': str(raw.get('album') or '').strip()[:300],
        'duration': duration,
        'artworkUrl': artwork_str,
        'status': str(raw.get('status') or ('ready' if track_id else 'external')),
        'addedBy': str(raw.get('addedBy') or added_by or '').strip()[:80],
    }


@dataclass
class Participant:
    user_id: str
    username: str
    display_name: str
    client: str = 'web'
    sockets: set[WebSocket] = field(default_factory=set)
    joined_at: float = field(default_factory=time.time)


@dataclass
class JamRoom:
    code: str
    host_id: str
    host_name: str
    guests_can_control: bool = True
    queue: list[dict[str, Any]] = field(default_factory=list)
    index: int = 0
    is_playing: bool = False
    position_ms: int = 0
    updated_at_ms: int = field(default_factory=_now_ms)
    version: int = 1
    created_at: float = field(default_factory=time.time)
    last_activity: float = field(default_factory=time.time)
    participants: dict[str, Participant] = field(default_factory=dict)
    _stream_tokens: dict[tuple[str, str], tuple[str, float]] = field(default_factory=dict, repr=False)

    def _audio_token_for(self, track_id: str, user_id: str) -> str:
        """Return a stable signed audio token for (user_id, track_id) within this Jam room."""
        key = (user_id, track_id)
        now = time.time()
        cached = self._stream_tokens.get(key)
        if cached is not None and cached[1] - now > 3600:
            return cached[0]
        token = make_audio_token(track_id, user_id)
        try:
            expires_at = float(token.split('.', 1)[0])
        except (ValueError, IndexError):
            expires_at = now + 3600
        self._stream_tokens[key] = (token, expires_at)
        return token

    def clear_tokens_for(self, user_id: str) -> None:
        stale = [key for key in self._stream_tokens if key[0] == user_id]
        for key in stale:
            self._stream_tokens.pop(key, None)

    def current_position_ms(self, now_ms: int | None = None) -> int:
        now = now_ms if now_ms is not None else _now_ms()
        if not self.is_playing:
            return max(0, self.position_ms)
        elapsed = max(0, now - self.updated_at_ms)
        pos = self.position_ms + elapsed
        if 0 <= self.index < len(self.queue):
            dur_ms = int(float(self.queue[self.index].get('duration') or 0) * 1000)
            if dur_ms > 0:
                pos = min(pos, dur_ms)
        return max(0, pos)

    def can_control(self, user_id: str) -> bool:
        return user_id == self.host_id or self.guests_can_control

    def touch(self, bump_version: bool = True) -> None:
        self.last_activity = time.time()
        if bump_version:
            self.version += 1

    def serialize_for(self, user_id: str, db: Session | None = None) -> dict[str, Any]:
        """Serialize room snapshot with per-recipient signed audio stream URLs."""
        track_ids = [item['id'] for item in self.queue if item.get('id')]
        ready_map: dict[str, Track] = {}
        if track_ids and db is not None:
            rows = db.scalars(select(Track).where(Track.id.in_(track_ids))).all()
            ready_map = {row.id: row for row in rows}
        serialized_queue = []
        for item in self.queue:
            tid = item.get('id') or ''
            row = ready_map.get(tid)
            stream_url = None
            artwork_url = item.get('artworkUrl')
            status = item.get('status') or ('ready' if tid else 'external')
            if row is not None and row.status == 'ready' and row.file_name:
                stream_url = f'/api/stream/{row.id}?t={self._audio_token_for(row.id, user_id)}'
                status = 'ready'
                if row.artwork_path and safe_file_name(row.artwork_path):
                    artwork_url = f'/api/artwork/{row.id}'
                elif row.thumbnail_url:
                    artwork_url = allowed_image_url(row.thumbnail_url) or artwork_url
            elif tid and status == 'ready':
                stream_url = f'/api/stream/{tid}?t={self._audio_token_for(tid, user_id)}'
            serialized_queue.append({
                'id': tid,
                'videoId': item.get('videoId') or (row.video_id if row else ''),
                'title': item.get('title') or (row.title if row else ''),
                'artist': item.get('artist') or (row.artist if row else ''),
                'album': item.get('album') or (row.album if row else ''),
                'duration': item.get('duration') or (row.duration if row else 0),
                'artworkUrl': artwork_url,
                'status': status,
                'streamUrl': stream_url,
                'addedBy': item.get('addedBy') or '',
            })
        members = [
            {
                'id': member.user_id,
                'username': member.username,
                'displayName': member.display_name,
                'isHost': member.user_id == self.host_id,
                'client': member.client,
            }
            for member in sorted(
                self.participants.values(),
                key=lambda p: (0 if p.user_id == self.host_id else 1, p.joined_at),
            )
        ]
        now_ms = _now_ms()
        return {
            'code': self.code,
            'hostId': self.host_id,
            'hostName': self.host_name,
            'isHost': user_id == self.host_id,
            'guestsCanControl': self.guests_can_control,
            'canControl': self.can_control(user_id),
            'queue': serialized_queue,
            'index': self.index if 0 <= self.index < len(serialized_queue) else 0,
            'isPlaying': self.is_playing,
            'positionMs': self.current_position_ms(now_ms),
            'updatedAtMs': now_ms,
            'version': self.version,
            'participants': members,
            'participantCount': len(members),
        }


class JamManager:
    def __init__(self) -> None:
        self._rooms: dict[str, JamRoom] = {}
        self._lock = asyncio.Lock()

    def _prune_stale(self) -> None:
        cutoff = time.time() - _ROOM_IDLE_SECONDS
        stale = [
            code for code, room in self._rooms.items()
            if room.last_activity < cutoff and not any(p.sockets for p in room.participants.values())
        ]
        for code in stale:
            self._rooms.pop(code, None)

    def _new_code(self) -> str:
        for _ in range(32):
            code = ''.join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
            if code not in self._rooms:
                return code
        raise HTTPException(status_code=503, detail='Could not allocate a Jam code.')

    def create(
        self,
        user: User,
        *,
        tracks: list[dict[str, Any]] | None = None,
        index: int = 0,
        position_ms: int = 0,
        is_playing: bool = False,
        guests_can_control: bool = True,
        client: str = 'web',
    ) -> JamRoom:
        self._prune_stale()
        code = self._new_code()
        display = user.display_name or user.username
        cleaned = [t for t in (_sanitize_track(item, display) for item in (tracks or [])[:_MAX_QUEUE]) if t]
        safe_index = index if 0 <= index < len(cleaned) else 0
        room = JamRoom(
            code=code,
            host_id=user.id,
            host_name=display,
            guests_can_control=bool(guests_can_control),
            queue=cleaned,
            index=safe_index,
            is_playing=bool(is_playing) and bool(cleaned),
            position_ms=max(0, int(position_ms or 0)),
            updated_at_ms=_now_ms(),
        )
        room.participants[user.id] = Participant(
            user_id=user.id,
            username=user.username,
            display_name=display,
            client=client if client in ('web', 'android') else 'web',
        )
        self._rooms[code] = room
        return room

    def get(self, code: str) -> JamRoom | None:
        self._prune_stale()
        return self._rooms.get(code)

    def remove_room(self, code: str) -> JamRoom | None:
        return self._rooms.pop(code, None)

    def reset(self) -> None:
        self._rooms.clear()

    async def broadcast_state(self, room: JamRoom) -> None:
        sockets: list[tuple[str, WebSocket]] = []
        for uid, member in list(room.participants.items()):
            for ws in list(member.sockets):
                sockets.append((uid, ws))
        if not sockets:
            return
        with session_scope() as db:
            payloads = {
                uid: {'type': 'state', 'room': room.serialize_for(uid, db), 'serverTimeMs': _now_ms()}
                for uid in {uid for uid, _ in sockets}
            }
        dead: list[tuple[str, WebSocket]] = []
        for uid, ws in sockets:
            try:
                await ws.send_json(payloads[uid])
            except Exception:
                dead.append((uid, ws))
        for uid, ws in dead:
            member = room.participants.get(uid)
            if member:
                member.sockets.discard(ws)

    async def remove_participant(self, code: str, room: JamRoom, user_id: str) -> bool:
        """Remove a participant, close their sockets, transfer host if needed, and broadcast."""
        removed = room.participants.pop(user_id, None)
        room.clear_tokens_for(user_id)
        if removed:
            for ws in list(removed.sockets):
                try:
                    await ws.close(code=1000)
                except Exception:
                    pass
            removed.sockets.clear()
        if not room.participants:
            self.remove_room(code)
            return True
        if room.host_id == user_id:
            next_host = sorted(room.participants.values(), key=lambda p: p.joined_at)[0]
            room.host_id = next_host.user_id
            room.host_name = next_host.display_name
        room.touch()
        await self.broadcast_state(room)
        return False

    async def broadcast_ended(self, room: JamRoom, reason: str = 'Host ended the Jam.') -> None:
        sockets = [ws for member in list(room.participants.values()) for ws in list(member.sockets)]
        for ws in sockets:
            try:
                await ws.send_json({'type': 'ended', 'reason': reason})
            except Exception:
                pass
            try:
                await ws.close(code=1000)
            except Exception:
                pass
        for member in room.participants.values():
            member.sockets.clear()


manager = JamManager()


def _require_jam_user(user: User = Depends(require_user), db: Session = Depends(get_db)) -> User:
    require_access(db, user)
    return user


def _authenticate_websocket(ws: WebSocket) -> User | None:
    token = ws.cookies.get(SESSION_COOKIE) or ''
    if len(token) < 20 or token.startswith('sha256:'):
        return None
    now = time.time()
    digest = 'sha256:' + hashlib.sha256(token.encode()).hexdigest()
    with session_scope() as db:
        session = db.get(UserSession, digest) or db.get(UserSession, token)
        if session is None or session.expires_at <= now:
            return None
        user = db.get(User, session.user_id)
        if user is None or not allowed_account(user):
            return None
        if not has_access(db, user):
            return None
        return User(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            password_hash='',
            role=user.role,
            created_at=user.created_at,
        )


@router.post('')
def create_jam(payload: dict[str, Any] | None = None, user: User = Depends(_require_jam_user), db: Session = Depends(get_db)):
    """Create a new Jam room, optionally seeded with the host's current queue and playhead."""
    body = payload or {}
    tracks = body.get('tracks') if isinstance(body.get('tracks'), list) else []
    try:
        index = int(body.get('index') or 0)
        position_ms = int(body.get('positionMs') or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail='Invalid playback index or position.')
    room = manager.create(
        user,
        tracks=tracks,
        index=index,
        position_ms=position_ms,
        is_playing=bool(body.get('isPlaying')),
        guests_can_control=bool(body.get('guestsCanControl', True)),
        client=str(body.get('client') or 'web').lower(),
    )
    return {'room': room.serialize_for(user.id, db), 'serverTimeMs': _now_ms()}


@router.get('/{code}')
def get_jam(code: str, user: User = Depends(_require_jam_user), db: Session = Depends(get_db)):
    """Inspect and join-check an active Jam room by 6-character code."""
    normalized = _normalize_code(code)
    room = manager.get(normalized)
    if room is None:
        raise HTTPException(status_code=404, detail='Jam session not found or has ended.')
    if user.id not in room.participants:
        room.participants[user.id] = Participant(
            user_id=user.id,
            username=user.username,
            display_name=user.display_name or user.username,
        )
        room.touch(bump_version=False)
    return {'room': room.serialize_for(user.id, db), 'serverTimeMs': _now_ms()}


@router.post('/{code}/leave')
async def leave_jam(code: str, user: User = Depends(_require_jam_user)):
    """Leave a Jam room. Transfers host if the host leaves while others remain."""
    normalized = _normalize_code(code)
    room = manager.get(normalized)
    if room is None:
        return {'ok': True}
    ended = await manager.remove_participant(normalized, room, user.id)
    return {'ok': True, 'ended': ended}


@router.delete('/{code}')
async def end_jam(code: str, user: User = Depends(_require_jam_user)):
    """End a Jam room immediately (host or admin only)."""
    normalized = _normalize_code(code)
    room = manager.get(normalized)
    if room is None:
        return {'ok': True}
    if room.host_id != user.id and user.role not in ('admin', 'superadmin'):
        raise HTTPException(status_code=403, detail='Only the host can end this Jam.')
    manager.remove_room(normalized)
    await manager.broadcast_ended(room)
    return {'ok': True}


@router.websocket('/{code}/ws')
async def jam_websocket(websocket: WebSocket, code: str, client: str = 'web'):
    """Real-time Jam state sync and collaborative command socket."""
    try:
        normalized = _normalize_code(code)
    except HTTPException:
        await websocket.close(code=4400)
        return
    user = _authenticate_websocket(websocket)
    if user is None:
        await websocket.close(code=4401)
        return
    room = manager.get(normalized)
    if room is None:
        await websocket.close(code=4404)
        return

    await websocket.accept()
    client_kind = client.lower() if client.lower() in ('web', 'android') else 'web'
    member = room.participants.get(user.id)
    if member is None:
        member = Participant(
            user_id=user.id,
            username=user.username,
            display_name=user.display_name or user.username,
            client=client_kind,
        )
        room.participants[user.id] = member
    else:
        member.client = client_kind
    member.sockets.add(websocket)
    room.touch()
    await manager.broadcast_state(room)

    try:
        while True:
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                continue
            action = str(message.get('type') or '').strip().lower()
            if action == 'ping' or action == 'sync':
                with session_scope() as db:
                    await websocket.send_json({
                        'type': 'state',
                        'room': room.serialize_for(user.id, db),
                        'serverTimeMs': _now_ms(),
                    })
                continue

            if action == 'leave':
                member.sockets.discard(websocket)
                await manager.remove_participant(normalized, room, user.id)
                try:
                    await websocket.close(code=1000)
                except Exception:
                    pass
                return

            if action == 'track_ended':
                try:
                    finished_idx = int(message.get('index', -1))
                except (TypeError, ValueError):
                    continue
                if room.is_playing and room.queue and finished_idx == room.index:
                    now_ms = _now_ms()
                    dur_ms = int(float(room.queue[room.index].get('duration') or 0) * 1000)
                    near_end = dur_ms <= 0 or room.current_position_ms(now_ms) >= max(0, dur_ms - 5000)
                    if room.can_control(user.id) or near_end:
                        if room.index + 1 < len(room.queue):
                            room.index += 1
                            room.position_ms = 0
                            room.is_playing = True
                        else:
                            room.position_ms = 0
                            room.is_playing = False
                        room.updated_at_ms = now_ms
                        room.touch()
                        await manager.broadcast_state(room)
                continue

            if action == 'end':
                if room.host_id != user.id and user.role not in ('admin', 'superadmin'):
                    await websocket.send_json({'type': 'error', 'message': 'Only the host can end this Jam.'})
                    continue
                manager.remove_room(normalized)
                await manager.broadcast_ended(room)
                return

            if action == 'set_permissions':
                if room.host_id != user.id:
                    await websocket.send_json({'type': 'error', 'message': 'Only the host can change Jam permissions.'})
                    continue
                room.guests_can_control = bool(message.get('guestsCanControl'))
                room.touch()
                await manager.broadcast_state(room)
                continue

            if action == 'add_track':
                track = _sanitize_track(message.get('track') or {}, member.display_name)
                if track is None:
                    await websocket.send_json({'type': 'error', 'message': 'Invalid track.'})
                    continue
                if len(room.queue) >= _MAX_QUEUE:
                    await websocket.send_json({'type': 'error', 'message': 'Jam queue is full.'})
                    continue
                was_empty = len(room.queue) == 0
                room.queue.append(track)
                if was_empty:
                    room.index = 0
                    room.position_ms = 0
                    room.is_playing = True
                    room.updated_at_ms = _now_ms()
                room.touch()
                await manager.broadcast_state(room)
                continue

            # All playback transport & queue mutation commands below check control permission
            if not room.can_control(user.id):
                await websocket.send_json({'type': 'error', 'message': 'Only the host can control playback right now.'})
                continue

            now_ms = _now_ms()
            if action == 'play':
                if 'positionMs' in message and message['positionMs'] is not None:
                    room.position_ms = max(0, int(message['positionMs']))
                else:
                    room.position_ms = room.current_position_ms(now_ms)
                room.is_playing = bool(room.queue)
                room.updated_at_ms = now_ms
            elif action == 'pause':
                if 'positionMs' in message and message['positionMs'] is not None:
                    room.position_ms = max(0, int(message['positionMs']))
                else:
                    room.position_ms = room.current_position_ms(now_ms)
                room.is_playing = False
                room.updated_at_ms = now_ms
            elif action == 'seek':
                room.position_ms = max(0, int(message.get('positionMs') or 0))
                room.updated_at_ms = now_ms
            elif action == 'set_track':
                idx = int(message.get('index') or 0)
                if 0 <= idx < len(room.queue):
                    room.index = idx
                    room.position_ms = max(0, int(message.get('positionMs') or 0))
                    room.is_playing = bool(message.get('isPlaying', True))
                    room.updated_at_ms = now_ms
            elif action == 'next':
                if room.queue and room.index + 1 < len(room.queue):
                    room.index += 1
                    room.position_ms = 0
                    room.is_playing = True
                    room.updated_at_ms = now_ms
            elif action == 'previous':
                if room.queue:
                    if room.current_position_ms(now_ms) > 3000 or room.index == 0:
                        room.position_ms = 0
                    else:
                        room.index = max(0, room.index - 1)
                        room.position_ms = 0
                    room.updated_at_ms = now_ms
            elif action == 'set_queue':
                raw_tracks = message.get('tracks') if isinstance(message.get('tracks'), list) else []
                cleaned = [t for t in (_sanitize_track(item, member.display_name) for item in raw_tracks[:_MAX_QUEUE]) if t]
                if cleaned:
                    idx = int(message.get('index') or 0)
                    room.queue = cleaned
                    room.index = idx if 0 <= idx < len(cleaned) else 0
                    room.position_ms = max(0, int(message.get('positionMs') or 0))
                    room.is_playing = bool(message.get('isPlaying', True))
                    room.updated_at_ms = now_ms
            elif action == 'remove_track':
                idx = int(message.get('index') or -1)
                if 0 <= idx < len(room.queue):
                    room.queue.pop(idx)
                    if not room.queue:
                        room.index = 0
                        room.is_playing = False
                        room.position_ms = 0
                    elif idx < room.index:
                        room.index -= 1
                    elif idx == room.index:
                        room.index = min(room.index, len(room.queue) - 1)
                        room.position_ms = 0
                    room.updated_at_ms = now_ms
            else:
                continue

            room.touch()
            await manager.broadcast_state(room)
    except WebSocketDisconnect:
        pass
    except Exception:
        log.debug('jam websocket closed with error for %s', normalized, exc_info=True)
    finally:
        member.sockets.discard(websocket)
        if not member.sockets and room.participants.get(user.id) is member and normalized in manager._rooms:
            # Keep participant briefly only if they still have another open tab; otherwise remove
            await manager.remove_participant(normalized, room, user.id)
