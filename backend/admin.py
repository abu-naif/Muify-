"""Explicit local administrator bootstrap. Never promotes a public signup automatically."""
import argparse
from sqlalchemy import select
from backend.app.main import init_db
from backend.app.db import session_scope
from backend.app.models import User
from backend.app.admin_settings import audit

def main():
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    parser=argparse.ArgumentParser(description='Promote an existing Muify account on this server.')
    parser.add_argument('username')
    parser.add_argument('--reset-mfa', action='store_true', help='Recover an account after losing its authenticator.')
    args=parser.parse_args()
    init_db()
    with session_scope() as db:
        user=db.scalar(select(User).where(User.username==args.username))
        if not user: parser.error('Account does not exist. Register it through Muify first.')
        if args.reset_mfa:
            user.totp_secret=user.totp_pending=''
            user.totp_last_step=-1
            audit(db,'local-console','security.totp.recover',user.id)
        user.role='superadmin'
        user.account_status='active'
        audit(db,'local-console','user.bootstrap',user.id,args.username)
    print('Super administrator enabled. Sign in again and open /admin.')

if __name__=='__main__': main()
