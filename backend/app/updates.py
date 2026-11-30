"""Tell phones when a new Muify build is on disk."""
from __future__ import annotations

import base64
import json
import logging
import re
import threading

from cryptography.hazmat.primitives import serialization
from pywebpush import WebPushException, webpush
from sqlalchemy import select

from .config import get_settings
from .db import session_scope
from .models import PushSubscription

log = logging.getLogger('muify')
_ASSET = re.compile(r'assets/index-([A-Za-z0-9_-]+)\.js')


def frontend_revision() -> str:
    """Implement `frontend revision` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    index = get_settings().root / 'frontend' / 'dist' / 'index.html'
    try:
        match = _ASSET.search(index.read_text(encoding='utf-8'))
    except OSError:
        return get_settings().build
    return match.group(1) if match else get_settings().build


def vapid_public_key() -> str:
    """Implement `vapid public key` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    raw = _vapid().public_key.public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    return base64.urlsafe_b64encode(raw).decode('ascii').rstrip('=')


def _vapid():
    """Provide the internal `vapid` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from py_vapid import Vapid

    path = get_settings().root / 'data' / 'vapid_private.pem'
    if path.exists():
        return Vapid.from_file(str(path))
    path.parent.mkdir(parents=True, exist_ok=True)
    key = Vapid()
    key.generate_keys()
    key.save_key(str(path))
    try:
        path.chmod(0o600)
    except OSError:
        pass
    return key


def send_update_pushes() -> None:
    """Implement `send update pushes` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    private = get_settings().root / 'data' / 'vapid_private.pem'
    if not private.exists():
        vapid_public_key()
    payload = json.dumps({
        'app': 'muify',
        'title': 'Muify updated',
        'body': 'Tap to open the latest version.',
        'revision': frontend_revision(),
    })
    with session_scope() as db:
        rows = list(db.scalars(select(PushSubscription)).all())
    for row in rows:
        try:
            webpush(
                subscription_info={
                    'endpoint': row.endpoint,
                    'keys': {'p256dh': row.p256dh, 'auth': row.auth},
                },
                data=payload,
                vapid_private_key=str(private),
                vapid_claims={'sub': 'mailto:muify@localhost'},
                ttl=120,
            )
        except WebPushException as exc:
            status = getattr(getattr(exc, 'response', None), 'status_code', None)
            if status in {404, 410}:
                _drop(row.endpoint)
        except Exception:
            log.exception('Could not deliver an update notice')


def _drop(endpoint: str) -> None:
    """Provide the internal `drop` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        row = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == endpoint))
        if row is not None:
            db.delete(row)


def watch_updates(stop: threading.Event) -> None:
    """Implement `watch updates` for frontend update notifications. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    marker = get_settings().root / 'data' / 'revision'
    current = frontend_revision()
    try:
        previous = marker.read_text(encoding='utf-8').strip()
    except OSError:
        previous = ''
    if previous and previous != current:
        send_update_pushes()
    try:
        marker.parent.mkdir(parents=True, exist_ok=True)
        marker.write_text(current, encoding='utf-8')
    except OSError:
        log.exception('Could not record the current Muify revision')
    while not stop.wait(2):
        latest = frontend_revision()
        if latest == current:
            continue
        current = latest
        try:
            marker.write_text(current, encoding='utf-8')
        except OSError:
            pass
        send_update_pushes()
