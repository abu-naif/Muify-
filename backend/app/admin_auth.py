"""Server-side authorization and atomic, database-backed request budgets."""
import hashlib
import time
from fastapi import Depends, HTTPException, Request
from .db import get_db, session_scope
from .admin_models import RateBucket
from .admin_settings import audit

def allowed_account(user):
    """Return True when the account is active and allowed to access protected resources."""
    return user.account_status == 'active' or (user.account_status == 'suspended' and 0 < user.suspended_until <= time.time())

def session_allowed(user):
    """Return True when the account may authenticate and read its own status (including pending/rejected accounts)."""
    return allowed_account(user) or user.account_status in ('pending', 'rejected')

def require_admin(request: Request, db=Depends(get_db)):
    """Implement `require admin` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .routes import require_user
    user = require_user(request, db)
    if user.role not in ('admin', 'superadmin') or not allowed_account(user):
        raise HTTPException(403, 'Administrator access required.')
    return user

def superadmin(user):
    """Implement `superadmin` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if user.role not in ('admin', 'superadmin'):
        raise HTTPException(403, 'Administrator access required.')

def take_rate(key, maximum, seconds):
    """Commit independently so failed requests also consume their budget."""
    now = time.time()
    with session_scope() as db:
        db.connection().exec_driver_sql('BEGIN IMMEDIATE')
        row = db.get(RateBucket, key)
        if not row:
            db.add(RateBucket(key=key, start=now, count=1))
            return True
        if row.start + seconds <= now:
            row.start, row.count = now, 0
        row.count += 1
        return row.count <= maximum

def client_key(request):
    # Never trust an arbitrary forwarded header for security decisions.
    """Implement `client key` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return hashlib.sha256((request.client.host if request.client else 'unknown').encode()).hexdigest()[:24]

def login_event(username, success):
    """Implement `login event` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        audit(db, username[:24], 'auth.login', result='success' if success else 'failure')


def api_rate_allowed(key):
    """Implement `api rate allowed` for administrator authentication and authorization. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_settings import value
    with session_scope() as db:
        maximum = value(db, 'api_requests_per_minute')
    return take_rate('api:'+key, maximum, 60)
