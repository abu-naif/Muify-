"""Additive operational tables; existing tables and media are preserved."""
from sqlalchemy import ForeignKey, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from .models import Base

class AdminSetting(Base):
    __tablename__ = 'admin_settings'
    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[str] = mapped_column(Text)

class AuditEvent(Base):
    __tablename__ = 'audit_events'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    timestamp: Mapped[float] = mapped_column(Float, index=True)
    actor: Mapped[str] = mapped_column(String)
    action: Mapped[str] = mapped_column(String, index=True)
    resource: Mapped[str] = mapped_column(String, default='')
    result: Mapped[str] = mapped_column(String, default='success')
    details: Mapped[str] = mapped_column(Text, default='')

class Alert(Base):
    __tablename__ = 'admin_alerts'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    key: Mapped[str] = mapped_column(String, unique=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'), nullable=True, index=True)
    request_id: Mapped[str | None] = mapped_column(ForeignKey('subscription_requests.id',ondelete='CASCADE'), nullable=True, unique=True)
    timestamp: Mapped[float] = mapped_column(Float, index=True)
    level: Mapped[str] = mapped_column(String)
    message: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String, default='unread')

class StreamLease(Base):
    __tablename__ = 'stream_leases'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    track_id: Mapped[str] = mapped_column(String)
    touched_at: Mapped[float] = mapped_column(Float, index=True)

class UsageDay(Base):
    __tablename__ = 'usage_days'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    day: Mapped[str] = mapped_column(String, index=True)
    bytes_sent: Mapped[int] = mapped_column(Integer, default=0)

class Backup(Base):
    __tablename__ = 'admin_backups'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[float] = mapped_column(Float)
    size: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String, default='')
    status: Mapped[str] = mapped_column(String, default='pending')
    error: Mapped[str] = mapped_column(String, default='')

class Invitation(Base):
    __tablename__ = 'admin_invitations'
    digest: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[float] = mapped_column(Float)
    expires_at: Mapped[float] = mapped_column(Float)
    used_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    revoked: Mapped[int] = mapped_column(Integer, default=0)

class MetricSample(Base):
    __tablename__ = 'metric_samples'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    timestamp: Mapped[float] = mapped_column(Float, index=True)
    payload: Mapped[str] = mapped_column(Text)

class RateBucket(Base):
    __tablename__ = 'rate_buckets'
    key: Mapped[str] = mapped_column(String, primary_key=True)
    start: Mapped[float] = mapped_column(Float)
    count: Mapped[int] = mapped_column(Integer, default=0)

class StorageScan(Base):
    __tablename__ = 'admin_storage_scans'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[float] = mapped_column(Float)
    finished_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String, default='queued')
    checked: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    output: Mapped[str] = mapped_column(Text, default='[]')

class WorkerHeartbeat(Base):
    __tablename__ = 'worker_heartbeats'
    id: Mapped[str] = mapped_column(String, primary_key=True)
    last_seen: Mapped[float] = mapped_column(Float, index=True)
    state: Mapped[str] = mapped_column(String)
