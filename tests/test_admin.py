"""Administrative security and operational integration tests; isolated by conftest."""
import time
from sqlalchemy import select
from backend.app.models import User
from backend.app.db import session_scope
from test_muify import signup, _fake_acquire, VIDEO

def promote(client):
    signup(client)
    with session_scope() as db:
        user=db.scalar(select(User))
        user.role='superadmin'
    return client.get('/api/me').json()['user']['id']

def test_admin_auth_and_last_superadmin(client):
    assert client.get('/api/admin/overview').status_code==401
    signup(client)
    assert client.get('/api/admin/overview').status_code==403
    assert client.patch('/api/admin/settings',json={'listeners':20}).status_code==403
    with session_scope() as db:
        user=db.scalar(select(User)); user.role='superadmin'; uid=user.id
    assert client.get('/api/admin/overview').status_code==200
    assert client.patch(f'/api/admin/users/{uid}',json={'role':'user'}).status_code==409
    assert client.delete(f'/api/admin/users/{uid}?confirm=ada_lovelace').status_code==409
    assert client.patch(f'/api/admin/users/{uid}',json={'account_status':'banned'}).status_code==409

def test_settings_validate_persist_reset_and_audit(client):
    promote(client)
    for change in ({'listeners':0},{'listeners':True},{'audio_bitrate':999},{'unknown':4},{'cpu_warning':95}):
        assert client.patch('/api/admin/settings',json=change).status_code==400
    assert client.patch('/api/admin/settings',json={'listeners':15}).status_code==200
    settings=client.get('/api/admin/settings').json()['settings']
    assert next(s for s in settings if s['key']=='listeners')['value']==15
    assert client.patch('/api/admin/settings',json={'listeners':None}).status_code==200
    assert client.get('/api/admin/logs?q=setting.update').json()['total']==2

def test_cross_site_rate_limits_and_invitations(client):
    promote(client)
    assert client.patch('/api/admin/settings',json={'listeners':11},headers={'Origin':'https://evil.test'}).status_code==403
    assert client.patch('/api/admin/settings',json={'invitation_only':True,'login_attempts':3}).status_code==200
    code=client.post('/api/admin/invitations').json()['code']
    client.post('/api/logout')
    assert client.post('/api/signup',json={'username':'new_user','password':'long enough password'}).status_code==403
    payload={'username':'new_user','password':'long enough password','invitation':code}
    assert client.post('/api/signup',json=payload).status_code==201
    payload['username']='other_user'
    assert client.post('/api/signup',json=payload).status_code==403
    client.post('/api/logout')
    for _ in range(3):
        assert client.post('/api/login',json={'username':'new_user','password':'wrong'}).status_code==401
    assert client.post('/api/login',json={'username':'new_user','password':'wrong'}).status_code==429

def test_import_duplicate_metadata_delete_and_range_identity(client,monkeypatch):
    promote(client); _fake_acquire(monkeypatch,payload=b'0123456789'*1000)
    assert client.post('/api/admin/imports',json={'urls':[]}).status_code==400
    assert client.post('/api/admin/imports',json={'urls':['http://127.0.0.1/private']}).status_code==400
    payload={'urls':['https://youtu.be/'+VIDEO]}
    first=client.post('/api/admin/imports',json=payload)
    assert first.status_code==200,first.text
    track=first.json()['items'][0]['trackId']
    assert not client.post('/api/admin/imports',json=payload).json()['items'][0]['created']
    from backend.app.worker import process_next
    assert process_next().did
    assert client.patch('/api/admin/tracks/'+track,json={'title':'Updated','genre':'Ambient','featured':True}).status_code==200
    assert client.get('/api/admin/tracks?q=Updated').json()['total']==1
    response=client.get('/api/stream/'+track,headers={'Range':'bytes=4000-4999','Accept-Encoding':'gzip'})
    assert response.status_code==206
    assert response.headers['content-range']=='bytes 4000-4999/10000'
    assert 'content-encoding' not in response.headers
    assert response.content==b'0123456789'*100
    full=client.get('/api/stream/'+track,headers={'Accept-Encoding':'gzip'})
    assert 'content-encoding' not in full.headers
    assert full.content==b'0123456789'*1000
    assert client.post('/api/admin/tracks/delete',json={'ids':[track]}).status_code==400
    assert client.post('/api/admin/tracks/delete',json={'ids':[track],'confirm':'DELETE'}).json()['deleted']==1
    assert client.get('/api/stream/'+track).status_code==404
    assert client.get('/api/admin/tracks').json()['total']==0

def test_queue_concurrency_pause_cancel_retry_and_storage(client):
    promote(client)
    from backend.app.worker import claim_job
    client.patch('/api/admin/settings',json={'download_concurrency':1})
    for video in ('aaaaaaaaaaa','bbbbbbbbbbb'):
        assert client.post('/api/downloads',json={'videoId':video}).status_code==201
    first=claim_job(); assert first
    assert claim_job() is None
    assert client.post(f'/api/admin/jobs/{first}/cancel').status_code==200
    assert client.post(f'/api/admin/jobs/{first}/retry').status_code==200
    client.patch('/api/admin/settings',json={'queue_paused':True})
    assert claim_job() is None
    client.patch('/api/admin/settings',json={'storage_bytes':1})
    assert client.post('/api/downloads',json={'videoId':'ccccccccccc'}).status_code==507

def test_stream_limits_user_quotas_and_maintenance(client,monkeypatch):
    promote(client); _fake_acquire(monkeypatch,payload=b'abcdef')
    from backend.app.worker import process_next
    ids=[]
    for video in ('aaaaaaaaaaa','bbbbbbbbbbb'):
        ids.append(client.post('/api/downloads',json={'videoId':video}).json()['track']['id']); process_next()
    assert client.patch('/api/admin/settings',json={'streams_per_user':1}).status_code==200
    assert client.get('/api/stream/'+ids[0]).status_code==200
    # Preparing the next song must not take the only playback slot.
    assert client.get('/api/stream/'+ids[1], headers={'X-Muify-Prefetch': '1'}).status_code==200
    assert client.get('/api/stream/'+ids[0]).status_code==200
    # The song the listener just tapped replaces the previous one and starts.
    assert client.get('/api/stream/'+ids[1]).status_code==200
    assert client.patch('/api/admin/settings',json={'maintenance':True}).status_code==200
    assert client.get('/api/stream/'+ids[1]).status_code==200
    assert client.post('/api/downloads',json={'videoId':'ccccccccccc'}).status_code==503
    client.patch('/api/admin/settings',json={'maintenance':False,'daily_stream_bytes':12})
    assert client.get('/api/stream/'+ids[0]).status_code==429

def test_backup_integrity_and_resource_hysteresis(client):
    promote(client)
    from backend.app.admin_ops import run_backup, protect
    from backend.app import admin_ops
    response=client.post('/api/admin/backups')
    assert response.status_code==200
    key=response.json()['id']; run_backup(key)
    assert client.post('/api/admin/backups/'+key+'/verify').json()['valid'] is True
    response=client.get('/api/admin/backups/'+key+'/download')
    assert response.status_code==200 and response.content.startswith(b'SQLite format 3')
    admin_ops.critical_since=admin_ops.healthy_since=None; admin_ops.resource_paused=False
    with session_scope() as db:
        protect(db,{'cpuPercent':99},now=1000)
        assert not admin_ops.resource_paused
        protect(db,{'cpuPercent':99},now=1031)
        assert admin_ops.resource_paused
        protect(db,{'cpuPercent':10},now=1040)
        assert admin_ops.resource_paused
        protect(db,{'cpuPercent':10},now=1101)
        assert not admin_ops.resource_paused
    admin_ops.critical_since=admin_ops.healthy_since=None

def test_session_revocation_does_not_expose_token(client):
    uid=promote(client)
    rows=client.get(f'/api/admin/users/{uid}/sessions').json()['items']
    assert rows and 'token' not in rows[0]
    assert client.delete(f'/api/admin/users/{uid}/sessions?session_id='+rows[0]['id']).status_code==200
    assert client.get('/api/admin/overview').status_code==401

def test_totp_enrollment_replay_and_secret_redaction(client,monkeypatch):
    promote(client)
    from backend.app.totp import code_at
    current=time.time()
    response=client.post('/api/admin/security/totp/setup',json={'password':'correct horse battery'})
    assert response.status_code==200,response.text
    secret=response.json()['secret']
    code=code_at(secret,int(current//30))
    assert client.post('/api/admin/security/totp/enable',json={'password':'correct horse battery','code':code}).status_code==200
    users=client.get('/api/admin/users').json()['items']
    assert users[0]['two_factor_enabled'] is True
    assert secret not in str(users) and 'totp_secret' not in users[0]
    client.post('/api/logout')
    payload={'username':'ada_lovelace','password':'correct horse battery'}
    assert client.post('/api/login',json=payload).status_code==401
    assert client.post('/api/login',json={**payload,'otp':code}).status_code==401
    future_step=int(current//30)+1
    monkeypatch.setattr('backend.app.totp.time.time',lambda: future_step*30+1)
    assert client.post('/api/login',json={**payload,'otp':code_at(secret,future_step)}).status_code==200

def test_audio_token_revocation_and_hidden_tracks(client,monkeypatch):
    uid=promote(client); _fake_acquire(monkeypatch)
    from backend.app.worker import process_next
    track=client.post('/api/downloads',json={'videoId':VIDEO}).json()['track']['id']; process_next()
    url=client.get('/api/tracks/'+track).json()['track']['streamUrl']
    assert client.patch('/api/admin/tracks/'+track,json={'hidden':True}).status_code==200
    # Administrator preview remains available for hidden audio.
    assert client.get('/api/stream/'+track).status_code==200
    assert client.delete(f'/api/admin/users/{uid}/sessions').status_code==200
    assert client.get(url).status_code==401

def test_individual_playlist_and_favourite_quotas(client,monkeypatch):
    uid=promote(client); _fake_acquire(monkeypatch)
    from backend.app.worker import process_next
    ids=[]
    for video in ('aaaaaaaaaaa','bbbbbbbbbbb'):
        ids.append(client.post('/api/downloads',json={'videoId':video}).json()['track']['id']); process_next()
    client.patch(f'/api/admin/users/{uid}',json={'quotas':{'max_playlists':1,'max_playlist_songs':1,'max_favourites':1}})
    first=client.post('/api/playlists',json={'name':'One'}); assert first.status_code==201
    assert client.post('/api/playlists',json={'name':'Two'}).status_code==429
    key=first.json()['id']
    assert client.post(f'/api/playlists/{key}/tracks',json={'trackId':ids[0]}).status_code==200
    assert client.post(f'/api/playlists/{key}/tracks',json={'trackId':ids[1]}).status_code==429
    assert client.post('/api/favourites',json={'trackId':ids[0]}).status_code==200
    assert client.post('/api/favourites',json={'trackId':ids[1]}).status_code==429

def test_restore_confirmation_and_running_process_guard(client):
    promote(client)
    from backend.restore import restore
    from backend.app.admin_ops import run_backup
    import pytest
    key=client.post('/api/admin/backups').json()['id']; run_backup(key)
    with pytest.raises(ValueError,match='Confirmation'):
        restore(key,'wrong.db')
    from backend.app.config import get_settings
    with pytest.raises(RuntimeError,match='Stop the API'):
        restore(key,get_settings().database.name)

def test_offline_restore_creates_recovery_snapshot(make_client):
    from backend.app.admin_ops import run_backup,verify_backup
    from backend.app.config import get_settings
    from backend.restore import restore
    with make_client() as c:
        promote(c)
        key=c.post('/api/admin/backups').json()['id']; run_backup(key)
        c.patch('/api/admin/settings',json={'listeners':99})
        database=get_settings().database
    recovery=restore(key,database.name)
    assert recovery.is_file() and verify_backup(recovery)
    with make_client() as c:
        assert c.post('/api/login',json={'username':'ada_lovelace','password':'correct horse battery'}).status_code==200
        settings=c.get('/api/admin/settings').json()['settings']
        assert next(r for r in settings if r['key']=='listeners')['value']==10

def test_url_ports_and_crash_recovery(client,monkeypatch):
    promote(client); _fake_acquire(monkeypatch)
    from backend.app.worker import process_next
    for url in ('https://youtube.com:bad/watch?v=aaaaaaaaaaa','https://youtube.com:12345/watch?v=aaaaaaaaaaa'):
        assert client.post('/api/downloads',json={'url':url}).status_code==400
    track=client.post('/api/downloads',json={'videoId':VIDEO}).json()['track']['id']; process_next()
    from backend.app.models import Track
    from backend.app.config import get_settings
    from backend.app.deletion import recover_deletions
    with session_scope() as db:
        row=db.get(Track,track)
        source=get_settings().music_dir/row.file_name
        staged=source.with_name('.delete-'+track+'-'+source.name)
        source.rename(staged)
        recover_deletions(db)
        assert source.is_file() and not staged.exists()

def test_chunk_pacer_is_applied_without_buffering():
    import asyncio
    from backend.app.bandwidth import BandwidthMiddleware
    async def scenario():
        stamps=[]
        async def app(scope,receive,send):
            assert 'http.response.pathsend' not in scope['extensions']
            await send({'type':'http.response.start','status':200,'headers':[]})
            for index in range(2):
                await send({'type':'http.response.body','body':b'x'*10,'more_body':index==0})
        async def send(message):
            if message['type']=='http.response.body': stamps.append(asyncio.get_running_loop().time())
        async def receive(): return {'type':'http.request','body':b''}
        scope={'type':'http','path':'/api/stream/id','extensions':{'http.response.pathsend':{}},'state':{'stream_user':'user','stream_rates':(100,0)}}
        await BandwidthMiddleware(app)(scope,receive,send)
        assert stamps[1]-stamps[0]>=.09
    asyncio.run(scenario())

def test_stored_session_hash_cannot_authenticate_as_cookie(client):
    promote(client)
    from backend.app.models import Session as SessionRow
    with session_scope() as db:
        stored=db.scalar(select(SessionRow.token))
        assert stored.startswith('sha256:')
    from backend.app.security import SESSION_COOKIE
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE,stored)
    assert client.get('/api/admin/overview').status_code==401


def test_max_tracks_setting_and_200gb_storage_cap(client, monkeypatch):
    promote(client)
    from backend.app.admin_settings import GIB
    from backend.app.worker import process_next
    _fake_acquire(monkeypatch)
    settings_rows = {row['key']: row for row in client.get('/api/admin/settings').json()['settings']}
    assert settings_rows['max_tracks']['default'] == 1000
    assert settings_rows['max_tracks']['value'] == 1000
    assert settings_rows['storage_bytes']['maximum'] == 200 * GIB
    assert client.patch('/api/admin/settings', json={'storage_bytes': 201 * GIB}).status_code == 400
    assert client.patch('/api/admin/settings', json={'storage_bytes': 200 * GIB}).status_code == 200
    assert client.patch('/api/admin/settings', json={'max_tracks': 1}).status_code == 200
    assert client.get('/api/tracks').json()['limit'] == 1
    assert client.post('/api/downloads', json={'videoId': 'aaaaaaaaaaa'}).status_code == 201
    process_next()
    assert client.post('/api/downloads', json={'videoId': 'bbbbbbbbbbb'}).status_code == 507
    assert client.patch('/api/admin/settings', json={'max_tracks': 0}).status_code == 200
    assert client.post('/api/downloads', json={'videoId': 'bbbbbbbbbbb'}).status_code == 201
