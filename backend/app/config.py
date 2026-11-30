"""Paths and limits. Override with environment variables; nothing here is host-specific."""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _path(name: str, default: Path) -> Path:
    """Provide the internal `path` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    raw = os.environ.get(name)
    if not raw:
        return default
    return Path(raw).expanduser().resolve()


@dataclass(frozen=True)
class Settings:
    root: Path
    database: Path
    music_dir: Path
    artwork_dir: Path
    temp_dir: Path
    secret_file: Path
    max_tracks: int
    max_bytes: int
    job_delay_seconds: float
    max_attempts: int
    rate_backoff_seconds: float
    embed_worker: bool
    audio_token_seconds: int
    search_cache_seconds: int
    build: str
    min_free_bytes: int
    pending_limit: int


@lru_cache
def get_settings() -> Settings:
    """Implement `get settings` for runtime configuration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    data = ROOT / 'data'
    return Settings(
        root=ROOT,
        database=_path('MUIFY_DATABASE', data / 'senak.sqlite3'),
        music_dir=_path('MUIFY_MUSIC_DIR', data / 'audio'),
        artwork_dir=_path('MUIFY_ARTWORK_DIR', data / 'artwork'),
        temp_dir=_path('MUIFY_TEMP_DIR', data / 'temporary'),
        secret_file=_path('MUIFY_SECRET_FILE', data / 'audio_secret'),
        max_tracks=int(os.environ.get('MUIFY_MAX_TRACKS', '1000')),
        max_bytes=int(os.environ.get('MUIFY_MAX_BYTES', str(80 * 1024 * 1024))),
        job_delay_seconds=float(os.environ.get('MUIFY_JOB_DELAY', '7')),
        max_attempts=int(os.environ.get('MUIFY_MAX_ATTEMPTS', '3')),
        rate_backoff_seconds=float(os.environ.get('MUIFY_RATE_BACKOFF', '60')),
        embed_worker=os.environ.get('MUIFY_EMBED_WORKER', '1') != '0',
        audio_token_seconds=14 * 24 * 60 * 60,
        search_cache_seconds=30 * 60,
        build=os.environ.get('MUIFY_BUILD', '100'),
        min_free_bytes=int(os.environ.get('MUIFY_MIN_FREE_BYTES', str(500 * 1024 * 1024))),
        pending_limit=int(os.environ.get('MUIFY_PENDING_LIMIT', '100')),
    )


def clear_settings() -> None:
    """Implement `clear settings` for runtime configuration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    get_settings.cache_clear()
