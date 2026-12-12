"""SQLite tables. Existing users and sessions stay as they are."""
from __future__ import annotations

from sqlalchemy import Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = 'users'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    username: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String, nullable=False)
    email: Mapped[str] = mapped_column(String, nullable=False, default='', server_default='')
    avatar_url: Mapped[str] = mapped_column(String, nullable=False, default='', server_default='')
    password_hash: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)

    totp_secret: Mapped[str] = mapped_column(String, nullable=False, default='', server_default='')
    totp_pending: Mapped[str] = mapped_column(String, nullable=False, default='', server_default='')
    totp_pending_at: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    totp_last_step: Mapped[int] = mapped_column(Integer, nullable=False, default=-1, server_default='-1')
    audio_revoked_at: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    role: Mapped[str] = mapped_column(String, nullable=False, default='user', server_default='user')
    account_status: Mapped[str] = mapped_column(String, nullable=False, default='active', server_default='active')
    suspended_until: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    last_activity: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    quotas: Mapped[str] = mapped_column(Text, nullable=False, default='{}', server_default='{}')


class Session(Base):
    __tablename__ = 'sessions'
    token: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    expires_at: Mapped[float] = mapped_column(Float, nullable=False)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)


class SchemaMigration(Base):
    __tablename__ = 'schema_migrations'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    applied_at: Mapped[float] = mapped_column(Float, nullable=False)


class Track(Base):
    __tablename__ = 'tracks'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    video_id: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    genre: Mapped[str] = mapped_column(String, nullable=False, default='', server_default='')
    hidden: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default='0')
    featured: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default='0')
    title: Mapped[str] = mapped_column(String, nullable=False, default='')
    artist: Mapped[str] = mapped_column(String, nullable=False, default='')
    album: Mapped[str] = mapped_column(String, nullable=False, default='')
    artist_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    album_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    duration: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    artwork_path: Mapped[str] = mapped_column(String, nullable=False, default='')
    thumbnail_url: Mapped[str] = mapped_column(String, nullable=False, default='')
    file_name: Mapped[str] = mapped_column(String, nullable=False, default='')
    mime: Mapped[str] = mapped_column(String, nullable=False, default='')
    size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String, nullable=False, default='missing', index=True)
    audio_features: Mapped[str] = mapped_column(Text, nullable=False, default='', server_default='')
    created_at: Mapped[float] = mapped_column(Float, nullable=False)


class LibraryItem(Base):
    __tablename__ = 'library_items'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id'), nullable=False, index=True)
    play_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_played: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (UniqueConstraint('user_id', 'track_id', name='uq_library_user_track'),)


class PlaybackPosition(Base):
    __tablename__ = 'playback_positions'
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id', ondelete='CASCADE'), nullable=False, index=True)
    position: Mapped[float] = mapped_column(Float, nullable=False)


class Job(Base):
    __tablename__ = 'jobs'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey('users.id'), nullable=True, index=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id'), nullable=False, index=True)
    video_id: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default='queued', index=True)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default='0')
    download_speed: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    eta_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=0, server_default='0')
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error: Mapped[str] = mapped_column(Text, nullable=False, default='')
    title: Mapped[str] = mapped_column(String, nullable=False, default='')
    artist: Mapped[str] = mapped_column(String, nullable=False, default='')
    album: Mapped[str] = mapped_column(String, nullable=False, default='')
    thumbnail_url: Mapped[str] = mapped_column(String, nullable=False, default='')
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    started_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    heartbeat_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    finished_at: Mapped[float | None] = mapped_column(Float, nullable=True)


class Playlist(Base):
    __tablename__ = 'playlists'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(String, nullable=False, default='')
    created_at: Mapped[float] = mapped_column(Float, nullable=False)


class PlaylistTrack(Base):
    __tablename__ = 'playlist_tracks'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    playlist_id: Mapped[str] = mapped_column(ForeignKey('playlists.id'), nullable=False, index=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id'), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (UniqueConstraint('playlist_id', 'track_id', name='uq_playlist_track'),)


class Favourite(Base):
    __tablename__ = 'favourites'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id'), nullable=False, index=True)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (UniqueConstraint('user_id', 'track_id', name='uq_favourite'),)


class History(Base):
    __tablename__ = 'listening_history'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id'), nullable=False, index=True)
    played_at: Mapped[float] = mapped_column(Float, nullable=False)
    listened_seconds: Mapped[float] = mapped_column(Float, nullable=False, default=0)


class Follow(Base):
    __tablename__ = 'follows'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    artist_key: Mapped[str] = mapped_column(String, nullable=False)
    artist_name: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (UniqueConstraint('user_id', 'artist_key', name='uq_follow'),)


class UserSetting(Base):
    __tablename__ = 'user_settings'
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), primary_key=True)
    auto_download: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    volume: Mapped[float] = mapped_column(Float, nullable=False, default=0.9)


class SearchCache(Base):
    __tablename__ = 'search_cache'
    cache_key: Mapped[str] = mapped_column(String, primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    fetched_at: Mapped[float] = mapped_column(Float, nullable=False)


class PushSubscription(Base):
    __tablename__ = 'push_subscriptions'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id'), nullable=False, index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(String, nullable=False)
    auth: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)


class ListenEvent(Base):
    """One listening signal: play, skip, completion, like, or a chosen transition."""

    __tablename__ = 'listen_events'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    track_id: Mapped[str | None] = mapped_column(ForeignKey('tracks.id', ondelete='SET NULL'), nullable=True, index=True)
    video_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    event_type: Mapped[str] = mapped_column(String, nullable=False)
    from_track_id: Mapped[str | None] = mapped_column(String, nullable=True)
    from_video_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    source: Mapped[str] = mapped_column(String, nullable=False, default='')
    position: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    duration: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    created_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (
        Index('ix_listen_user_time', 'user_id', 'created_at'),
        Index('ix_listen_user_video', 'user_id', 'video_id'),
    )


class SongTransition(Base):
    """First-order play edge: how often `to_video_id` follows `from_video_id` for one listener."""

    __tablename__ = 'song_transitions'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    from_video_id: Mapped[str] = mapped_column(String, nullable=False)
    to_video_id: Mapped[str] = mapped_column(String, nullable=False)
    weight: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    hits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (
        UniqueConstraint('user_id', 'from_video_id', 'to_video_id', name='uq_song_transition'),
        Index('ix_transition_user_from', 'user_id', 'from_video_id'),
        Index('ix_transition_from_video', 'from_video_id'),
    )


class CatalogSong(Base):
    """Metadata for a song we have seen, including ones that are not in the library yet."""

    __tablename__ = 'catalog_songs'
    video_id: Mapped[str] = mapped_column(String, primary_key=True)
    title: Mapped[str] = mapped_column(String, nullable=False, default='')
    artist: Mapped[str] = mapped_column(String, nullable=False, default='')
    album: Mapped[str] = mapped_column(String, nullable=False, default='')
    artist_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    album_id: Mapped[str] = mapped_column(String, nullable=False, default='')
    genre: Mapped[str] = mapped_column(String, nullable=False, default='')
    duration: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    thumbnail_url: Mapped[str] = mapped_column(String, nullable=False, default='')
    updated_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (
        Index('ix_catalog_artist', 'artist'),
        Index('ix_catalog_album', 'album'),
    )


class RecommendationCache(Base):
    """Short-lived ranked lists. The key includes the listener, seed, and queue exclusions."""

    __tablename__ = 'recommendation_cache'
    cache_key: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    fetched_at: Mapped[float] = mapped_column(Float, nullable=False)
    __table_args__ = (Index('ix_reco_fetched', 'fetched_at'),)


class ListenerStat(Base):
    """Sparse per-listener counters. One row exists only after that song is played, skipped, or finished."""

    __tablename__ = 'listener_stats'
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    video_id: Mapped[str] = mapped_column(String, primary_key=True)
    plays: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    skips: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[float] = mapped_column(Float, nullable=False, default=0)


class RecommendationState(Base):
    """Per-listener flags for one-time imports. Listening edges after that stay incremental."""

    __tablename__ = 'recommendation_state'
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    history_imported: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[float] = mapped_column(Float, nullable=False, default=0)


Index('ix_tracks_title', Track.title)
Index('ix_tracks_artist', Track.artist)
Index('ix_library_user_plays', LibraryItem.user_id, LibraryItem.play_count)
Index('ix_history_user_played', History.user_id, History.played_at)
Index(
    'uq_jobs_active_video',
    Job.video_id,
    unique=True,
    sqlite_where=text("status IN ('queued', 'downloading', 'processing')"),
)


class OriginalAudio(Base):
    __tablename__ = 'original_audio'

    job_id: Mapped[str] = mapped_column(String, primary_key=True)
    id: Mapped[str] = mapped_column(String, unique=True)
    descriptor: Mapped[str] = mapped_column(Text, default='')
    digest: Mapped[str] = mapped_column(String, default='')
    error: Mapped[str] = mapped_column(String, default='')
    created_at: Mapped[float] = mapped_column(Float)


class HybridSession(Base):
    __tablename__ = 'hybrid_sessions'
    __table_args__ = (
        UniqueConstraint('user_id', 'request_id'),
        Index('ix_hybrid_job_expiry', 'job_id', 'expires_at'),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'))
    track_id: Mapped[str] = mapped_column(ForeignKey('tracks.id', ondelete='CASCADE'))
    job_id: Mapped[str | None] = mapped_column(String)
    request_id: Mapped[str] = mapped_column(String)
    representations: Mapped[str] = mapped_column(String)
    expires_at: Mapped[float] = mapped_column(Float, index=True)
    native_extraction: Mapped[bool] = mapped_column(default=False, server_default="0")
    error: Mapped[str] = mapped_column(String, default='')
