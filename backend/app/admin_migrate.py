"""Idempotent additive migration, with a consistent pre-migration SQLite backup."""
import os
import sqlite3
import time
from sqlalchemy import inspect, text
from .config import get_settings

COLUMNS = {
 'hybrid_sessions': {'native_extraction': 'BOOLEAN NOT NULL DEFAULT 0'},
 'subscription_events': {'actor_name': "TEXT NOT NULL DEFAULT 'system'"},
 'admin_alerts': {'user_id': 'TEXT REFERENCES users(id) ON DELETE CASCADE', 'request_id': 'TEXT REFERENCES subscription_requests(id) ON DELETE CASCADE'},
 'users': {'email': "TEXT NOT NULL DEFAULT ''", 'avatar_url': "TEXT NOT NULL DEFAULT ''", 'totp_secret': "TEXT NOT NULL DEFAULT ''", 'totp_pending': "TEXT NOT NULL DEFAULT ''",
           'totp_pending_at': 'FLOAT NOT NULL DEFAULT 0', 'totp_last_step': 'INTEGER NOT NULL DEFAULT -1',
           'audio_revoked_at': 'FLOAT NOT NULL DEFAULT 0', 'role': "TEXT NOT NULL DEFAULT 'user'", 'account_status': "TEXT NOT NULL DEFAULT 'active'",
           'suspended_until': 'FLOAT NOT NULL DEFAULT 0', 'last_activity': 'FLOAT NOT NULL DEFAULT 0',
           'quotas': "TEXT NOT NULL DEFAULT '{}'"},
 'jobs': {'priority': 'INTEGER NOT NULL DEFAULT 0', 'download_speed': 'FLOAT NOT NULL DEFAULT 0', 'eta_seconds': 'FLOAT NOT NULL DEFAULT 0'},
 'tracks': {'genre': "TEXT NOT NULL DEFAULT ''", 'hidden': 'INTEGER NOT NULL DEFAULT 0',
            'featured': 'INTEGER NOT NULL DEFAULT 0', 'audio_features': "TEXT NOT NULL DEFAULT ''"},
}

def migrate(engine):
    """Implement `migrate` for administrative schema migration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    inspector = inspect(engine)
    changes = []
    for table, columns in COLUMNS.items():
        if not inspector.has_table(table):
            continue
        existing = {col['name'] for col in inspector.get_columns(table)}
        changes.extend((table, name, ddl) for name, ddl in columns.items() if name not in existing)
    if changes:
        settings = get_settings()
        target = settings.database.parent / 'backups'
        target.mkdir(mode=0o700, exist_ok=True)
        path = target / f'pre-admin-{time.time_ns()}.sqlite3'
        # Create privately before SQLite opens it.
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        with sqlite3.connect(settings.database) as source, sqlite3.connect(path) as dest:
            source.backup(dest)
        with engine.begin() as conn:
            for table, name, ddl in changes:
                conn.execute(text(f'ALTER TABLE {table} ADD COLUMN {name} {ddl}'))
    with engine.begin() as conn:
        if inspect(engine).has_table('listening_history'):
            conn.execute(text('CREATE INDEX IF NOT EXISTS ix_history_played ON listening_history(played_at)'))
        if inspect(engine).has_table('admin_alerts'):
            conn.execute(text('CREATE UNIQUE INDEX IF NOT EXISTS uq_alert_subscription_request ON admin_alerts(request_id) WHERE request_id IS NOT NULL'))
        if inspect(engine).has_table('users'):
            conn.execute(text('CREATE INDEX IF NOT EXISTS ix_users_email ON users(email)'))
            conn.execute(text("UPDATE users SET role = 'admin' WHERE role = 'superadmin'"))
        if inspect(engine).has_table('jobs'):
            conn.execute(text('CREATE INDEX IF NOT EXISTS ix_jobs_created ON jobs(created_at)'))
