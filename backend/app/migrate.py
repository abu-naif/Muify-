"""Import the previous Senak song shelf without moving or deleting audio files."""
from __future__ import annotations

import time
import uuid

from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import get_settings
from .models import Job, LibraryItem, SchemaMigration, Track, User
from .security import YOUTUBE_ID, allowed_image_url, safe_file_name


def _table_exists(db: Session, name: str) -> bool:
    """Provide the internal `table exists` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row = db.execute(
        text("SELECT 1 FROM sqlite_master WHERE type='table' AND name=:name"),
        {'name': name},
    ).first()
    return row is not None


def import_legacy_songs(db: Session) -> None:
    """Implement `import legacy songs` for legacy data migration. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    marker = 'legacy-songs-v1'
    if db.get(SchemaMigration, marker):
        return
    if not _table_exists(db, 'songs'):
        db.add(SchemaMigration(id=marker, applied_at=time.time()))
        return

    rows = db.execute(text('SELECT * FROM songs')).mappings().all()
    music = get_settings().music_dir
    grouped: dict[str, list] = {}
    for row in rows:
        video_id = str(row['youtube_id'] or '')
        if not YOUTUBE_ID.fullmatch(video_id):
            continue
        grouped.setdefault(video_id, []).append(row)

    first_user = db.query(User).order_by(User.created_at).first()
    for video_id, group in grouped.items():
        if db.query(Track).filter(Track.video_id == video_id).first():
            continue
        ranked = sorted(group, key=lambda item: int(item['play_count'] or 0), reverse=True)
        chosen = ranked[0]
        file_name = ''
        for item in ranked:
            name = str(item['filename'] or '')
            if safe_file_name(name) and (music / name).is_file():
                chosen = item
                file_name = name
                break
        created = min(float(item['created_at'] or time.time()) for item in group)
        thumb = allowed_image_url(f'https://i.ytimg.com/vi/{video_id}/hqdefault.jpg')
        track = Track(
            id=uuid.uuid4().hex,
            video_id=video_id,
            title=str(chosen['title'] or 'Untitled'),
            artist=str(chosen['uploader'] or 'Unknown artist'),
            album='',
            duration=float(chosen['duration'] or 0),
            thumbnail_url=thumb,
            file_name=file_name,
            mime=str(chosen['mime'] or 'audio/mp4'),
            size=int(chosen['bytes'] or 0),
            status='ready' if file_name else 'missing',
            created_at=created,
        )
        db.add(track)
        db.flush()
        if thumb:
            from .youtube import save_thumbnail
            artwork = save_thumbnail(track.id, thumb)
            if artwork:
                track.artwork_path = artwork
        owner_for_job = None
        best_plays = -1
        seen_users: set[str] = set()
        for item in group:
            user_id = str(item['user_id'] or '')
            if not user_id and first_user is not None:
                user_id = first_user.id
            if not user_id or user_id in seen_users:
                continue
            if db.get(User, user_id) is None:
                continue
            seen_users.add(user_id)
            plays = int(item['play_count'] or 0)
            db.add(LibraryItem(
                id=uuid.uuid4().hex,
                user_id=user_id,
                track_id=track.id,
                play_count=plays,
                last_played=item['last_played'],
                created_at=float(item['created_at'] or created),
            ))
            if plays > best_plays:
                best_plays = plays
                owner_for_job = user_id
        if file_name:
            db.add(Job(
                id=uuid.uuid4().hex,
                user_id=owner_for_job,
                track_id=track.id,
                video_id=video_id,
                status='ready',
                progress=100,
                attempts=1,
                title=track.title,
                artist=track.artist,
                created_at=created,
                finished_at=created,
            ))
    db.add(SchemaMigration(id=marker, applied_at=time.time()))
