"""Prevent maintenance restoration while an upgraded API/worker is running."""
from contextlib import contextmanager
import fcntl
from .config import get_settings

@contextmanager
def runtime_lock(exclusive=False):
    """Implement `runtime lock` for single-process maintenance locking. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    path=get_settings().database.with_suffix('.runtime.lock')
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('a') as handle:
        path.chmod(0o600)
        try:
            fcntl.flock(handle.fileno(),(fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)|fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError('Stop the API and all download workers before restoring the database.') from error
        try: yield
        finally: fcntl.flock(handle.fileno(),fcntl.LOCK_UN)
