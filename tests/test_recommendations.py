"""Next-song ranking: listening events, local signals, and provider candidates."""
from __future__ import annotations

import time
import uuid

import pytest

from tests.test_muify import signup


def vid(name: str) -> str:
    slug = ''.join(ch for ch in name.lower() if ch.isalnum())
    return (slug + '00000000000')[:11]


@pytest.fixture(autouse=True)
def offline_radio(monkeypatch):
    monkeypatch.setattr('backend.app.recommend.fetch_provider_candidates', lambda _video_id: ([], []))


def add_track(db, name, **extra):
    from backend.app.models import Track
    track = Track(
        id=uuid.uuid4().hex,
        video_id=vid(name),
        title=extra.get('title', name),
        artist=extra.get('artist', 'Ada Artist'),
        album=extra.get('album', ''),
        genre=extra.get('genre', ''),
        artist_id=extra.get('artist_id', ''),
        duration=extra.get('duration', 200),
        status=extra.get('status', 'ready'),
        hidden=extra.get('hidden', 0),
        created_at=extra.get('created_at', time.time()),
    )
    db.add(track)
    db.flush()
    return track


def test_recommendation_routes_require_a_session(client):
    assert client.get('/api/recommendations/next', params={'videoId': vid('seed')}).status_code == 401
    assert client.post('/api/listening-events', json={'type': 'play', 'videoId': vid('seed')}).status_code == 401
    assert client.get('/api/listening-events').status_code == 401


def test_listening_events_reject_unknown_input(client):
    signup(client)
    assert client.post('/api/listening-events', json={'type': 'nope', 'videoId': vid('seed')}).status_code == 400
    assert client.post('/api/listening-events', json={'type': 'play'}).status_code == 400
    assert client.post('/api/listening-events', json={'type': 'play', 'videoId': 'short'}).status_code == 400
    assert client.get('/api/recommendations/next').status_code == 400
    assert client.get('/api/recommendations/next', params={'videoId': vid('seed'), 'limit': 50}).status_code == 400


def test_manual_transitions_outrank_a_single_follow(client):
    user = signup(client)
    from backend.app.db import session_scope
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North')
        side = add_track(db, 'side', artist='North')
        chosen = add_track(db, 'chosen', artist='South')
        seed_id, side_id, chosen_id = seed.video_id, side.video_id, chosen.video_id
    for _ in range(3):
        response = client.post('/api/listening-events', json={
            'type': 'transition', 'videoId': chosen_id, 'fromVideoId': seed_id, 'source': 'manual',
        })
        assert response.status_code == 200, response.text
    once = client.post('/api/listening-events', json={
        'type': 'transition', 'videoId': side_id, 'fromVideoId': seed_id, 'source': 'manual',
    })
    assert once.status_code == 200
    body = client.get('/api/recommendations/next', params={'videoId': seed_id, 'limit': 5}).json()
    assert body['cached'] is False
    assert body['recommendations'][0]['videoId'] == chosen_id
    assert 'markov' in body['recommendations'][0]['reasons']
    listed = client.get('/api/listening-events').json()['events']
    assert listed[0]['type'] == 'transition'
    assert listed[0]['videoId'] == side_id
    assert all(event['id'] for event in listed)
    assert user['id']


def test_skips_remove_a_song_the_listener_rejected(client):
    signup(client)
    from backend.app.db import session_scope
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North')
        skipped = add_track(db, 'skipped', artist='East')
        kept = add_track(db, 'kept', artist='West')
        seed_id, skipped_id, kept_id = seed.video_id, skipped.video_id, kept.video_id
    client.post('/api/listening-events', json={
        'type': 'transition', 'videoId': skipped_id, 'fromVideoId': seed_id, 'source': 'manual',
    })
    client.post('/api/listening-events', json={
        'type': 'transition', 'videoId': kept_id, 'fromVideoId': seed_id, 'source': 'manual',
    })
    for _ in range(3):
        skipped_event = client.post('/api/listening-events', json={
            'type': 'skip', 'videoId': skipped_id, 'fromVideoId': seed_id, 'source': 'queue', 'position': 8, 'duration': 200,
        })
        assert skipped_event.status_code == 200, skipped_event.text
    videos = [item['videoId'] for item in client.get('/api/recommendations/next', params={'videoId': seed_id}).json()['recommendations']]
    assert videos[0] == kept_id
    assert skipped_id not in videos


def test_history_imports_a_completed_transition_once(client):
    user = signup(client)
    from backend.app.db import session_scope
    from backend.app.models import History
    with session_scope() as db:
        first = add_track(db, 'first', artist='North', duration=200)
        second = add_track(db, 'second', artist='South', duration=200)
        now = time.time()
        db.add(History(id=uuid.uuid4().hex, user_id=user['id'], track_id=first.id, played_at=now - 200, listened_seconds=180))
        db.add(History(id=uuid.uuid4().hex, user_id=user['id'], track_id=second.id, played_at=now - 10, listened_seconds=0))
        first_video, second_video = first.video_id, second.video_id
    body = client.get('/api/recommendations/next', params={'videoId': first_video}).json()
    assert body['recommendations'][0]['videoId'] == second_video
    assert 'markov' in body['recommendations'][0]['reasons']


def test_other_listeners_surface_a_song_this_account_has_not_saved(client):
    first = signup(client, 'ada_lovelace')
    client.post('/api/logout')
    second = signup(client, 'grace_hopper')
    from backend.app.db import session_scope
    from backend.app.models import History
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North')
        shared = add_track(db, 'shared', artist='South', title='Shared Road')
        now = time.time()
        db.add(History(id=uuid.uuid4().hex, user_id=first['id'], track_id=seed.id, played_at=now - 50, listened_seconds=180))
        db.add(History(id=uuid.uuid4().hex, user_id=first['id'], track_id=shared.id, played_at=now - 20, listened_seconds=190))
        seed_id, shared_id = seed.id, shared.video_id
    client.cookies.clear()
    assert client.post('/api/login', json={'username': 'grace_hopper', 'password': 'correct horse battery'}).status_code == 200
    body = client.get('/api/recommendations/next', params={'trackId': seed_id}).json()
    match = next(item for item in body['recommendations'] if item['videoId'] == shared_id)
    assert match['inLibrary'] is False
    assert match['trackId']
    assert 'collaborative' in match['reasons']
    assert match['track']['title'] == 'Shared Road'
    own = client.get('/api/listening-events').json()['events']
    assert own == []
    assert second['id'] != first['id']


def test_same_artist_and_favourites_prefer_the_liked_song(client):
    signup(client)
    from backend.app.db import session_scope
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North', album='Room')
        liked = add_track(db, 'liked', artist='North', album='Room')
        other = add_track(db, 'other', artist='North', album='Hall')
        seed_video, liked_id, other_video = seed.video_id, liked.id, other.video_id
    assert client.post(f'/api/favourites/{liked_id}').status_code == 200
    events = client.get('/api/listening-events').json()['events']
    assert events[0]['type'] == 'like'
    body = client.get('/api/recommendations/next', params={'videoId': seed_video, 'limit': 5}).json()
    videos = [item['videoId'] for item in body['recommendations']]
    assert vid('liked') in videos and other_video in videos
    assert videos.index(vid('liked')) < videos.index(other_video)
    assert 'metadata' in body['recommendations'][0]['reasons']
    assert 'preference' in body['recommendations'][0]['reasons']


def test_repeated_plays_drop_out_and_hidden_songs_stay_out(client, monkeypatch):
    user = signup(client)
    from backend.app.db import session_scope
    from backend.app.models import History
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North')
        looped = add_track(db, 'looped', artist='North')
        fresh = add_track(db, 'fresh', artist='North')
        hidden = add_track(db, 'hidden', artist='North', hidden=1)
        now = time.time()
        for offset in range(4):
            db.add(History(
                id=uuid.uuid4().hex,
                user_id=user['id'],
                track_id=looped.id,
                played_at=now - offset,
                listened_seconds=10,
            ))
        seed_video, fresh_video, hidden_video = seed.video_id, fresh.video_id, hidden.video_id

    def radio(_video_id):
        return ([{
            'videoId': hidden_video,
            'title': 'Hidden Song',
            'artist': 'North',
            'album': '',
            'duration': 180,
            'thumbnail': '',
        }], [])

    monkeypatch.setattr('backend.app.recommend.fetch_provider_candidates', radio)
    body = client.get('/api/recommendations/next', params={'videoId': seed_video, 'exclude': fresh_video}).json()
    videos = [item['videoId'] for item in body['recommendations']]
    assert hidden_video not in videos
    assert fresh_video not in videos
    assert vid('looped') not in videos


def test_radio_can_recommend_a_song_outside_the_library(client, monkeypatch):
    signup(client)
    from backend.app.db import session_scope
    with session_scope() as db:
        seed = add_track(db, 'seed', artist='North')
        seed_video = seed.video_id
    outside = vid('outside')

    def radio(_video_id):
        return ([{
            'videoId': outside,
            'title': 'Outside Town',
            'artist': 'Visitor',
            'album': 'Road',
            'artistId': 'artist-1',
            'albumId': 'album-1',
            'duration': 188,
            'thumbnail': 'https://i.ytimg.com/vi/' + outside + '/hqdefault.jpg',
        }], [{
            'videoId': outside,
            'title': 'Outside Town',
            'artist': 'Visitor',
            'album': 'Road',
            'duration': 188,
        }])

    monkeypatch.setattr('backend.app.recommend.fetch_provider_candidates', radio)
    first = client.get('/api/recommendations/next', params={'videoId': seed_video}).json()
    assert first['cached'] is False
    hit = first['recommendations'][0]
    assert hit['videoId'] == outside
    assert hit['inLibrary'] is False
    assert hit['status'] == 'external'
    assert hit['trackId'] is None
    assert hit['track']['videoId'] == outside
    assert hit['track']['status'] == 'external'
    assert 'radio' in hit['reasons']
    second = client.get('/api/recommendations/next', params={'videoId': seed_video}).json()
    assert second['cached'] is True
    assert second['recommendations'][0]['videoId'] == outside
    client.post('/api/listening-events', json={'type': 'play', 'videoId': seed_video, 'source': 'queue'})
    third = client.get('/api/recommendations/next', params={'videoId': seed_video}).json()
    assert third['cached'] is False


def test_provider_payloads_keep_songs_and_drop_the_seed():
    from backend.app.recommend import normalize_related, normalize_watch
    seed = vid('seed')
    watch = normalize_watch({
        'tracks': [
            {'videoId': seed, 'title': 'Seed', 'artists': [{'name': 'North'}], 'length': '3:00'},
            {
                'videoId': vid('radio'),
                'title': 'Radio Song',
                'artists': [{'name': 'South', 'id': 'south-id'}],
                'album': {'name': 'Room', 'id': 'room-id'},
                'length': '3:20',
                'thumbnail': [{'url': 'https://i.ytimg.com/vi/' + vid('radio') + '/hqdefault.jpg'}],
            },
            {'videoId': 'not-an-id', 'title': 'Nope'},
        ],
        'related': 'MPREb_related',
    }, seed)
    assert [song['videoId'] for song in watch] == [vid('radio')]
    assert watch[0]['artist'] == 'South'
    assert watch[0]['album'] == 'Room'
    assert watch[0]['duration'] == 200
    related = normalize_related([
        {'title': 'You might also like', 'contents': [
            {'videoId': vid('related'), 'title': 'Related Song', 'artists': [{'name': 'East'}], 'duration': '2:05'},
        ]},
        {'title': 'Recommended playlists', 'contents': [
            {'title': 'A mix', 'playlistId': 'RDCLAK5uy_example'},
        ]},
    ], seed)
    assert [song['videoId'] for song in related] == [vid('related')]
    assert related[0]['duration'] == 125


def test_cache_prune_drops_expired_rows(client):
    signup(client)
    from sqlalchemy import select

    from backend.app.db import session_scope
    from backend.app.models import RecommendationCache
    from backend.app.recommend import prune_caches
    user_id = client.get('/api/me').json()['user']['id']
    with session_scope() as db:
        db.add(RecommendationCache(cache_key='old', user_id=user_id, payload='{}', fetched_at=time.time() - 3600))
        db.add(RecommendationCache(cache_key='new', user_id=user_id, payload='{}', fetched_at=time.time()))
    prune_caches()
    with session_scope() as db:
        keys = set(db.scalars(select(RecommendationCache.cache_key)))
    assert keys == {'new'}
