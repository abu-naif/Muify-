"""Tests for first-user admin promotion, admin approval gating, sign-up toggle, and invitation codes."""
from __future__ import annotations


def test_first_user_becomes_admin_and_second_user_requires_approval(client):
    cfg0 = client.get('/api/auth/config')
    assert cfg0.status_code == 200
    assert cfg0.json() == {
        'registrationEnabled': True,
        'invitationRequired': False,
        'approvalRequired': False,
        'firstUser': True,
    }

    # First registered account automatically becomes active 'admin' (never 'superadmin').
    first = client.post('/api/signup', json={
        'username': 'founder',
        'displayName': 'Founder',
        'password': 'correct horse battery',
    })
    assert first.status_code == 201
    assert first.json()['user']['role'] == 'admin'
    assert first.json()['user']['accountStatus'] == 'active'
    assert first.json()['user']['approved'] is True
    assert client.get('/api/admin/overview').status_code == 200
    assert client.get('/api/home').status_code == 200
    founder_cookies = dict(client.cookies)

    # After first user, auth/config reports firstUser=False and approvalRequired=True.
    cfg1 = client.get('/api/auth/config')
    assert cfg1.status_code == 200
    assert cfg1.json()['firstUser'] is False
    assert cfg1.json()['approvalRequired'] is True

    # Second user signs up as pending and is blocked from music routes until approved.
    client.cookies.clear()
    second = client.post('/api/signup', json={
        'username': 'listener',
        'displayName': 'Listener',
        'email': 'listener@example.com',
        'password': 'correct horse battery',
    })
    assert second.status_code == 201
    second_user = second.json()['user']
    assert second_user['role'] == 'user'
    assert second_user['accountStatus'] == 'pending'
    assert second_user['approved'] is False
    listener_cookies = dict(client.cookies)

    # Pending user can check /api/me (for Refresh Status) but cannot access music or admin endpoints.
    me_pending = client.get('/api/me')
    assert me_pending.status_code == 200
    assert me_pending.json()['user']['accountStatus'] == 'pending'
    assert client.get('/api/home').status_code == 403
    assert client.get('/api/tracks').status_code == 403
    assert client.get('/api/admin/overview').status_code == 403

    # Admin sees the pending user and approves them.
    client.cookies.clear()
    client.cookies.update(founder_cookies)
    pending_list = client.get('/api/admin/users?status=pending')
    assert pending_list.status_code == 200
    assert pending_list.json()['pendingCount'] == 1
    assert pending_list.json()['items'][0]['username'] == 'listener'
    approved = client.post(f"/api/admin/users/{second_user['id']}/approve")
    assert approved.status_code == 200
    assert approved.json()['account_status'] == 'active'

    # Pending user's existing session immediately gains access on refresh without re-login.
    client.cookies.clear()
    client.cookies.update(listener_cookies)
    me_approved = client.get('/api/me')
    assert me_approved.status_code == 200
    assert me_approved.json()['user']['accountStatus'] == 'active'
    assert me_approved.json()['user']['approved'] is True
    assert client.get('/api/home').status_code == 200
    assert client.get('/api/admin/overview').status_code == 403


def test_admin_can_reject_pending_user_and_manage_signup_controls(client):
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
        'approvalRequired': True,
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

    # Sign-up with valid custom invitation code creates a pending account awaiting admin approval.
    with_code = client.post('/api/signup', json={
        'username': 'guest_one',
        'password': 'correct horse battery',
        'invitation': 'MUIFY-2026',
    })
    assert with_code.status_code == 201
    guest_id = with_code.json()['user']['id']
    assert with_code.json()['user']['accountStatus'] == 'pending'
    guest_cookies = dict(client.cookies)
    assert client.get('/api/home').status_code == 403

    # Admin rejects the pending account; user stays blocked from music.
    client.cookies.clear()
    client.cookies.update(owner_cookies)
    rejected = client.post(f'/api/admin/users/{guest_id}/reject')
    assert rejected.status_code == 200
    assert rejected.json()['account_status'] == 'rejected'

    client.cookies.clear()
    client.cookies.update(guest_cookies)
    assert client.get('/api/me').json()['user']['accountStatus'] == 'rejected'
    assert client.get('/api/home').status_code == 403

    # Reusing the single-use code fails.
    client.cookies.clear()
    reused = client.post('/api/signup', json={
        'username': 'guest_two',
        'password': 'correct horse battery',
        'invitation': 'MUIFY-2026',
    })
    assert reused.status_code == 403
