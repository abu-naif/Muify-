"""One current membership per account, with durable requests and history."""
from sqlalchemy import CheckConstraint, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column
from .models import Base

STATES = ('inactive','pending','active','rejected','revoked','expired')

class Subscription(Base):
    __tablename__ = 'subscriptions'
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'),primary_key=True)
    status: Mapped[str] = mapped_column(String,default='inactive',index=True)
    activation_method: Mapped[str | None] = mapped_column(String,nullable=True)
    requested_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    approved_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    approved_by: Mapped[str | None] = mapped_column(ForeignKey('users.id',ondelete='SET NULL'),nullable=True)
    starts_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    expires_at: Mapped[float | None] = mapped_column(Float,nullable=True,index=True)
    revoked_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    revoked_by: Mapped[str | None] = mapped_column(ForeignKey('users.id',ondelete='SET NULL'),nullable=True)
    rejection_reason: Mapped[str] = mapped_column(Text,default='')
    admin_note: Mapped[str] = mapped_column(Text,default='')
    version: Mapped[int] = mapped_column(Integer,default=0)
    created_at: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[float] = mapped_column(Float)
    __table_args__ = (CheckConstraint("status IN ('inactive','pending','active','rejected','revoked','expired')"), CheckConstraint("activation_method IS NULL OR activation_method IN ('admin_granted','request_approved')"))

class SubscriptionRequest(Base):
    __tablename__ = 'subscription_requests'
    id: Mapped[str] = mapped_column(String,primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'),index=True)
    status: Mapped[str] = mapped_column(String,default='pending',index=True)
    submitted_at: Mapped[float] = mapped_column(Float,index=True)
    resolved_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    resolved_by: Mapped[str | None] = mapped_column(ForeignKey('users.id',ondelete='SET NULL'),nullable=True)
    reason: Mapped[str] = mapped_column(Text,default='')
    __table_args__ = (CheckConstraint("status IN ('pending','approved','rejected','fulfilled')"),)

Index('uq_subscription_pending_user',SubscriptionRequest.user_id,unique=True,sqlite_where=text("status = 'pending'"))

class SubscriptionEvent(Base):
    __tablename__ = 'subscription_events'
    id: Mapped[str] = mapped_column(String,primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'),index=True)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey('users.id',ondelete='SET NULL'),nullable=True)
    actor_name: Mapped[str] = mapped_column(String,default='system',server_default='system')
    action: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String)
    activation_method: Mapped[str | None] = mapped_column(String,nullable=True)
    timestamp: Mapped[float] = mapped_column(Float,index=True)
    starts_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    expires_at: Mapped[float | None] = mapped_column(Float,nullable=True)
    reason: Mapped[str] = mapped_column(Text,default='')
    private_note: Mapped[str] = mapped_column(Text,default='')

Index('ix_subscription_event_user_time',SubscriptionEvent.user_id,SubscriptionEvent.timestamp)

class SubscriptionNotice(Base):
    __tablename__ = 'subscription_notices'
    id: Mapped[str] = mapped_column(String,primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'),index=True)
    created_at: Mapped[float] = mapped_column(Float)
    message: Mapped[str] = mapped_column(String)
    read_at: Mapped[float | None] = mapped_column(Float,nullable=True)
