from threading import Event, Thread

import pytest

from backend.app import db, worker
from backend.app.library import enqueue
from backend.app.models import Job, User
from test_muify import VIDEO, signup


def test_worker_wakes_after_commit_and_ignores_rolled_back_jobs(client, monkeypatch):
    user_id = signup(client)['id']
    waiting = Event()
    claimed = Event()
    stop = Event()
    jobs = []

    class Wakeup(Event):
        def wait(self, timeout=None):
            waiting.set()
            # The regular poll cannot satisfy the claim assertion.
            return super().wait(10)

    wakeup = Wakeup()
    monkeypatch.setattr(db, 'download_jobs_changed', wakeup)
    monkeypatch.setattr(worker, 'download_jobs_changed', wakeup)

    def run_job(job_id):
        with db.session_scope() as session:
            jobs.append(session.get(Job, job_id).status)
        claimed.set()
        return 'ok'

    monkeypatch.setattr(worker, '_run', run_job)
    thread = Thread(target=worker.worker_loop, args=(stop,), daemon=True)
    thread.start()
    try:
        assert waiting.wait(3)
        with pytest.raises(ValueError, match='abort'):
            with db.session_scope() as session:
                enqueue(session, session.get(User, user_id), {'videoId': VIDEO})
                assert not wakeup.is_set()
                raise ValueError('abort')
        assert not wakeup.is_set()
        with db.session_scope() as session:
            enqueue(session, session.get(User, user_id), {'videoId': VIDEO})
            assert not wakeup.is_set()
        assert claimed.wait(3)
    finally:
        stop.set()
        wakeup.set()
        thread.join(3)
    assert not thread.is_alive()
    assert jobs == ['downloading']
