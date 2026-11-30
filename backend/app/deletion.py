"""Recover staged media after a crash between file moves and SQLite commit."""
from sqlalchemy import select
from .admin_models import AuditEvent
from .config import get_settings
from .models import Track
from .security import safe_file_name

def recover_deletions(db):
    """Implement `recover deletions` for safe deletion recovery. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings=get_settings()
    for root,field in ((settings.music_dir,'file_name'),(settings.artwork_dir,'artwork_path')):
        for staged in root.glob('.delete-*'):
            if staged.is_symlink() or not staged.is_file(): continue
            parts=staged.name.split('-',2)
            if len(parts)!=3: continue
            track_id,name=parts[1:]
            if len(track_id)!=32 or any(c not in '0123456789abcdef' for c in track_id) or not safe_file_name(name): continue
            track=db.get(Track,track_id)
            if track and getattr(track,field)==name and not (root/name).exists():
                staged.rename(root/name)
            elif not track and db.scalar(select(AuditEvent.id).where(AuditEvent.action=='song.delete',AuditEvent.resource==track_id).limit(1)):
                # Finish an already authorized, committed deletion.
                staged.unlink()
