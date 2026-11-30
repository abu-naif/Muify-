"""Cross-worker conversion admission, using persisted job state as the lease."""
from contextlib import contextmanager
import time
from sqlalchemy import func, select
from .db import session_scope
from .models import Job
from .admin_settings import value
from .admin_limits import lock

@contextmanager
def conversion_slot(job_id):
    """Implement `conversion slot` for audio conversion admission. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .youtube import AcquireError, Cancelled
    from . import admin_ops
    started=time.monotonic()
    acquired=False
    while not acquired:
        with session_scope() as db:
            lock(db)
            job=db.get(Job,job_id)
            # Helpers are also used for local normalization without a queue job.
            if not job:
                acquired=True
            else:
                if job.status=='cancelled': raise Cancelled()
                if time.monotonic()-started>value(db,'download_timeout'): raise AcquireError('Conversion admission timed out.')
                count=db.scalar(select(func.count()).select_from(Job).where(Job.status=='processing')) or 0
                job.heartbeat_at=time.time()
                if not admin_ops.resource_paused and count<value(db,'conversion_concurrency'):
                    job.status='processing'; acquired=True
        if not acquired: time.sleep(1)
    try: yield
    finally:
        with session_scope() as db:
            job=db.get(Job,job_id)
            if job and job.status=='processing':
                job.status='downloading'; job.heartbeat_at=time.time()
