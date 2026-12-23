"""Subscription transitions and authorization. All mutations use SQLite writer admission."""
from datetime import datetime, timezone
import json
import math
import os
import time
import uuid
from fastapi import HTTPException
from sqlalchemy import and_, case, func, or_, select
from .admin_limits import lock
from .admin_models import Alert
from .admin_settings import audit, value
from .models import SchemaMigration, User
from .subscription_models import Subscription, SubscriptionEvent, SubscriptionNotice, SubscriptionRequest

MIGRATION = 'premium_memberships_v1'

# Implement `now` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow.
def now(): return time.time()
def effective_status(row, at=None):
    """Implement `effective status` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    at = now() if at is None else at
    if row is None: return 'inactive'
    if row.status == 'active' and row.expires_at is not None and row.expires_at <= at: return 'expired'
    return row.status

def has_access(db, user):
    """Return True when the signed-in account is approved and active."""
    from .admin_auth import allowed_account
    return user is not None and allowed_account(user)

def require_access(db, user):
    """Block unapproved or inactive accounts from accessing protected music routes."""
    from .admin_auth import allowed_account
    if user is None:
        raise HTTPException(401, 'Sign in to use Reso.')
    if user.account_status == 'pending':
        raise HTTPException(403, 'Account pending administrator approval.')
    if user.account_status == 'rejected':
        raise HTTPException(403, 'Your registration request was not approved by the administrator.')
    if not allowed_account(user):
        raise HTTPException(403, 'Account is not active.')
    return None

def ensure(db, user_id):
    """Implement `ensure` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row=db.get(Subscription,user_id)
    if row is None:
        row=Subscription(user_id=user_id,status='inactive',created_at=now(),updated_at=now())
        db.add(row); db.flush()
    return row

def record(db,row,action,actor=None,reason='',private_note=''):
    """Implement `record` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    db.add(SubscriptionEvent(id=uuid.uuid4().hex,user_id=row.user_id,actor_id=actor.id if actor else None,actor_name=actor.username if actor else 'system',
        action=action,status=effective_status(row),activation_method=row.activation_method,timestamp=now(),
        starts_at=row.starts_at,expires_at=row.expires_at,reason=reason,private_note=private_note))
    audit(db,actor.username if actor else 'system','subscription.'+action,row.user_id,
          json.dumps({'status':effective_status(row),'method':row.activation_method,'expires_at':row.expires_at}))

def notify(db,user_id,message):
    """Implement `notify` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    db.add(SubscriptionNotice(id=uuid.uuid4().hex,user_id=user_id,created_at=now(),message=message))

def migrate_existing(db):
    """Implement `migrate existing` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    policy=os.environ.get('MUIFY_EXISTING_SUBSCRIPTIONS','retain')
    if policy not in ('retain','require-approval'):
        raise RuntimeError('MUIFY_EXISTING_SUBSCRIPTIONS must be retain or require-approval.')
    lock(db)
    if db.get(SchemaMigration,MIGRATION): return
    for user in db.scalars(select(User)):
        row=ensure(db,user.id)
        if user.role=='user' and policy=='retain':
            row.status='active'; row.activation_method='admin_granted'; row.starts_at=now(); row.approved_at=now()
            record(db,row,'migration_retained')
        else:
            record(db,row,'migration_inactive')
    db.add(SchemaMigration(id=MIGRATION,applied_at=now()))
    audit(db,'system','subscription.migration',details=policy)
    db.flush()

def request_policy(db,row):
    """Implement `request policy` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    status=effective_status(row)
    if not value(db,'subscription_requests_enabled'): return False,'Subscription requests are currently closed.',None
    if status=='active': return False,'Premium is already active.',None
    if status=='pending': return False,'Your request is awaiting approval.',None
    if status=='rejected' and not value(db,'subscription_rejected_requests'): return False,'Requests from rejected accounts are disabled.',None
    if status=='revoked' and not value(db,'subscription_revoked_requests'): return False,'Contact the administrator to restore your access.',None
    prior=db.scalar(select(SubscriptionRequest).where(SubscriptionRequest.user_id==row.user_id).order_by(SubscriptionRequest.submitted_at.desc()).limit(1))
    if prior:
        if not value(db,'subscription_repeat_requests'): return False,'Repeat requests are currently disabled.',None
        retry_at=(prior.resolved_at or prior.submitted_at)+value(db,'subscription_cooldown_seconds')
        if retry_at>now(): return False,'You can request again after the cooldown.',retry_at
    return True,'',None

def public_payload(db,user):
    """Implement `public payload` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_auth import allowed_account
    row=db.get(Subscription,user.id)
    approved = allowed_account(user)
    sub_status = 'active' if approved else ('pending' if user.account_status == 'pending' else 'rejected')
    return {'status':sub_status,'activation_method':row.activation_method if row else 'open',
        'requested_at':user.created_at if not approved else (row.requested_at if row else None),
        'starts_at':(row.starts_at if row else user.created_at) if approved else None,
        'expires_at':None,'rejection_reason':'',
        'premium':approved,'access':approved,'admin_access':user.role in ('admin','superadmin') and approved,
        'can_request':False,'request_message':'','retry_at':None,
        'server_time':now()}

def request_subscription(db,user):
    """Implement `request subscription` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if user.role!='user': raise HTTPException(409,'Administrators do not need a subscription request.')
    lock(db)
    row=ensure(db,user.id); db.refresh(row)
    if effective_status(row)=='pending': raise HTTPException(409,'A subscription request is already pending.')
    allowed,message,retry_at=request_policy(db,row)
    if not allowed: raise HTTPException(429 if retry_at else 403,message)
    req=SubscriptionRequest(id=uuid.uuid4().hex,user_id=user.id,status='pending',submitted_at=now())
    db.add(req); db.flush()
    row.status='pending'; row.requested_at=req.submitted_at; row.updated_at=now(); row.version+=1
    db.add(Alert(id=uuid.uuid4().hex,key='subscription.request.'+req.id,user_id=user.id,request_id=req.id,
                 timestamp=req.submitted_at,level='info',message=f'Premium request from @{user.username}',state='unread'))
    record(db,row,'requested',user)
    db.flush()
    return row

def resolve_request(db,row,actor,status,reason=''):
    """Implement `resolve request` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    requests=list(db.scalars(select(SubscriptionRequest).where(SubscriptionRequest.user_id==row.user_id,SubscriptionRequest.status=='pending')))
    for req in requests:
        req.status=status; req.resolved_at=now(); req.resolved_by=actor.id; req.reason=reason
        db.query(Alert).filter(Alert.request_id==req.id).update({'state':'resolved'},synchronize_session=False)
    return len(requests)

def target(db,user_id):
    """Implement `target` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    user=db.get(User,user_id)
    if not user: raise HTTPException(404,'Account not found.')
    if user.role!='user': raise HTTPException(409,'Subscription controls only modify regular users. Administrator privileges are independent.')
    return user,ensure(db,user_id)

def text_field(payload,key,maximum=2000):
    """Implement `text field` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    val=payload.get(key,'')
    if not isinstance(val,str) or len(val)>maximum: raise HTTPException(400,f'{key} must be text up to {maximum} characters.')
    return val.strip()

def expiration(db,payload,base=None):
    """Implement `expiration` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if 'expires_at' in payload and 'duration_days' in payload: raise HTTPException(400,'Choose a duration or an expiration date, not both.')
    if 'expires_at' in payload:
        end=payload['expires_at']
        if end is None: return None
        if type(end) not in (float,int) or not math.isfinite(end) or not now()<end<=now()+366*100*86400:
            raise HTTPException(400,'Expiration must be a future UTC timestamp within 100 years.')
        return float(end)
    days=payload.get('duration_days',value(db,'subscription_default_days'))
    if type(days) is not int or not 0<=days<=36500: raise HTTPException(400,'Duration must be 0–36500 whole days; zero means lifetime.')
    return None if days==0 else (max(now(),base or 0)+days*86400)

def enforce_capacity(db,row):
    """Implement `enforce capacity` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if effective_status(row)=='active' or not value(db,'subscription_limit_enabled'): return
    count=db.scalar(select(func.count()).select_from(Subscription).join(User,User.id==Subscription.user_id).where(
        User.role=='user',Subscription.status=='active',or_(Subscription.expires_at.is_(None),Subscription.expires_at>now()))) or 0
    if count>=value(db,'subscription_max_active'): raise HTTPException(409,'Maximum active subscriber count reached.')

def transition(db,actor,user_id,action,payload):
    """Implement `transition` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not isinstance(payload,dict): raise HTTPException(400,'Supply a JSON object.')
    if set(payload)-{'duration_days','expires_at','admin_note','rejection_reason','expected_version'}:
        raise HTTPException(400,'Unknown subscription field.')
    lock(db)
    user,row=target(db,user_id); db.refresh(row)
    version=payload.get('expected_version')
    if version is not None and (type(version) is not int or version!=row.version): raise HTTPException(409,'Membership changed. Refresh and try again.')
    old_status=effective_status(row)
    note=text_field(payload,'admin_note') if 'admin_note' in payload else row.admin_note
    reason=text_field(payload,'rejection_reason',500)
    if action=='reject':
        if old_status!='pending': raise HTTPException(409,'Only a pending request can be rejected.')
        if not resolve_request(db,row,actor,'rejected',reason): raise HTTPException(409,'No pending request exists.')
        row.status='rejected'; row.rejection_reason=reason
        notify(db,user.id,'Your subscription request was rejected.'+((' '+reason) if reason else ''))
    elif action=='revoke':
        if old_status=='revoked': return row
        if old_status not in ('active','expired'): raise HTTPException(409,'This account has no subscription to revoke.')
        row.status='revoked'; row.revoked_at=now(); row.revoked_by=actor.id
        from .admin_models import StreamLease
        db.query(StreamLease).filter(StreamLease.user_id==user.id).delete()
        notify(db,user.id,'Your Premium membership has been revoked.')
    elif action in ('grant','approve','restore','extend','update'):
        if action=='update' and not ({'expires_at','duration_days'} & set(payload)):
            if 'admin_note' not in payload: raise HTTPException(400,'Provide a note or expiration change.')
            row.admin_note=note; row.updated_at=now(); row.version+=1
            record(db,row,'note_updated',actor,private_note=note); db.flush(); return row
        if action=='approve' and old_status!='pending': raise HTTPException(409,'No pending subscription request exists.')
        if action=='restore' and old_status not in ('revoked','expired'): raise HTTPException(409,'Only revoked or expired memberships can be restored.')
        if action=='extend' and old_status not in ('active','expired'): raise HTTPException(409,'Grant a membership before extending it.')
        if action=='update' and old_status not in ('active','expired'): raise HTTPException(409,'Grant Premium before changing its expiration.')
        end=expiration(db,payload,row.expires_at if action=='extend' else None)
        if action=='extend' and old_status=='active' and end is not None:
            if row.expires_at is None:
                raise HTTPException(409,'Lifetime memberships cannot be extended. Use Change expiration to set an end date.')
            if end<=row.expires_at:
                raise HTTPException(400,'An extension must end after the current expiration.')
        if action=='restore' and not ({'duration_days','expires_at'} & set(payload)) and (row.expires_at is None or row.expires_at>now()): end=row.expires_at
        enforce_capacity(db,row)
        if action=='approve' and not resolve_request(db,row,actor,'approved'): raise HTTPException(409,'No pending request exists.')
        if action!='approve': resolve_request(db,row,actor,'fulfilled')
        if action in ('grant','approve') or not row.activation_method:
            row.activation_method='request_approved' if action=='approve' else 'admin_granted'
        if old_status!='active' or row.starts_at is None: row.starts_at=now()
        row.status='active'; row.expires_at=end; row.approved_at=now(); row.approved_by=actor.id
        row.rejection_reason=''; row.revoked_at=None; row.revoked_by=None
        notify(db,user.id,'Muify Premium is now active.' if old_status!='active' else 'Your Premium membership has been updated.')
    else: raise HTTPException(404,'Unknown subscription action.')
    row.admin_note=note; row.updated_at=now(); row.version+=1
    record(db,row,action,actor,reason=reason,private_note=note)
    db.flush()
    return row

def expire_due(db):
    """Implement `expire due` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    lock(db)
    rows=list(db.scalars(select(Subscription).where(Subscription.status=='active',Subscription.expires_at<=now())))
    for row in rows:
        row.status='expired'; row.updated_at=now(); row.version+=1
        record(db,row,'expired')
        notify(db,row.user_id,'Your Muify Premium membership has expired.')
    db.flush()
    return len(rows)

def status_expression():
    """Implement `status expression` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return case((and_(Subscription.status=='active',Subscription.expires_at.is_not(None),Subscription.expires_at<=now()),'expired'),else_=func.coalesce(Subscription.status,'inactive'))

def admin_payload(user,row):
    """Implement `admin payload` for membership rules and transitions. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    data={c.name:getattr(row,c.name) for c in Subscription.__table__.columns} if row else {'user_id':user.id,'version':0}
    data.update({'status':effective_status(row),'username':user.username,'email':user.email,'avatar_url':user.avatar_url,
                 'display_name':user.display_name,'registered_at':user.created_at,'last_active_at':user.last_activity,'account_status':user.account_status})
    return data
