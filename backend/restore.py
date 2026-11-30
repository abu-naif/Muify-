"""Offline, confirmed restoration with an independently verified recovery snapshot."""
import argparse
import os
import sqlite3
import time
from .app.config import get_settings
from .app.admin_ops import backup_path, backup_dir, verify_backup
from .app.runtime_lock import runtime_lock

def restore(backup_id, confirmation):
    """Implement `restore` for Muify startup and operational behavior. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings=get_settings()
    if confirmation != settings.database.name:
        raise ValueError('Confirmation must exactly match the destination database filename.')
    source=backup_path(backup_id)
    if not source.is_file() or source.is_symlink() or not verify_backup(source):
        raise ValueError('Backup missing or failed SQLite integrity verification.')
    with runtime_lock(exclusive=True):
        recovery=backup_dir()/f'pre-restore-{time.time_ns()}.sqlite3'
        fd=os.open(recovery,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600); os.close(fd)
        with sqlite3.connect(settings.database) as live, sqlite3.connect(recovery) as target:
            live.backup(target)
        if not verify_backup(recovery): raise RuntimeError('Recovery snapshot failed integrity verification; nothing restored.')
        # SQLite's online backup API replaces database contents transactionally.
        with sqlite3.connect(f'file:{source}?mode=ro',uri=True) as saved, sqlite3.connect(settings.database) as live:
            saved.backup(live)
        if not verify_backup(settings.database): raise RuntimeError(f'Restoration integrity failed. Recovery snapshot: {recovery}')
        settings.database.chmod(0o600)
        return recovery

def main():
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backup_id')
    parser.add_argument('--confirm-restore',required=True,help='Exact destination database filename; stop every API and worker first.')
    args=parser.parse_args()
    try: recovery=restore(args.backup_id,args.confirm_restore)
    except (ValueError,RuntimeError) as error: parser.error(str(error))
    print(f'Database restored and verified. Recovery snapshot: {recovery}. Start Muify to apply additive migrations. Audio files are unchanged.')

if __name__=='__main__': main()
