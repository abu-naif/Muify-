"""Muify behaviour: accounts, legacy audio, queue, and range streaming."""
from __future__ import annotations

import sqlite3
import time

from backend.app.security import hash_password, parse_youtube_id
from backend.app.youtube import AcquireResult, RateLimited


VIDEO = 'dQw4w9WgXcQ'


def signup(client, username='ada_lovelace', password='correct horse battery'):
    response = client.post('/api/signup', json={'username': username, 'password': password, 'displayName': 'Ada'})
    assert response.status_code == 201, response.text
    # Legacy music workflows below run as an already authorized subscriber.
    # Subscription-specific tests register without this convenience fixture.
    user = response.json()['user']
    from backend.app.db import session_scope
    from backend.app.subscription_models import Subscription
    with session_scope() as db:
        membership = db.get(Subscription, user['id'])
        membership.status = 'active'
        membership.activation_method = 'admin_granted'
        membership.starts_at = time.time()
    return user


def test_youtube_ids_reject_private_targets():
    assert parse_youtube_id(f'https://www.youtube.com/watch?v={VIDEO}') == VIDEO
    assert parse_youtube_id(f'https://youtu.be/{VIDEO}') == VIDEO
    assert parse_youtube_id(f'https://music.youtube.com/watch?v={VIDEO}&list=RD') == VIDEO
    assert parse_youtube_id(VIDEO) == VIDEO
    assert parse_youtube_id('https://example.com/watch?v=' + VIDEO) is None
    assert parse_youtube_id('http://127.0.0.1/admin') is None
    assert parse_youtube_id('http://169.254.169.254/latest') is None
    assert parse_youtube_id(f'https://user:secret@youtube.com/watch?v={VIDEO}') is None
    assert parse_youtube_id('https://youtube.com/watch?v=not-an-id') is None


def test_password_matches_existing_senak_hashes():
    stored = hash_password('correct horse', salt='abc123')
    from backend.app.security import verify_password
    assert stored.startswith('pbkdf2$200000$abc123$')
    assert verify_password('correct horse', stored)
    assert not verify_password('wrong horse', stored)


def test_sign_in_stays_valid_without_an_age_limit(client):
    signup(client)
    from backend.app.db import session_scope
    from backend.app.models import Session as SessionRow
    from sqlalchemy import select
    with session_scope() as db:
        row = db.scalar(select(SessionRow))
        row.created_at = time.time() - 400 * 24 * 60 * 60
        row.expires_at = time.time() - 60
    assert client.get('/api/me').status_code == 200
    cookie = client.get('/api/me').headers['set-cookie']
    assert 'Max-Age=' in cookie and int(cookie.split('Max-Age=')[1].split(';')[0]) > 365 * 24 * 60 * 60
    client.post('/api/logout')
    assert client.get('/api/me').status_code == 401


def test_auth_and_private_routes(client):
    assert client.get('/api/health').status_code == 200
    assert client.get('/api/tracks').status_code == 401
    signup(client)
    assert client.get('/api/me').status_code == 200
    assert client.post('/api/logout').status_code == 200
    assert client.get('/api/me').status_code == 401
    bad = client.post('/api/login', json={'username': 'ada_lovelace', 'password': 'nope-nope'})
    assert bad.status_code == 401
    good = client.post('/api/login', json={'username': 'ada_lovelace', 'password': 'correct horse battery'})
    assert good.status_code == 200
    assert client.get('/api/me').json()['user']['displayName'] == 'Ada'


def test_unsafe_urls_do_not_enqueue(client):
    signup(client)
    for url in (
        'http://127.0.0.1/secret',
        'https://example.com/watch?v=' + VIDEO,
        'https://user:pw@youtube.com/watch?v=' + VIDEO,
        'not a song',
    ):
        response = client.post('/api/downloads', json={'url': url})
        assert response.status_code == 400, url


def _fake_acquire(monkeypatch, payload=b'0123456789abcdef'):
    def fake(video_id, directory, on_progress, is_cancelled):
        on_progress(40)
        path = directory / f'{video_id}.mp3'
        path.write_bytes(payload)
        return AcquireResult(
            path=path,
            mime='audio/mpeg',
            title='Hotel California',
            artist='Eagles',
            album='Hotel California',
            duration=390,
            thumbnail='',
        )

    monkeypatch.setattr('backend.app.worker.acquire', fake)


def test_queue_is_unique_and_stream_supports_ranges(client, monkeypatch):
    from backend.app.worker import process_next
    _fake_acquire(monkeypatch)
    signup(client)
    first = client.post('/api/downloads', json={'url': f'https://youtu.be/{VIDEO}', 'title': 'Link'})
    assert first.status_code == 201, first.text
    body = first.json()
    assert body['job']['status'] == 'queued'
    second = client.post('/api/downloads', json={'videoId': VIDEO})
    assert second.status_code == 200
    assert second.json()['job']['id'] == body['job']['id']
    result = process_next()
    assert result.did is True
    stored = client.get('/api/tracks').json()
    assert stored['tracks'][0]['status'] == 'ready'
    assert stored['tracks'][0]['title'] == 'Hotel California'
    track_id = stored['tracks'][0]['id']
    partial = client.get(f'/api/stream/{track_id}', headers={'Range': 'bytes=0-3'})
    assert partial.status_code == 206
    assert partial.headers['accept-ranges'] == 'bytes'
    assert partial.headers['content-range'].startswith('bytes 0-3/')
    assert partial.headers['content-length'] == '4'
    assert partial.headers['content-type'].startswith('audio/mpeg')
    assert partial.headers['content-disposition'].startswith('inline')
    assert partial.headers['cache-control'] == 'private, max-age=86400'
    assert partial.headers['etag']
    assert partial.headers['last-modified']
    assert partial.content == b'0123'
    head = client.head(f'/api/stream/{track_id}', headers={'Range': 'bytes=0-1023'})
    assert head.status_code == 206
    assert head.headers['accept-ranges'] == 'bytes'
    assert head.headers['content-range'].startswith('bytes 0-')
    assert head.content == b''
    matched = client.get(f'/api/stream/{track_id}', headers={'Range': 'bytes=0-3', 'If-Range': partial.headers['etag']})
    assert matched.status_code == 206
    assert matched.content == b'0123'
    stale = client.get(f'/api/stream/{track_id}', headers={'Range': 'bytes=0-3', 'If-Range': '"not-this-file"'})
    assert stale.status_code == 200
    assert stale.headers['content-length'] == str(len(stale.content))
    beyond = client.get(f'/api/stream/{track_id}', headers={'Range': 'bytes=99999-100000'})
    assert beyond.status_code == 416
    assert beyond.headers['content-range'].startswith('bytes */')
    again = client.post('/api/downloads', json={'videoId': VIDEO})
    assert again.status_code == 200
    assert again.json()['created'] is False
    client.cookies.clear()
    assert client.get(f'/api/stream/{track_id}').status_code == 401


def test_cancel_retry_and_rate_limit(client, monkeypatch):
    from backend.app.worker import process_next
    signup(client)
    created = client.post('/api/downloads', json={'videoId': 'abcdefghijk', 'title': 'Later'})
    job_id = created.json()['job']['id']
    cancelled = client.delete(f'/api/downloads/{job_id}')
    assert cancelled.status_code == 200
    assert cancelled.json()['job']['status'] == 'cancelled'
    calls = {'n': 0}

    def limited(video_id, directory, on_progress, is_cancelled):
        calls['n'] += 1
        raise RateLimited('HTTP 429 Too Many Requests')

    monkeypatch.setattr('backend.app.worker.acquire', limited)
    retried = client.post(f'/api/downloads/{job_id}/retry')
    assert retried.status_code == 200
    for _ in range(3):
        process_next()
    listing = client.get('/api/downloads').json()
    job = next(item for item in listing['jobs'] if item['id'] == job_id)
    assert job['status'] == 'failed'
    assert calls['n'] == 3


def test_search_uses_the_local_library_and_cached_external_results(client, monkeypatch):
    from backend.app.worker import process_next
    _fake_acquire(monkeypatch)
    signup(client)
    client.post('/api/downloads', json={'videoId': VIDEO, 'title': 'temp'})
    process_next()
    calls = {'n': 0}

    def external(query: str):
        calls['n'] += 1
        return {
            'songs': [{
                'videoId': VIDEO,
                'title': 'Hotel California',
                'artist': 'Eagles',
                'album': 'Hotel California',
                'duration': 390,
                'thumbnail': '',
                'artistId': 'artist',
                'albumId': 'album',
                'resultType': 'song',
            }, {
                'videoId': 'zzzzzzzzzzz',
                'title': 'Something new',
                'artist': 'Eagles',
                'album': '',
                'duration': 10,
                'thumbnail': '',
                'artistId': '',
                'albumId': '',
                'resultType': 'song',
            }],
            'artists': [],
            'albums': [],
        }

    monkeypatch.setattr('backend.app.search.external_search', external)
    found = client.get('/api/search', params={'q': 'hotel'}).json()
    assert found['local'][0]['videoId'] == VIDEO
    assert found['songs'][0]['available'] is True
    assert found['songs'][1]['available'] is False
    client.get('/api/search', params={'q': 'hotel'})
    assert calls['n'] == 1
    wildcard = client.get('/api/search', params={'q': '%'}).json()
    assert wildcard['local'] == []


def test_local_search_does_not_wait_for_the_catalogue(client):
    signup(client)
    found = client.get('/api/search', params={'q': 'hotel', 'scope': 'local'})
    assert found.status_code == 200
    body = found.json()
    assert body['songs'] == []
    assert body['error'] is None


def test_progressive_search_fetches_and_caches_each_catalogue_stage(client, monkeypatch):
    from backend.app import search

    signup(client)
    calls = []

    def catalogue(query, scope):
        calls.append((query, scope))
        return {}

    monkeypatch.setattr(search, 'external_search', catalogue)

    def request(scope):
        response = client.get('/api/search', params={'q': 'Hotel', 'scope': scope})
        assert response.status_code == 200
        assert response.json()['error'] is None

    request('local')
    assert calls == []
    request('songs')
    request('songs')
    assert calls == [('hotel', 'songs')]
    request('details')
    request('details')
    assert calls == [('hotel', 'songs'), ('hotel', 'details')]


def test_overlapping_catalogue_searches_share_one_fetch(client, monkeypatch):
    import threading
    import time
    from backend.app.db import session_scope
    from backend.app.search import cached_external

    signup(client)
    started = []

    def external(query: str):
        started.append(query)
        time.sleep(0.2)
        return {'songs': [], 'artists': [], 'albums': []}

    monkeypatch.setattr('backend.app.search.external_search', external)
    errors = []

    def run():
        try:
            with session_scope() as db:
                assert cached_external(db, 'shared query')['songs'] == []
        except Exception as exc:
            errors.append(exc)

    threads = [threading.Thread(target=run) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert started == ['shared query']


def test_playback_position_is_shared_across_logins_and_scoped_to_the_account(client, monkeypatch):
    from fastapi.testclient import TestClient
    from backend.app.worker import process_next

    _fake_acquire(monkeypatch)
    user = signup(client)
    track = client.post('/api/downloads', json={'videoId': VIDEO}).json()['track']
    process_next()
    endpoint = '/api/playback-position'
    checkpoint = {'userId': user['id'], 'trackId': track['id'], 'position': 37.5}
    assert client.get(endpoint).json()['playback'] is None
    assert client.post(f"/api/tracks/{track['id']}/play").status_code == 200

    second_device = TestClient(client.app)
    assert second_device.get(endpoint).status_code == 401
    assert second_device.post('/api/login', json={
        'username': user['username'], 'password': 'correct horse battery',
    }).status_code == 200
    fallback = second_device.get(endpoint).json()['playback']
    assert fallback['track']['id'] == track['id']
    assert fallback['position'] is None

    assert client.put(endpoint, json=checkpoint).status_code == 200
    saved = second_device.get(endpoint).json()['playback']
    assert saved['position'] == 37.5
    assert saved['track']['id'] == track['id']
    assert saved['track']['streamUrl']

    assert second_device.put(endpoint, json={**checkpoint, 'position': 51}).status_code == 200
    assert client.get(endpoint).json()['playback']['position'] == 51

    signup(second_device, username='another_listener')
    assert second_device.get(endpoint).json()['playback'] is None
    assert second_device.put(endpoint, json=checkpoint).status_code == 409
    assert client.get(endpoint).json()['playback']['position'] == 51


def test_playlists_favourites_and_history(client, monkeypatch):
    from backend.app.worker import process_next
    _fake_acquire(monkeypatch)
    signup(client)
    client.post('/api/downloads', json={'videoId': VIDEO})
    process_next()
    track_id = client.get('/api/tracks').json()['tracks'][0]['id']
    loved = client.post(f'/api/favourites/{track_id}')
    assert loved.json()['favourite'] is True
    assert client.get('/api/favourites').json()['tracks'][0]['id'] == track_id
    client.delete(f'/api/favourites/{track_id}')
    assert client.get('/api/favourites').json()['tracks'] == []
    created = client.post('/api/playlists', json={'name': 'Evening'})
    assert created.status_code == 201
    playlist_id = created.json()['id']
    filled = client.post(f'/api/playlists/{playlist_id}/tracks', json={'trackId': track_id})
    assert filled.json()['count'] == 1
    played = client.post(f'/api/tracks/{track_id}/play')
    history_id = played.json()['historyId']
    assert client.post(f'/api/history/{history_id}', json={'seconds': 12}).status_code == 200
    stats = client.get('/api/history').json()['stats']
    assert stats['plays'] == 1
    assert stats['listenedSeconds'] == 12


def test_legacy_library_is_imported_once(tmp_path, monkeypatch):
    database = tmp_path / 'senak.sqlite3'
    music = tmp_path / 'audio'
    music.mkdir()
    (music / 'song.m4a').write_bytes(b'audio-bytes')
    password = hash_password('correct horse battery', salt='legacy')
    with sqlite3.connect(database) as db:
        db.execute(
            '''CREATE TABLE users (
                id TEXT PRIMARY KEY, username TEXT UNIQUE, display_name TEXT,
                password_hash TEXT, created_at REAL)'''
        )
        db.execute(
            '''CREATE TABLE sessions (
                token TEXT PRIMARY KEY, user_id TEXT, expires_at REAL, created_at REAL)'''
        )
        db.execute(
            '''CREATE TABLE songs (
                id TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT '', youtube_id TEXT NOT NULL,
                title TEXT NOT NULL, uploader TEXT NOT NULL DEFAULT '', duration REAL NOT NULL DEFAULT 0,
                filename TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
                play_count INTEGER NOT NULL DEFAULT 0, last_played REAL, created_at REAL NOT NULL)'''
        )
        db.execute(
            'INSERT INTO users VALUES (?, ?, ?, ?, ?)',
            ('user-a', 'ada_lovelace', 'Ada', password, 1),
        )
        db.execute(
            'INSERT INTO users VALUES (?, ?, ?, ?, ?)',
            ('user-b', 'grace', 'Grace', password, 2),
        )
        for index, user_id, plays in ((1, 'user-a', 4), (2, 'user-b', 1)):
            db.execute(
                '''INSERT INTO songs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
                (f'{index:032x}', user_id, VIDEO, 'Hotel California', 'Eagles', 390,
                 'song.m4a', 'audio/mp4', 11, plays, None, float(index)),
            )
        db.commit()
    monkeypatch.setenv('MUIFY_DATABASE', str(database))
    monkeypatch.setenv('MUIFY_MUSIC_DIR', str(music))
    monkeypatch.setenv('MUIFY_ARTWORK_DIR', str(tmp_path / 'art'))
    monkeypatch.setenv('MUIFY_TEMP_DIR', str(tmp_path / 'tmp'))
    monkeypatch.setenv('MUIFY_SECRET_FILE', str(tmp_path / 'secret'))
    monkeypatch.setenv('MUIFY_EMBED_WORKER', '0')
    monkeypatch.setenv('MUIFY_MIN_FREE_BYTES', '1')
    from backend.app.config import clear_settings
    from backend.app.db import reset_db
    clear_settings()
    reset_db()
    from fastapi.testclient import TestClient
    from backend.app.main import create_app
    with TestClient(create_app()) as client:
        logged = client.post('/api/login', json={'username': 'ada_lovelace', 'password': 'correct horse battery'})
        assert logged.status_code == 200, logged.text
        tracks = client.get('/api/tracks').json()['tracks']
        assert len(tracks) == 1
        assert tracks[0]['playCount'] == 4
        assert tracks[0]['status'] == 'ready'
        partial = client.get(f"/api/stream/{tracks[0]['id']}", headers={'Range': 'bytes=0-4'})
        assert partial.status_code == 206
        assert partial.content == b'audio'
        client.post('/api/logout')
        client.post('/api/login', json={'username': 'grace', 'password': 'correct horse battery'})
        other = client.get('/api/tracks').json()['tracks']
        assert other[0]['id'] == tracks[0]['id']
        assert other[0]['playCount'] == 1
    clear_settings()
    reset_db()


def test_low_disk_and_library_cap(make_client, monkeypatch, tmp_path):
    with make_client(
        MUIFY_DATABASE=str(tmp_path / 'disk.db'),
        MUIFY_MUSIC_DIR=str(tmp_path / 'disk-music'),
        MUIFY_MIN_FREE_BYTES=str(10 ** 18),
    ) as blocked:
        signup(blocked, username='ada_lovelace')
        response = blocked.post('/api/downloads', json={'videoId': VIDEO})
        assert response.status_code == 507

    from backend.app.worker import process_next
    _fake_acquire(monkeypatch, payload=b'xyz')
    with make_client(MUIFY_MAX_TRACKS='1') as capped:
        signup(capped, username='ada_lovelace')
        first = capped.post('/api/downloads', json={'videoId': 'aaaaaaaaaaa', 'title': 'First'})
        assert first.status_code == 201
        process_next()
        played = first.json()['track']['id']
        capped.post(f'/api/tracks/{played}/play')
        second = capped.post('/api/downloads', json={'videoId': 'bbbbbbbbbbb', 'title': 'Second'})
        assert second.status_code == 507, second.text
        process_next()
        left = capped.get('/api/tracks?scope=all').json()['tracks']
        ids = {track['videoId'] for track in left}
        assert 'bbbbbbbbbbb' not in ids
        assert 'aaaaaaaaaaa' in ids


def test_stale_download_is_requeued(client):
    from backend.app.db import session_scope
    from backend.app.models import Job, Track
    from backend.app.worker import recover_stale
    signup(client)
    now = time.time()
    with session_scope() as db:
        track = Track(
            id='abc' * 10 + 'ab',
            video_id='ccccccccccc',
            title='Stuck',
            artist='Nobody',
            album='',
            duration=1,
            status='pending',
            created_at=now,
        )
        # 32 hex chars
        track.id = 'ab' * 16
        db.add(track)
        db.flush()
        db.add(Job(
            id='cd' * 16,
            user_id=None,
            track_id=track.id,
            video_id=track.video_id,
            status='downloading',
            progress=10,
            attempts=0,
            title=track.title,
            artist=track.artist,
            created_at=now - 500,
            started_at=now - 500,
            heartbeat_at=now - 500,
        ))
    assert recover_stale() == 1
    with session_scope() as db:
        job = db.get(Job, 'cd' * 16)
        assert job.status == 'queued'
        assert job.attempts == 1
