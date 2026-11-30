"""Persist queue-consumer liveness so an idle or crashed worker is distinguishable."""
import os
import time
from sqlalchemy import select
from .admin_models import WorkerHeartbeat
from .admin_settings import value
from .db import session_scope


def heartbeat(state='running'):
    """Implement `heartbeat` for worker health reporting. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        key='downloads-'+str(os.getpid())
        row=db.get(WorkerHeartbeat,key)
        if row:
            row.last_seen=time.time(); row.state=state
        else:
            db.add(WorkerHeartbeat(id=key,last_seen=time.time(),state=state))


def status(db):
    """Implement `status` for worker health reporting. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    now=time.time()
    rows=list(db.scalars(select(WorkerHeartbeat).where(WorkerHeartbeat.last_seen>now-45,WorkerHeartbeat.state.in_(('running','retrying')))))
    available=bool(rows)
    state='running' if any(r.state=='running' for r in rows) else 'retrying' if rows else 'unavailable'
    message='' if state=='running' else 'The download worker is retrying after a temporary server error.' if state=='retrying' else 'The download worker is unavailable. Queued songs are preserved until it is running again.'
    if available and (value(db,'queue_paused') or value(db,'maintenance')):
        state='paused'; message='The download queue is paused by the administrator.'
    return {'state':state,'available':available,'last_seen':max((r.last_seen for r in rows),default=None),'message':message}
