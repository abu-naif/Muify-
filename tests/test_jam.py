"""Real-time collaborative Jam sessions: REST + WebSocket sync and permissions."""
from __future__ import annotations

import time
import uuid

from tests.test_muify import signup


def test_jam_requires_authentication(client):
    assert client.post('/api/jam', json={}).status_code == 401
    assert client.get('/api/jam/ABCDEF').status_code == 401


def test_jam_create_join_sync_and_collaborative_controls(client):
    from backend.app.jam import manager
    manager.reset()

    # Create two Premium users (first signup is auto-retained/active in test fixture)
    host = signup(client, 'jam_host')
    host_cookie = client.cookies.get('senak_session')
    client.cookies.clear()
    guest = signup(client, 'jam_guest')
    guest_cookie = client.cookies.get('senak_session')
    client.cookies.clear()
    client.cookies.set('senak_session', host_cookie)
    seed_track = {
        'id': uuid.uuid4().hex,
        'videoId': 'abcdefghijk',
        'title': 'Midnight Groove',
        'artist': 'Synth Wave',
        'album': 'Night',
        'duration': 210,
        'status': 'ready',
    }
    created = client.post('/api/jam', json={
        'tracks': [seed_track],
        'index': 0,
        'positionMs': 15000,
        'isPlaying': True,
        'guestsCanControl': True,
        'client': 'web',
    })
    assert created.status_code == 200, created.text
    room = created.json()['room']
    code = room['code']
    assert len(code) == 6
    assert room['isHost'] is True
    assert room['guestsCanControl'] is True
    assert room['queue'][0]['title'] == 'Midnight Groove'

    # Guest connects via WebSocket with android client tag, host connects with web tag
    with client.websocket_connect(f'/api/jam/{code}/ws?client=web', headers={'cookie': f'senak_session={host_cookie}'}) as host_ws:
        initial = host_ws.receive_json()
        assert initial['type'] == 'state'
        assert initial['room']['participantCount'] == 1

        with client.websocket_connect(f'/api/jam/{code}/ws?client=android', headers={'cookie': f'senak_session={guest_cookie}'}) as guest_ws:
            guest_state = guest_ws.receive_json()
            assert guest_state['type'] == 'state'
            assert guest_state['room']['participantCount'] == 2
            assert guest_state['room']['isHost'] is False
            assert guest_state['room']['canControl'] is True
            # Host also receives updated participant list
            host_update = host_ws.receive_json()
            assert host_update['room']['participantCount'] == 2
            clients = {p['id']: p['client'] for p in host_update['room']['participants']}
            assert clients[host['id']] == 'web'
            assert clients[guest['id']] == 'android'

            # Guest adds a song to the shared queue
            guest_ws.send_json({
                'type': 'add_track',
                'track': {
                    'id': uuid.uuid4().hex,
                    'videoId': 'lmnopqrstuv',
                    'title': 'Guest Pick',
                    'artist': 'Indie Band',
                    'duration': 185,
                    'status': 'ready',
                },
            })
            h_msg = host_ws.receive_json()
            g_msg = guest_ws.receive_json()
            assert len(h_msg['room']['queue']) == 2
            assert g_msg['room']['queue'][1]['title'] == 'Guest Pick'

            # Guest pauses playback (allowed because guestsCanControl is True)
            guest_ws.send_json({'type': 'pause', 'positionMs': 42000})
            h_msg = host_ws.receive_json()
            g_msg = guest_ws.receive_json()
            assert h_msg['room']['isPlaying'] is False
            assert h_msg['room']['positionMs'] == 42000
            assert g_msg['room']['isPlaying'] is False

            # Host locks playback controls to host-only
            host_ws.send_json({'type': 'set_permissions', 'guestsCanControl': False})
            h_msg = host_ws.receive_json()
            g_msg = guest_ws.receive_json()
            assert h_msg['room']['guestsCanControl'] is False
            assert g_msg['room']['canControl'] is False

            # Guest tries to play -> rejected with error message
            guest_ws.send_json({'type': 'play'})
            err = guest_ws.receive_json()
            assert err['type'] == 'error'

            # Guest can STILL add tracks to the shared queue even when playback is locked
            guest_ws.send_json({
                'type': 'add_track',
                'track': {
                    'id': uuid.uuid4().hex,
                    'videoId': 'zzzzzzzzzzz',
                    'title': 'Third Track',
                    'artist': 'DJ Sync',
                    'duration': 200,
                    'status': 'ready',
                },
            })
            assert len(host_ws.receive_json()['room']['queue']) == 3
            assert len(guest_ws.receive_json()['room']['queue']) == 3

            # Host ends the Jam -> both receive ended event
            host_ws.send_json({'type': 'end'})
            assert host_ws.receive_json()['type'] == 'ended'
            assert guest_ws.receive_json()['type'] == 'ended'

    # Room is cleaned up
    assert client.get(f'/api/jam/{code}').status_code == 404


def test_jam_leave_removes_control_stable_stream_url_and_idempotent_track_ended(client):
    from backend.app.jam import manager
    manager.reset()

    host = signup(client, 'jam_host2')
    host_cookie = client.cookies.get('senak_session')
    client.cookies.clear()
    guest = signup(client, 'jam_guest2')
    guest_cookie = client.cookies.get('senak_session')
    client.cookies.clear()
    client.cookies.set('senak_session', host_cookie)

    t1 = {
        'id': uuid.uuid4().hex,
        'videoId': 'aaaaaaaaaaa',
        'title': 'Song One',
        'artist': 'Artist',
        'album': 'Album',
        'duration': 180,
        'status': 'ready',
    }
    t2 = {
        'id': uuid.uuid4().hex,
        'videoId': 'bbbbbbbbbbb',
        'title': 'Song Two',
        'artist': 'Artist',
        'album': 'Album',
        'duration': 200,
        'status': 'ready',
    }
    created = client.post('/api/jam', json={
        'tracks': [t1, t2],
        'index': 0,
        'positionMs': 178000,
        'isPlaying': True,
        'guestsCanControl': False,
        'client': 'web',
    })
    assert created.status_code == 200, created.text
    code = created.json()['room']['code']

    with client.websocket_connect(f'/api/jam/{code}/ws?client=web', headers={'cookie': f'senak_session={host_cookie}'}) as host_ws:
        s1 = host_ws.receive_json()
        url1 = s1['room']['queue'][0]['streamUrl']

        # Repeated sync returns identical streamUrl (no token churn)
        host_ws.send_json({'type': 'sync'})
        s2 = host_ws.receive_json()
        assert s2['room']['queue'][0]['streamUrl'] == url1

        with client.websocket_connect(f'/api/jam/{code}/ws?client=web', headers={'cookie': f'senak_session={guest_cookie}'}) as guest_ws:
            _ = guest_ws.receive_json()
            _ = host_ws.receive_json()

            # Both host and guest report track_ended for index 0 -> advances once to index 1
            host_ws.send_json({'type': 'track_ended', 'index': 0})
            h_adv = host_ws.receive_json()
            g_adv = guest_ws.receive_json()
            assert h_adv['room']['index'] == 1
            assert g_adv['room']['index'] == 1

            # Duplicate track_ended for index 0 is ignored (idempotent)
            guest_ws.send_json({'type': 'track_ended', 'index': 0})
            host_ws.send_json({'type': 'sync'})
            h_sync = host_ws.receive_json()
            assert h_sync['room']['index'] == 1

            # Guest leaves via WebSocket leave action -> removed from participants immediately
            guest_ws.send_json({'type': 'leave'})
            host_after_leave = host_ws.receive_json()
            assert host_after_leave['room']['participantCount'] == 1
            assert [p['id'] for p in host_after_leave['room']['participants']] == [host['id']]

    # Host cleans up room
    assert client.delete(f'/api/jam/{code}').status_code == 200
