"""Membership integration tests use the real authenticated API and temporary SQLite."""
import concurrent.futures
import sqlite3
import time
import pytest
from sqlalchemy import func, select
from backend.app.db import session_scope
from backend.app.models import User
from backend.app.subscription_models import Subscription, SubscriptionRequest, SubscriptionEvent

PASSWORD='correct horse battery'

def register(client,name='listener',email=''):
    r=client.post('/api/signup',json={'username':name,'password':PASSWORD,'email':email})
    assert r.status_code==201,r.text
    return r.json()['user']

def admin_cookie(client):
    user=register(client,'owner')
    with session_scope() as db: db.get(User,user['id']).role='superadmin'
    return dict(client.cookies)

def as_user(client,cookies):
    client.cookies.clear(); client.cookies.update(cookies)

def test_registration_inactive_and_every_music_api_protected(client):
    user=register(client,email='listener@example.com')
    assert user['subscription']['status']=='inactive'
    assert not user['subscription']['access']
    assert client.get('/api/me').json()['user']['subscription']['status']=='inactive'
    for path in ('/api/home','/api/explore','/api/search?q=piano','/api/tracks','/api/playlists','/api/favourites','/api/history','/api/downloads','/api/settings','/api/follows','/api/playback-settings','/api/stream/'+'a'*32,'/api/artwork/'+'a'*32):
        r=client.get(path); assert r.status_code==403,(path,r.text)
    for path in ('/api/downloads','/api/playlists','/api/favourites'):
        assert client.post(path,json={}).status_code==403
    assert client.get('/api/admin/subscribers').status_code==403
    assert client.get('/api/subscription/status').status_code==200
    assert client.get('/api/subscription/history').status_code==200
    assert client.patch('/api/account',json={'displayName':'New name','email':'new@example.com'}).status_code==200
    assert client.patch('/api/account',json={'role':'superadmin'}).status_code==400
    assert client.patch('/api/account',json={'subscription':{'status':'active'}}).status_code==400
    assert client.get('/api/subscription/status').json()['user']['role']=='user'

def test_requests_persist_unique_notify_and_approval_unlocks_without_login(client):
    owner=admin_cookie(client)
    person=register(client,'friend','friend@example.com'); listener=dict(client.cookies)
    r=client.post('/api/subscription/request'); assert r.status_code==201,r.text
    submitted=r.json()['subscription']['requested_at']
    assert client.post('/api/subscription/request').status_code==409
    as_user(client,owner)
    counts=client.get('/api/admin/notifications/summary').json()
    assert counts['pending_requests']==1 and counts['unread']>=1
    notices=client.get('/api/admin/notifications').json()['items']
    notice=next(n for n in notices if n.get('user_id')==person['id'])
    assert notice['request_actionable'] and notice['username']=='friend' and notice['email']=='friend@example.com'
    assert notice['request_submitted_at']==submitted
    assert client.patch('/api/admin/notifications/'+notice['id']+'/read').status_code==200
    assert client.get('/api/admin/notifications/summary').json()['pending_requests']==1
    assert client.post('/api/admin/subscribers/'+person['id']+'/approve',json={'duration_days':30,'admin_note':'PRIVATE: trusted friend'}).status_code==200
    notices=client.get('/api/admin/notifications').json()['items']
    notice=next(n for n in notices if n.get('user_id')==person['id'])
    assert notice['state']=='resolved' and not notice['request_actionable']
    as_user(client,listener)
    status=client.get('/api/subscription/status')
    assert status.json()['subscription']['status']=='active'
    assert status.json()['subscription']['activation_method']=='request_approved'
    assert status.json()['subscription']['access']
    assert client.get('/api/home').status_code==200
    for response in (status,client.get('/api/subscription/history'),client.get('/api/me')):
        assert 'PRIVATE' not in response.text and 'admin_note' not in response.text and 'private_note' not in response.text
    assert any('active' in n['message'] for n in status.json()['notifications'])
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(SubscriptionRequest).where(SubscriptionRequest.user_id==person['id']))==1

def test_manual_lifetime_grant_without_request_and_pending_fulfillment(client):
    owner=admin_cookie(client)
    first=register(client,'first'); first_cookie=dict(client.cookies)
    second=register(client,'second'); client.post('/api/subscription/request')
    as_user(client,owner)
    all_users=client.get('/api/admin/subscribers').json()
    assert all_users['total']==2 and all_users['counts']['inactive']==1 and all_users['counts']['pending']==1
    assert client.get('/api/admin/subscribers?q=first').json()['items'][0]['requested_at'] is None
    assert client.post('/api/admin/subscribers/'+first['id']+'/grant',json={'duration_days':0}).status_code==200
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(SubscriptionRequest).where(SubscriptionRequest.user_id==first['id']))==0
    assert client.post('/api/admin/subscribers/'+second['id']+'/grant',json={'duration_days':7}).status_code==200
    requests=client.get('/api/admin/subscription-requests?status=all').json()['items']
    assert requests[0]['status']=='fulfilled'
    assert client.get('/api/admin/notifications/summary').json()['pending_requests']==0
    as_user(client,first_cookie)
    status=client.get('/api/subscription/status').json()['subscription']
    assert status['access'] and status['expires_at'] is None and status['activation_method']=='admin_granted'
    assert client.get('/api/home').status_code==200

def test_bulk_grant_revoke_atomic_limits_notes_and_admin_immunity(client):
    owner=admin_cookie(client)
    users=[register(client,'friend'+str(i)) for i in range(5)]
    as_user(client,owner)
    ids=[u['id'] for u in users]
    assert client.post('/api/admin/subscribers/bulk-grant',json={'user_ids':ids,'duration_days':0}).status_code==400
    assert client.post('/api/admin/subscribers/bulk-grant',json={'user_ids':ids,'duration_days':0,'confirm':'CONFIRM','admin_note':'Friends'}).json()['updated']==5
    assert client.get('/api/admin/subscribers').json()['counts']['active']==5
    owner_id=client.get('/api/me').json()['user']['id']
    assert client.post('/api/admin/subscribers/'+owner_id+'/grant',json={'duration_days':0}).status_code==409
    assert client.post('/api/admin/subscribers/bulk-revoke',json={'user_ids':[ids[0],owner_id],'confirm':'CONFIRM'}).status_code==409
    assert client.get('/api/admin/subscribers/'+ids[0]).json()['status']=='active'
    assert client.post('/api/admin/subscribers/bulk-revoke',json={'user_ids':ids,'confirm':'CONFIRM'}).json()['updated']==5
    assert client.get('/api/admin/subscribers').json()['counts']['revoked']==5
    # Limits apply only after the explicit enable switch.
    assert client.patch('/api/admin/subscription-settings',json={'subscription_max_active':1}).status_code==200
    assert client.post('/api/admin/subscribers/bulk-grant',json={'user_ids':ids[:2],'duration_days':7,'confirm':'CONFIRM'}).status_code==200
    assert client.patch('/api/admin/subscription-settings',json={'subscription_limit_enabled':True}).status_code==200
    assert client.post('/api/admin/subscribers/'+ids[2]+'/grant',json={'duration_days':7}).status_code==409
    assert client.get('/api/me').json()['user']['role']=='superadmin'

def test_revoke_restore_expiry_and_signed_audio_cannot_bypass(client,monkeypatch):
    from test_muify import _fake_acquire,VIDEO
    from backend.app.worker import process_next
    _fake_acquire(monkeypatch)
    owner=admin_cookie(client)
    person=register(client,'music_user'); listener=dict(client.cookies)
    as_user(client,owner)
    assert client.post('/api/admin/subscribers/'+person['id']+'/grant',json={'duration_days':7}).status_code==200
    as_user(client,listener)
    track=client.post('/api/downloads',json={'videoId':VIDEO}).json()['track']['id']; process_next()
    playlist=client.post('/api/playlists',json={'name':'Keep me'}).json()['id']
    client.post('/api/playlists/'+playlist+'/tracks',json={'trackId':track})
    client.post('/api/favourites',json={'trackId':track})
    url=client.get('/api/tracks/'+track).json()['track']['streamUrl']
    r=client.get(url,headers={'Range':'bytes=0-3'}); assert r.status_code==206
    assert r.headers['cache-control']=='private, max-age=86400'
    assert 'no-store' not in r.headers['cache-control']
    as_user(client,owner)
    assert client.post('/api/admin/subscribers/'+person['id']+'/revoke').status_code==200
    as_user(client,listener)
    assert client.get('/api/subscription/status').json()['subscription']['status']=='revoked'
    assert client.get(url).status_code==403
    assert client.get('/api/home').status_code==403
    client.cookies.clear()
    assert client.get(url).status_code==403
    as_user(client,owner)
    assert client.post('/api/admin/subscribers/'+person['id']+'/restore',json={'duration_days':30}).status_code==200
    as_user(client,listener)
    assert client.get('/api/playlists/'+playlist).json()['count']==1
    assert client.get('/api/favourites').json()['tracks'][0]['id']==track
    with session_scope() as db:
        row=db.get(Subscription,person['id']); row.expires_at=time.time()-1; row.status='active'
    # Enforcement is independent of the periodic expiration job.
    assert client.get('/api/subscription/status').json()['subscription']['status']=='expired'
    assert client.get(url).status_code==403
    as_user(client,owner)
    assert client.post('/api/admin/subscribers/'+person['id']+'/extend',json={'duration_days':7}).status_code==200
    assert client.get('/api/admin/subscribers/'+person['id']).json()['status']=='active'
    assert client.patch('/api/admin/subscribers/'+person['id'],json={'expires_at':None}).status_code==200
    assert client.get('/api/admin/subscribers/'+person['id']).json()['expires_at'] is None

def test_request_settings_cooldown_rejection_revocation_and_manual_bypass(client):
    owner=admin_cookie(client)
    person=register(client,'requester'); listener=dict(client.cookies)
    client.post('/api/subscription/request')
    as_user(client,owner)
    assert client.post('/api/admin/subscribers/'+person['id']+'/reject',json={'rejection_reason':'No invitation','admin_note':'PRIVATE'}).status_code==200
    as_user(client,listener)
    status=client.get('/api/subscription/status').json()['subscription']
    assert status['status']=='rejected' and not status['can_request'] and status['retry_at']
    assert client.post('/api/subscription/request').status_code==429
    as_user(client,owner)
    assert client.patch('/api/admin/subscription-settings',json={'subscription_cooldown_seconds':0,'subscription_rejected_requests':False}).status_code==200
    as_user(client,listener)
    assert client.post('/api/subscription/request').status_code==403
    as_user(client,owner)
    client.patch('/api/admin/subscription-settings',json={'subscription_rejected_requests':True,'subscription_repeat_requests':False})
    as_user(client,listener); assert client.post('/api/subscription/request').status_code==403
    as_user(client,owner)
    client.patch('/api/admin/subscription-settings',json={'subscription_repeat_requests':True})
    as_user(client,listener); assert client.post('/api/subscription/request').status_code==201
    as_user(client,owner)
    client.patch('/api/admin/subscription-settings',json={'subscription_requests_enabled':False})
    assert client.post('/api/admin/subscribers/'+person['id']+'/grant',json={'duration_days':0}).status_code==200
    assert client.post('/api/admin/subscribers/'+person['id']+'/revoke').status_code==200
    as_user(client,listener); assert client.post('/api/subscription/request').status_code==403
    as_user(client,owner)
    assert client.patch('/api/admin/subscription-settings',json={'subscription_cooldown_seconds':-1}).status_code==400
    assert client.patch('/api/admin/subscription-settings',json={'subscription_limit_enabled':'yes'}).status_code==400
    assert client.patch('/api/admin/subscription-settings',json={'registration_enabled':False}).status_code==200
    client.cookies.clear(); assert client.post('/api/signup',json={'username':'closed','password':PASSWORD}).status_code==403

def test_pagination_search_history_and_cross_user_isolation(client):
    owner=admin_cookie(client)
    first=register(client,'alpha','alpha@example.com'); first_cookie=dict(client.cookies)
    second=register(client,'bravo','bravo@example.com')
    as_user(client,owner)
    assert client.get('/api/admin/subscribers?q=alpha@example.com').json()['total']==1
    assert client.get('/api/admin/subscribers?sort=username&direction=asc&limit=1&offset=1').json()['items'][0]['username']=='bravo'
    assert client.get('/api/admin/subscribers?sort=password_hash').status_code==400
    assert client.post('/api/admin/subscribers/'+first['id']+'/grant',json={'duration_days':7,'admin_note':'PRIVATE'}).status_code==200
    assert client.patch('/api/admin/subscribers/'+first['id'],json={'admin_note':'PRIVATE updated'}).status_code==200
    history=client.get('/api/admin/subscribers/'+first['id']+'/history').json()
    assert history['items'][0]['private_note']=='PRIVATE updated'
    as_user(client,first_cookie)
    assert 'PRIVATE' not in client.get('/api/subscription/history').text
    for path in ('/api/admin/subscribers','/api/admin/subscribers/'+second['id'],'/api/admin/subscribers/'+second['id']+'/history','/api/admin/subscription-requests','/api/admin/subscription-settings'):
        assert client.get(path).status_code==403
    assert client.post('/api/admin/subscribers/'+first['id']+'/grant',json={'duration_days':0}).status_code==403

def test_stale_actions_and_concurrent_transitions_are_serialized(client):
    owner=admin_cookie(client)
    person=register(client,'race_user'); client.post('/api/subscription/request')
    as_user(client,owner)
    before=client.get('/api/admin/subscribers/'+person['id']).json()
    assert client.post('/api/admin/subscribers/'+person['id']+'/grant',json={'duration_days':7,'expected_version':before['version']}).status_code==200
    assert client.post('/api/admin/subscribers/'+person['id']+'/approve',json={}).status_code==409
    assert client.post('/api/admin/subscribers/'+person['id']+'/revoke',json={'expected_version':before['version']}).status_code==409
    # Exercise service transactions from independent threads, as concurrent requests do.
    from backend.app.subscriptions import transition
    with session_scope() as db: actor_id=db.scalar(select(User.id).where(User.username=='owner'))
    version=client.get('/api/admin/subscribers/'+person['id']).json()['version']
    def grant(days):
        from fastapi import HTTPException
        try:
            with session_scope() as db:
                transition(db,db.get(User,actor_id),person['id'],'grant',{'duration_days':days,'expected_version':version})
            return 200
        except HTTPException as e: return e.status_code
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(grant,(30,90)))
    assert sorted(results)==[200,409]
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(Subscription).where(Subscription.user_id==person['id']))==1
        assert db.scalar(select(func.count()).select_from(SubscriptionRequest).where(SubscriptionRequest.user_id==person['id'],SubscriptionRequest.status=='pending'))==0

@pytest.mark.parametrize('policy,expected',[('retain','active'),('require-approval','inactive')])
def test_existing_user_migration_policy_preserves_accounts(make_client,tmp_path,policy,expected):
    from backend.app.security import hash_password
    path=tmp_path/'existing.db'
    with sqlite3.connect(path) as db:
        db.execute('CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE,display_name TEXT,password_hash TEXT,created_at REAL)')
        db.execute('INSERT INTO users VALUES(?,?,?,?,?)',('old-user','old_user','Old user',hash_password(PASSWORD),1))
    with make_client(MUIFY_DATABASE=str(path),MUIFY_EXISTING_SUBSCRIPTIONS=policy) as c:
        assert c.post('/api/login',json={'username':'old_user','password':PASSWORD}).status_code==200
        assert c.get('/api/subscription/status').json()['subscription']['status']==expected
        assert c.get('/api/home').status_code==(200 if expected=='active' else 403)
    # A second startup must not re-grant access or migrate later registrations.
    with make_client(MUIFY_DATABASE=str(path),MUIFY_EXISTING_SUBSCRIPTIONS='retain') as c:
        assert c.post('/api/login',json={'username':'old_user','password':PASSWORD}).status_code==200
        assert c.get('/api/subscription/status').json()['subscription']['status']==expected
        new=register(c,'new_user')
        assert new['subscription']['status']=='inactive'
    assert list((tmp_path/'backups').glob('pre-admin-*.sqlite3'))

def test_pending_requests_notifications_and_notes_survive_restart(make_client):
    with make_client() as c:
        owner=admin_cookie(c)
        person=register(c,'persistent'); listener=dict(c.cookies)
        assert c.post('/api/subscription/request').status_code==201
    with make_client() as c:
        as_user(c,listener)
        assert c.get('/api/subscription/status').json()['subscription']['status']=='pending'
        assert c.post('/api/subscription/request').status_code==409
        as_user(c,owner)
        assert c.get('/api/admin/notifications/summary').json()['pending_requests']==1
        assert client_notification_count(c,person['id'])==1

def client_notification_count(client,user_id):
    return len([r for r in client.get('/api/admin/notifications').json()['items'] if r.get('user_id')==user_id])

def test_administrator_role_and_expiration_events(client):
    owner=admin_cookie(client)
    with session_scope() as db:
        row=db.scalar(select(User).where(User.username=='owner')); row.role='admin'
    person=register(client,'expiring'); listener=dict(client.cookies)
    as_user(client,owner)
    # A regular administrator can manage memberships and subscription settings.
    assert client.patch('/api/admin/subscription-settings',json={'subscription_default_days':7}).status_code==200
    assert client.post('/api/admin/subscribers/'+person['id']+'/grant',json={}).status_code==200
    with session_scope() as db:
        row=db.get(Subscription,person['id']); row.expires_at=time.time()-1
    from backend.app.subscriptions import expire_due
    with session_scope() as db: assert expire_due(db)==1
    with session_scope() as db: assert expire_due(db)==0
    assert client.get('/api/admin/subscribers?status=expired').json()['total']==1
    events=client.get('/api/admin/subscribers/'+person['id']+'/history').json()['items']
    assert sum(e['action']=='expired' for e in events)==1
    # Administrator continues to access music even with no active membership.
    assert client.get('/api/home').status_code==200
    as_user(client,listener)
    status=client.get('/api/subscription/status').json()
    assert status['subscription']['status']=='expired'
    assert any('expired' in n['message'] for n in status['notifications'])

def test_grant_validation_limit_race_and_csrf(client):
    owner=admin_cookie(client)
    first=register(client,'limited_a'); second=register(client,'limited_b')
    as_user(client,owner)
    for payload in ({'duration_days':True},{'duration_days':-1},{'duration_days':36501},{'expires_at':time.time()-10},{'expires_at':'tomorrow'},{'role':'admin'},{'duration_days':7,'expires_at':None}):
        assert client.post('/api/admin/subscribers/'+first['id']+'/grant',json=payload).status_code==400
    assert client.post('/api/admin/subscribers/'+first['id']+'/grant',json={'duration_days':7},headers={'Origin':'https://attacker.test'}).status_code==403
    client.patch('/api/admin/subscription-settings',json={'subscription_limit_enabled':True,'subscription_max_active':1})
    actor_id=client.get('/api/me').json()['user']['id']
    from backend.app.subscriptions import transition
    from fastapi import HTTPException
    def grant(user_id):
        try:
            with session_scope() as db: transition(db,db.get(User,actor_id),user_id,'grant',{'duration_days':7})
            return 200
        except HTTPException as e: return e.status_code
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(grant,(first['id'],second['id'])))
    assert sorted(results)==[200,409]
    assert client.get('/api/admin/subscribers').json()['counts']['active']==1

def test_concurrent_request_is_unique_and_creates_one_notification(client):
    person=register(client,'concurrent')
    from backend.app.subscriptions import request_subscription
    from fastapi import HTTPException
    def request():
        try:
            with session_scope() as db: request_subscription(db,db.get(User,person['id']))
            return 201
        except HTTPException as e: return e.status_code
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _:request(),range(2)))
    assert sorted(results)==[201,409]
    from backend.app.admin_models import Alert
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(Alert).where(Alert.user_id==person['id']))==1

def test_pending_account_deletion_cascades_request_and_notification(client):
    owner=admin_cookie(client)
    person=register(client,'delete_me'); client.post('/api/subscription/request')
    as_user(client,owner)
    assert client.delete('/api/admin/users/'+person['id']+'?confirm=delete_me').status_code==200
    assert client.get('/api/admin/notifications/summary').json()['pending_requests']==0
    assert client.get('/api/admin/subscribers').json()['total']==0

def test_admin_created_regular_account_is_inactive_and_can_be_granted_directly(client):
    admin_cookie(client)
    created=client.post('/api/admin/users',json={'username':'manually_created','password':PASSWORD})
    assert created.status_code==200,created.text
    uid=created.json()['id']
    with session_scope() as db: assert db.get(Subscription,uid).status=='inactive'
    assert client.post('/api/admin/subscribers/'+uid+'/grant',json={'duration_days':0}).status_code==200
    events=client.get('/api/admin/subscribers/'+uid+'/history').json()['items']
    assert events[0]['actor_name']=='owner'
    with session_scope() as db:
        assert db.scalar(select(func.count()).select_from(SubscriptionRequest).where(SubscriptionRequest.user_id==uid))==0

def test_extension_never_accidentally_shortens_membership(client):
    owner=admin_cookie(client)
    person=register(client,'extend_me')
    as_user(client,owner)
    route='/api/admin/subscribers/'+person['id']
    assert client.post(route+'/grant',json={'duration_days':0}).status_code==200
    assert client.post(route+'/extend',json={'duration_days':7}).status_code==409
    assert client.get(route).json()['expires_at'] is None
    assert client.patch(route,json={'duration_days':30}).status_code==200
    before=client.get(route).json()['expires_at']
    assert client.post(route+'/extend',json={'expires_at':time.time()+86400}).status_code==400
    assert client.post(route+'/extend',json={'duration_days':7}).status_code==200
    assert client.get(route).json()['expires_at']==pytest.approx(before+7*86400)
