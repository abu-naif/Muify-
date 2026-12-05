"""Engine and sessions. Foreign keys and WAL are enabled on every connection."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from threading import Event

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from .config import get_settings

download_jobs_changed = Event()

_engine = None
_Session: sessionmaker[Session] | None = None


def _on_connect(dbapi_connection, _connection_record) -> None:
    """Provide the internal `on connect` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    cursor = dbapi_connection.cursor()
    cursor.execute('PRAGMA foreign_keys=ON')
    cursor.execute('PRAGMA journal_mode=WAL')
    cursor.execute('PRAGMA busy_timeout=5000')
    cursor.close()


def get_engine():
    """Implement `get engine` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global _engine, _Session
    if _engine is None:
        settings = get_settings()
        settings.database.parent.mkdir(parents=True, exist_ok=True)
        _engine = create_engine(
            f'sqlite:///{settings.database}',
            connect_args={'check_same_thread': False, 'timeout': 30},
        )
        event.listen(_engine, 'connect', _on_connect)
        _Session = sessionmaker(bind=_engine, expire_on_commit=False, autoflush=False)
    return _engine


def get_sessionmaker() -> sessionmaker[Session]:
    """Implement `get sessionmaker` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    get_engine()
    assert _Session is not None
    return _Session


def commit_session(db: Session) -> None:
    db.commit()
    from .playback_timing import mark
    job_id = db.info.pop("playback_enqueue_job", None)
    if job_id:
        mark("enqueue_transaction_committed", job_id=job_id)
    if db.info.pop("download_job_queued", False):
        mark("worker_wakeup_signaled", job_id=job_id)
        download_jobs_changed.set()


@contextmanager
def session_scope() -> Iterator[Session]:
    """Implement `session scope` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    db = get_sessionmaker()()
    try:
        yield db
        commit_session(db)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def get_db() -> Iterator[Session]:
    """Implement `get db` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        yield db


def reset_db() -> None:
    """Implement `reset db` for database session management. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    global _engine, _Session
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _Session = None
