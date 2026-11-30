"""Regression coverage for the live worker crash caused by SQLite contention."""
import asyncio
import sqlite3
import threading
import time
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from backend.app.db import get_engine, session_scope
from backend.app.models import Job, SearchCache
from test_muify import signup, _fake_acquire, VIDEO


def test_worker_recovers_from_startup_and_claim_lock_errors(client,monkeypatch):
    signup(client); _fake_acquire(monkeypatch)
    result=client.post('/api/downloads',json={'videoId':VIDEO})
    job_id=result.json()['job']['id']
    from backend.app import worker
    from backend.app import worker_health
    old_recover,old_claim,old_run=worker.recover_stale,worker.claim_job,worker._run
    stop=threading.Event()
    calls={'recover':0,'claim':0}
    def recover():
        calls['recover']+=1
        if calls['recover']==1: raise OperationalError('BEGIN IMMEDIATE',{},sqlite3.OperationalError('database is locked'))
        return old_recover()
    def claim():
        calls['claim']+=1
        if calls['claim']==1: raise OperationalError('BEGIN IMMEDIATE',{},sqlite3.OperationalError('database is locked'))
        return old_claim()
    def run(key):
        outcome=old_run(key)
        stop.set()
        return outcome
    monkeypatch.setattr(worker,'recover_stale',recover)
    monkeypatch.setattr(worker,'claim_job',claim)
    monkeypatch.setattr(worker,'_run',run)
    consumer=threading.Thread(target=worker.worker_loop,args=(stop,))
    consumer.start(); consumer.join(timeout=10)
    if consumer.is_alive(): stop.set(); consumer.join(timeout=5)
    assert not consumer.is_alive()
    with session_scope() as db:
        assert db.get(Job,job_id).status=='ready'
    assert calls['recover']>=2 and calls['claim']>=2


def test_busy_search_cache_does_not_wait_or_poison_request(make_client,monkeypatch):
    # Initialize schema without starting samplers: this test owns the writer lock
    # and needs a deterministic unlocked phase after releasing it.
    make_client()
    from backend.app import search
    payload={'songs':[],'artists':[],'albums':[]}
    monkeypatch.setattr(search,'_call_with_timeout',lambda query:payload)
    with get_engine().connect() as holder:
        holder.exec_driver_sql('BEGIN IMMEDIATE')
        try:
            with session_scope() as db:
                started=time.monotonic()
                assert search.cached_external(db,'test query')==payload
                assert time.monotonic()-started<1
                assert db.execute(text('SELECT 1')).scalar()==1
        finally:
            holder.rollback()
    with session_scope() as db:
        assert db.get(SearchCache,'test query') is None
        assert search.cached_external(db,'test query')==payload
    with session_scope() as db:
        assert db.get(SearchCache,'test query') is not None


def test_rate_limit_database_work_runs_off_event_loop(client,monkeypatch):
    from backend.app import admin_auth
    threads=[]
    async def run():
        import httpx
        event_loop_thread=threading.get_ident()
        def budget(key):
            threads.append(threading.get_ident())
            assert threads[-1]!=event_loop_thread
            return True
        monkeypatch.setattr(admin_auth,'api_rate_allowed',budget)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=client.app),base_url='http://testserver') as api:
            assert (await api.get('/api/health')).status_code==200
    asyncio.run(run())
    assert threads


def test_download_status_reports_missing_running_and_paused_worker(client):
    signup(client)
    client.post('/api/downloads',json={'videoId':VIDEO})
    reply=client.get('/api/downloads').json()
    assert reply['worker']['state']=='unavailable'
    assert reply['jobs'][0]['status']=='queued'
    from backend.app.worker_health import heartbeat
    heartbeat()
    assert client.get('/api/downloads').json()['worker']['state']=='running'
    from backend.app.admin_settings import set_values
    with session_scope() as db: set_values(db,{'queue_paused':True},'test')
    assert client.get('/api/downloads').json()['worker']['state']=='paused'
    heartbeat('stopped')
    assert client.get('/api/downloads').json()['worker']['state']=='unavailable'


def test_busy_rate_limiter_returns_actionable_retry_response(client,monkeypatch):
    from backend.app import admin_auth
    def busy(key): raise OperationalError('BEGIN IMMEDIATE',{},sqlite3.OperationalError('database is locked'))
    monkeypatch.setattr(admin_auth,'api_rate_allowed',busy)
    response=client.get('/api/health')
    assert response.status_code==503
    assert response.headers['retry-after']=='2'
    assert 'database is busy' in response.json()['error']
