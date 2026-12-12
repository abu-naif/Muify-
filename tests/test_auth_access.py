"""Tests for first-user admin promotion, open music access, sign-up toggle, and invitation codes."""
from __future__ import annotations


def test_first_user_becomes_admin_and_second_user_has_full_access(client):
    cfg0 = client.get('/api/auth/config')
    assert cfg0.status_code == 200
    assert cfg0.json() == {
        'registrationEnabled': True,
        'invitationRequired': False,
        'firstUser': True,
    }

    # First registered account automatically becomes 'admin' (never 'superadmin').
    first = client.post('/api/signup', json={
        'username': 'founder',
        'displayName': 'Founder',
        'password': 'correct horse battery',
    })
    assert first.status_code == 201
    assert first.json()['user']['role'] == 'admin'
    assert client.get('/api/admin/overview').status_code == 200
    assert client.get('/api/home').status_code == 200

    # After first user, auth/config reports firstUser=False.
    cfg1 = client.get('/api/auth/config')
    assert cfg1.status_code == 200
    assert cfg1.json()['firstUser'] is False

    # Second user is a normal 'user' with immediate music access (no Premium gate).
    client.cookies.clear()
    second = client.post('/api/signup', json={
        'username': 'listener',
        'displayName': 'Listener',
        'password': 'correct horse battery',
    })
    assert second.status_code == 201
    assert second.json()['user']['role'] == 'user'
    assert client.get('/api/home').status_code == 200
    assert client.get('/api/admin/overview').status_code == 403


def test_admin_can_disable_signup_and_manage_custom_invitation_codes(client):
    # First user becomes admin.
    first = client.post('/api/signup', json={
        'username': 'owner',
        'displayName': 'Owner',
        'password': 'correct horse battery',
    })
    assert first.status_code == 201
    owner_cookies = dict(client.cookies)

    # Admin disables sign-up.
    assert client.patch('/api/admin/settings', json={'registration_enabled': False}).status_code == 200
    assert client.get('/api/auth/config').json()['registrationEnabled'] is False

    client.cookies.clear()
    blocked = client.post('/api/signup', json={
        'username': 'blocked_user',
        'password': 'correct horse battery',
    })
    assert blocked.status_code == 403

    # Admin re-enables sign-up and requires invitation code + creates a custom code.
    client.cookies.update(owner_cookies)
    assert client.patch('/api/admin/settings', json={
        'registration_enabled': True,
        'invitation_only': True,
    }).status_code == 200
    assert client.get('/api/auth/config').json() == {
        'registrationEnabled': True,
        'invitationRequired': True,
        'firstUser': False,
    }

    created = client.post('/api/admin/invitations', json={'code': 'MUIFY-2026'})
    assert created.status_code == 200
    assert created.json()['code'] == 'MUIFY-2026'

    # Sign-up without invitation code is rejected.
    client.cookies.clear()
    no_code = client.post('/api/signup', json={
        'username': 'guest_one',
        'password': 'correct horse battery',
    })
    assert no_code.status_code == 403

    # Sign-up with valid custom invitation code succeeds and grants immediate music access.
    with_code = client.post('/api/signup', json={
        'username': 'guest_one',
        'password': 'correct horse battery',
        'invitation': 'MUIFY-2026',
    })
    assert with_code.status_code == 201
    assert with_code.json()['user']['role'] == 'user'
    assert client.get('/api/home').status_code == 200

    # Reusing the single-use code fails.
    client.cookies.clear()
    reused = client.post('/api/signup', json={
        'username': 'guest_two',
        'password': 'correct horse battery',
        'invitation': 'MUIFY-2026',
    })
    assert reused.status_code == 403
