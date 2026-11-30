"""Choose the one-time policy for existing accounts before enabling premium access."""
import argparse
import os
from pathlib import Path
import sqlite3


def main():
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--existing-users',required=True,choices=('retain','require-approval'))
    parser.add_argument('--dry-run',action='store_true',help='Inspect the existing database without changing it.')
    args=parser.parse_args()
    os.environ['MUIFY_EXISTING_SUBSCRIPTIONS']=args.existing_users
    from .app.config import get_settings
    path=get_settings().database
    if args.dry_run:
        if not path.is_file():
            print('New database: new regular accounts will always start inactive.')
            return
        with sqlite3.connect(f'file:{path}?mode=ro',uri=True) as db:
            tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            columns={r[1] for r in db.execute('PRAGMA table_info(users)')}
            regular=db.execute("SELECT count(*) FROM users WHERE role='user'" if 'role' in columns else 'SELECT count(*) FROM users').fetchone()[0]
            applied='schema_migrations' in tables and db.execute("SELECT 1 FROM schema_migrations WHERE id='premium_memberships_v1'").fetchone() is not None
        print(f'Existing regular accounts: {regular}. Subscription migration already applied: {bool(applied)}.')
        print(f'Chosen initial policy: {args.existing_users}. Later registrations always start inactive.')
        if applied: print('The choice is already recorded; this command will not re-grant or revoke existing memberships.')
        return
    from .app.runtime_lock import runtime_lock
    from .app.main import init_db
    from .app.db import session_scope
    from .app.subscription_models import Subscription
    from sqlalchemy import func,select
    with runtime_lock(exclusive=True):
        init_db()
        with session_scope() as db:
            counts=dict(db.execute(select(Subscription.status,func.count()).group_by(Subscription.status)).all())
    print('Subscription migration complete. Existing data is preserved. Current states:',counts)
    print('The initial account policy is applied only once; later changes use the admin Subscribers page.')

if __name__=='__main__': main()
