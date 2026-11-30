"""Passwords, sessions, audio tokens, and YouTube URL checks.

Passwords stay compatible with accounts created by the previous Senak server.
Downloads only ever use a validated 11-character video id, never a raw user URL.
"""
from __future__ import annotations

from hashlib import pbkdf2_hmac, sha256
import hmac
import re
import secrets
import time
from urllib.parse import parse_qs, unquote, urlparse

from .config import get_settings

PBKDF2_ROUNDS = 200_000
USERNAME_RE = re.compile(r'^[a-z0-9_]{3,24}$')
YOUTUBE_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
YOUTUBE_HOSTS = {
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
}
IMAGE_HOSTS = {
    'i.ytimg.com',
    'i9.ytimg.com',
    'yt3.ggpht.com',
    'yt3.googleusercontent.com',
    'lh3.googleusercontent.com',
}
SESSION_COOKIE = 'senak_session'
# Browsers may cap this. Each visit refreshes the cookie, so an open app stays signed in.
SESSION_MAX_AGE = 10 * 365 * 24 * 60 * 60


def normalize_username(raw: str) -> str | None:
    """Implement `normalize username` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    value = (raw or '').strip().lower()
    return value if USERNAME_RE.fullmatch(value) else None


def hash_password(password: str, salt: str | None = None) -> str:
    """Implement `hash password` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    salt = salt or secrets.token_hex(16)
    digest = pbkdf2_hmac('sha256', password.encode(), salt.encode(), PBKDF2_ROUNDS).hex()
    return f'pbkdf2${PBKDF2_ROUNDS}${salt}${digest}'


def verify_password(password: str, stored: str) -> bool:
    """Implement `verify password` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    try:
        scheme, rounds, salt, digest = stored.split('$', 3)
        if scheme != 'pbkdf2':
            return False
        check = pbkdf2_hmac('sha256', password.encode(), salt.encode(), int(rounds)).hex()
        return hmac.compare_digest(check, digest)
    except (ValueError, TypeError):
        return False


def new_session_token() -> str:
    """Implement `new session token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return secrets.token_urlsafe(32)


def audio_secret() -> bytes:
    """Implement `audio secret` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings = get_settings()
    settings.secret_file.parent.mkdir(parents=True, exist_ok=True)
    if settings.secret_file.exists():
        return settings.secret_file.read_bytes().strip()
    secret = secrets.token_bytes(32)
    settings.secret_file.write_bytes(secret)
    try:
        settings.secret_file.chmod(0o600)
    except OSError:
        pass
    return secret


def make_audio_token(track_id: str, user_id: str) -> str:
    """Implement `make audio token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    expires = int(time.time()) + get_settings().audio_token_seconds
    message = f'{track_id}:{user_id}:{expires}'.encode()
    signature = hmac.new(audio_secret(), message, sha256).hexdigest()[:32]
    return f'{expires}.{user_id}.{signature}'


def verify_audio_token(track_id: str, token: str) -> str | None:
    """Implement `verify audio token` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    try:
        expires_s, user_id, signature = token.split('.', 2)
        expires = int(expires_s)
    except ValueError:
        return None
    if not user_id or expires < int(time.time()):
        return None
    message = f'{track_id}:{user_id}:{expires}'.encode()
    expected = hmac.new(audio_secret(), message, sha256).hexdigest()[:32]
    if not hmac.compare_digest(expected, signature):
        return None
    from .db import session_scope
    from .models import User
    from .admin_auth import allowed_account
    with session_scope() as db:
        user = db.get(User, user_id)
        if not user or not allowed_account(user) or expires - get_settings().audio_token_seconds <= user.audio_revoked_at:
            return None
    return user_id


def parse_youtube_id(raw: str) -> str | None:
    """Return a video id, or None when the input is not a YouTube id or URL.

    Private hosts, other sites, and credentialed URLs are rejected so a download
    cannot be aimed at an internal address.
    """
    value = (raw or '').strip()
    if not value or any(ord(ch) < 32 for ch in value):
        return None
    if YOUTUBE_ID.fullmatch(value):
        return value
    if not re.match(r'^https?://', value, re.I):
        return None
    try:
        parsed = urlparse(value)
    except ValueError:
        return None
    if parsed.username or parsed.password:
        return None
    host = (parsed.hostname or '').lower().removeprefix('www.')
    if host not in YOUTUBE_HOSTS:
        return None
    try:
        if parsed.port not in (None, 80, 443):
            return None
    except ValueError:
        return None
    if host == 'youtu.be':
        candidate = unquote(parsed.path.strip('/').split('/')[0] if parsed.path.strip('/') else '')
        return candidate if YOUTUBE_ID.fullmatch(candidate) else None
    query = parse_qs(parsed.query)
    if 'v' in query and YOUTUBE_ID.fullmatch(query['v'][0]):
        return query['v'][0]
    parts = [part for part in parsed.path.split('/') if part]
    if len(parts) >= 2 and parts[0] in {'embed', 'shorts', 'live', 'v'} and YOUTUBE_ID.fullmatch(parts[1]):
        return parts[1]
    return None


def watch_url(video_id: str) -> str:
    """Implement `watch url` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not YOUTUBE_ID.fullmatch(video_id):
        raise ValueError('Invalid video id')
    return f'https://www.youtube.com/watch?v={video_id}'


def allowed_image_url(raw: str | None) -> str:
    """Implement `allowed image url` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    value = (raw or '').strip()
    if not value.startswith('https://'):
        return ''
    try:
        parsed = urlparse(value)
    except ValueError:
        return ''
    host = (parsed.hostname or '').lower()
    if host not in IMAGE_HOSTS:
        return ''
    return value


def safe_file_name(name: str) -> bool:
    """Implement `safe file name` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not name or name in {'.', '..'}:
        return False
    if '/' in name or '\\' in name or '\x00' in name:
        return False
    return not name.startswith('.')


def artist_key(name: str) -> str:
    """Implement `artist key` for authentication and media-access security. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return ' '.join((name or '').casefold().split())
