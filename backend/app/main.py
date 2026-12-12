"""Muify application. The UI is served from frontend/dist when it has been built."""
from __future__ import annotations

from contextlib import asynccontextmanager
import asyncio
import logging
import os
import threading
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from .compression import MetadataGZipMiddleware
from starlette.types import Scope

from .config import get_settings
from .db import get_engine, session_scope
from .migrate import import_legacy_songs
from .models import Base
from . import admin_models, subscription_models
from .admin_migrate import migrate
from .playback_timing import PlaybackTimingMiddleware, request_mark
from .routes import router
from .updates import watch_updates
from .worker import worker_loop

log = logging.getLogger('muify')


def init_db() -> None:
    """Implement `init db` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if os.environ.get('MUIFY_EXISTING_SUBSCRIPTIONS','retain') not in ('retain','require-approval'):
        raise RuntimeError('MUIFY_EXISTING_SUBSCRIPTIONS must be retain or require-approval.')
    settings = get_settings()
    for path in (settings.database.parent, settings.music_dir, settings.artwork_dir, settings.temp_dir):
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Upgrade existing columns before ORM queries; create missing tables afterwards.
    from sqlalchemy import inspect
    if inspect(get_engine()).has_table("users"):
        migrate(get_engine())
    Base.metadata.create_all(get_engine())
    migrate(get_engine())
    with get_engine().begin() as connection:
        connection.execute(text(
            'CREATE INDEX IF NOT EXISTS ix_library_user_plays ON library_items (user_id, play_count)'
        ))
        connection.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_tracks_artist_id ON tracks(artist_id) WHERE artist_id != ''"
        ))
        connection.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_tracks_album ON tracks(album) WHERE album != ''"
        ))
        connection.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_tracks_genre ON tracks(genre) WHERE genre != ''"
        ))
    with session_scope() as db:
        import_legacy_songs(db)
        from .deletion import recover_deletions
        recover_deletions(db)
        from .subscriptions import migrate_existing
        migrate_existing(db)
    try:
        settings.database.chmod(0o600)
    except OSError:
        pass


def _frontend_dir() -> Path:
    """Provide the internal `frontend dir` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return get_settings().root / 'frontend' / 'dist'


class HashedAssets(StaticFiles):
    async def get_response(self, path: str, scope: Scope):
        """Implement `get response` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        return response


def create_app() -> FastAPI:
    """Run the `create app` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        """Run the `lifespan` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        from .runtime_lock import runtime_lock
        app.state.shutting_down = asyncio.Event()
        guard = runtime_lock()
        guard.__enter__()
        init_db()
        stop = threading.Event()
        thread = None
        if get_settings().embed_worker:
            thread = threading.Thread(target=worker_loop, args=(stop,), name='muify-downloads', daemon=True)
            thread.start()
        from .admin_ops import monitor_loop
        monitor = threading.Thread(target=monitor_loop, args=(stop,), name="muify-monitor", daemon=True)
        monitor.start()
        from .storage_scan import scan_loop
        scanner = threading.Thread(target=scan_loop, args=(stop,), name="muify-scan", daemon=True)
        scanner.start()
        updates = None
        if os.environ.get('MUIFY_UPDATE_WATCH', '1') != '0':
            updates = threading.Thread(target=watch_updates, args=(stop,), name='muify-updates', daemon=True)
            updates.start()
        yield
        stop.set()
        monitor.join(timeout=15)
        scanner.join(timeout=12)
        if thread is not None:
            thread.join(timeout=2)
        if updates is not None:
            updates.join(timeout=2)
        guard.__exit__(None, None, None)

    app = FastAPI(title='Muify', lifespan=lifespan)

    @app.exception_handler(HTTPException)
    async def http_error(_request, exc: HTTPException):
        """Implement `http error` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        message = exc.detail if isinstance(exc.detail, str) else 'Request failed.'
        return JSONResponse({'error': message}, status_code=exc.status_code)

    @app.exception_handler(OperationalError)
    async def database_error(_request, exc: OperationalError):
        """Implement `database error` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        busy = any(word in str(exc.orig).lower() for word in ('locked', 'busy'))
        return JSONResponse({'error': 'The database is busy. Please retry shortly.' if busy else 'A database operation failed.'},
                            status_code=503 if busy else 500, headers={'Retry-After': '2'} if busy else {})

    app.include_router(router)
    from .admin_api import router as admin_router
    app.include_router(admin_router)
    from .subscription_api import router as subscription_router, admin_router as subscription_admin_router
    app.include_router(subscription_router)
    app.include_router(subscription_admin_router)
    from .jam import router as jam_router
    app.include_router(jam_router)
    init_db()

    @app.middleware('http')
    async def private_api(request: Request, call_next):
        """Implement `private api` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        from urllib.parse import urlparse
        from .admin_auth import api_rate_allowed, client_key
        from .admin_settings import value
        path = request.url.path
        if path.startswith('/api/'):
            if request.method not in ('GET', 'HEAD', 'OPTIONS'):
                origin = request.headers.get('origin')
                if (origin and urlparse(origin).netloc != request.headers.get('host')) or request.headers.get('sec-fetch-site') == 'cross-site':
                    return JSONResponse({'error': 'Cross-site request rejected.'}, status_code=403)
            if path not in ('/api/updates',) and not path.startswith(('/api/stream/', '/api/artwork/')):
                # SQLite may wait for a writer. Never block the ASGI event loop:
                # request teardown needs that loop to commit/release other writers.
                try:
                    request_mark(request, "api_rate_started")
                    permitted = await run_in_threadpool(api_rate_allowed, client_key(request))
                    request_mark(request, "api_rate_completed")
                except OperationalError as exc:
                    return await database_error(request, exc)
                if not permitted:
                    return JSONResponse({'error': 'API rate limit reached.'}, status_code=429)
        response = await call_next(request)
        from .routes import refresh_session_cookie
        refresh_session_cookie(request, response)
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'same-origin'
        response.headers['X-Frame-Options'] = 'DENY'
        response.headers['Content-Security-Policy'] = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
        path = request.url.path
        if path.startswith('/api/') and not path.startswith('/api/artwork/') and not path.startswith('/api/stream/'):
            response.headers['Cache-Control'] = 'private, no-store'
        return response

    from .bandwidth import BandwidthMiddleware
    app.add_middleware(BandwidthMiddleware)
    app.add_middleware(MetadataGZipMiddleware, minimum_size=800, compresslevel=5)

    app.add_middleware(PlaybackTimingMiddleware)

    dist = _frontend_dir()
    assets = dist / 'assets'
    if assets.is_dir():
        app.mount('/assets', HashedAssets(directory=assets), name='assets')

    @app.get('/{full_path:path}')
    def spa(full_path: str):
        """Implement `spa` for the FastAPI application lifecycle. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        if full_path == 'api' or full_path.startswith('api/'):
            raise HTTPException(status_code=404, detail='Not found.')
        root = _frontend_dir()
        if not root.is_dir():
            return JSONResponse({'ok': True, 'service': 'muify', 'ui': 'Build the frontend to serve the app.'})
        candidate = (root / full_path).resolve() if full_path else root / 'index.html'
        try:
            candidate.relative_to(root.resolve())
        except ValueError as error:
            raise HTTPException(status_code=404, detail='Not found.') from error
        if candidate.is_file():
            fresh = candidate.suffix in {'.html', '.webmanifest'} or candidate.name == 'sw.js'
            cache = 'no-cache' if fresh else 'public, max-age=86400'
            return FileResponse(candidate, headers={'Cache-Control': cache})
        index = root / 'index.html'
        if index.is_file():
            return FileResponse(index, headers={'Cache-Control': 'no-cache'})
        return JSONResponse({'ok': True, 'service': 'muify'})

    return app


_app: FastAPI | None = None


def __getattr__(name: str):
    """Provide the internal `getattr  ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global _app
    if name == 'app':
        if _app is None:
            _app = create_app()
        return _app
    raise AttributeError(name)
