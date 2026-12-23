"""Authenticated membership and account APIs; manual grants do not require requests."""
import re
import time
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select
from .db import get_db
from .models import User
from .admin_models import Alert
from .admin_auth import require_admin
from .admin_settings import SPECS, audit, set_values, value
from .routes import require_user
from .subscription_models import Subscription, SubscriptionEvent, SubscriptionNotice, SubscriptionRequest
from . import subscriptions as service

router=APIRouter(prefix='/api',tags=['subscriptions'])
admin_router=APIRouter(prefix='/api/admin',tags=['subscription administration'],dependencies=[Depends(require_admin)])

def account_fields(payload):
    """Handle the `account fields` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    result={}
    if 'displayName' in payload:
        name=payload['displayName']
        if not isinstance(name,str) or not 1<=len(name.strip())<=40: raise HTTPException(400,'Display name must be 1–40 characters.')
        result['display_name']=name.strip()
    if 'email' in payload:
        email=payload['email']
        if not isinstance(email,str) or len(email)>254 or (email and not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+',email)):
            raise HTTPException(400,'Enter a valid email address or leave it blank.')
        result['email']=email.strip().lower()
    if 'avatarUrl' in payload:
        avatar=payload['avatarUrl']
        # Same-origin uploaded/public images only: avoid tracking hosts and unsafe protocols.
        if not isinstance(avatar,str) or len(avatar)>500 or (avatar and not re.fullmatch(r'/(?:assets|icons)/[A-Za-z0-9_./-]+',avatar)) or '..' in avatar:
            raise HTTPException(400,'Profile artwork must be a local /assets/ or /icons/ image path.')
        result['avatar_url']=avatar
    return result

@router.get('/subscription/status')
def status(user=Depends(require_user),db=Depends(get_db)):
    """Handle the `status` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .routes import _user_payload
    notices=db.scalars(select(SubscriptionNotice).where(SubscriptionNotice.user_id==user.id,SubscriptionNotice.read_at.is_(None)).order_by(SubscriptionNotice.created_at.desc()).limit(10))
    return {'subscription':service.public_payload(db,user),'user':_user_payload(user,db),
            'notifications':[{'id':r.id,'created_at':r.created_at,'message':r.message} for r in notices]}

@router.post('/subscription/request',status_code=201)
def request_subscription(user=Depends(require_user),db=Depends(get_db)):
    """Handle the `request subscription` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    service.request_subscription(db,user)
    return {'subscription':service.public_payload(db,user)}

def history(db,user_id,offset,limit,private=False):
    """Handle the `history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query=select(SubscriptionEvent).where(SubscriptionEvent.user_id==user_id)
    total=db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows=db.scalars(query.order_by(SubscriptionEvent.timestamp.desc(),SubscriptionEvent.id.desc()).offset(offset).limit(limit))
    columns=['id','action','status','activation_method','timestamp','starts_at','expires_at','reason']
    if private: columns+=['actor_id','actor_name','private_note']
    return {'items':[{k:getattr(r,k) for k in columns} for r in rows],'total':total,'offset':offset,'limit':limit}

@router.get('/subscription/history')
def own_history(offset:int=Query(0,ge=0),limit:int=Query(30,ge=1,le=100),user=Depends(require_user),db=Depends(get_db)):
    """Handle the `own history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return history(db,user.id,offset,limit)

@router.patch('/subscription/notifications/{notice_id}/read')
def read_notice(notice_id:str,user=Depends(require_user),db=Depends(get_db)):
    """Handle the `read notice` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row=db.get(SubscriptionNotice,notice_id)
    if not row or row.user_id!=user.id: raise HTTPException(404,'Notification not found.')
    row.read_at=time.time()
    return {'ok':True}

@router.get('/account')
def account(user=Depends(require_user),db=Depends(get_db)):
    """Handle the `account` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .routes import _user_payload
    return {'user':_user_payload(user,db),'subscription':service.public_payload(db,user)}

@router.patch('/account')
def edit_account(payload:dict,user=Depends(require_user),db=Depends(get_db)):
    """Handle the `edit account` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if set(payload)-{'displayName','email','avatarUrl'}: raise HTTPException(400,'Unknown account field.')
    changes=account_fields(payload)
    for key,val in changes.items(): setattr(user,key,val)
    audit(db,user.username,'account.update',user.id,','.join(changes))
    from .routes import _user_payload
    return {'user':_user_payload(user,db)}

@router.post('/account/password')
def change_password(payload:dict,user=Depends(require_user),db=Depends(get_db)):
    """Verify current password and update the authenticated user's password."""
    from .security import hash_password, verify_password
    current=str(payload.get('currentPassword') or '')
    new_pw=str(payload.get('newPassword') or '')
    if not current or not verify_password(current, user.password_hash):
        raise HTTPException(400,'Current password is incorrect.')
    if len(new_pw)<8 or len(new_pw)>200:
        raise HTTPException(400,'Use a new password of at least 8 characters.')
    user.password_hash=hash_password(new_pw)
    audit(db,user.username,'account.password_change',user.id)
    return {'ok':True}

@router.post('/account/avatar')
def upload_avatar(payload:dict,user=Depends(require_user),db=Depends(get_db)):
    """Save a base64-encoded profile image for the authenticated user."""
    import base64
    from .config import get_settings
    from .routes import _user_payload
    raw_b64=str(payload.get('imageBase64') or '').strip()
    if ',' in raw_b64:
        raw_b64=raw_b64.split(',',1)[1]
    if not raw_b64:
        raise HTTPException(400,'No image data provided.')
    try:
        data=base64.b64decode(raw_b64, validate=True)
    except Exception as error:
        raise HTTPException(400,'Invalid image encoding.') from error
    if not data or len(data)>3*1024*1024:
        raise HTTPException(400,'Profile picture must be under 3 MB.')
    target_dir=get_settings().artwork_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    path=target_dir / f'avatar_{user.id}.jpg'
    path.write_bytes(data)
    user.avatar_url=f'/api/account/avatar/{user.id}?v={int(time.time())}'
    audit(db,user.username,'account.avatar_update',user.id)
    return {'user':_user_payload(user,db)}

@router.get('/account/avatar/{user_id}')
def get_avatar(user_id:str,user=Depends(require_user)):
    """Serve a user's uploaded profile avatar."""
    from fastapi.responses import FileResponse
    from .config import get_settings
    if len(user_id)!=32 or any(ch not in '0123456789abcdef' for ch in user_id):
        raise HTTPException(404,'Avatar not found.')
    path=get_settings().artwork_dir / f'avatar_{user_id}.jpg'
    if not path.is_file():
        raise HTTPException(404,'Avatar not found.')
    return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control':'private, no-store'})

@admin_router.get('/subscribers')
def subscribers(q:str=Query('',max_length=200),status:str='',sort:str='registered',direction:str='desc',offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=100),db=Depends(get_db)):
    """Handle the `subscribers` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    expression=service.status_expression()
    order={'username':User.username,'email':User.email,'registered':User.created_at,'status':expression,'expires':Subscription.expires_at,'last_active':User.last_activity}.get(sort)
    if order is None or direction not in ('asc','desc'): raise HTTPException(400,'Invalid sorting option.')
    if status and status not in ('inactive','pending','active','rejected','revoked','expired'): raise HTTPException(400,'Invalid subscription status.')
    query=select(User,Subscription).outerjoin(Subscription,Subscription.user_id==User.id).where(User.role=='user')
    counts={state:n for state,n in db.execute(select(expression,func.count()).select_from(User).outerjoin(Subscription,Subscription.user_id==User.id).where(User.role=='user').group_by(expression))}
    if q: query=query.where(or_(User.username.ilike('%'+q+'%'),User.email.ilike('%'+q+'%')))
    if status: query=query.where(expression==status)
    total=db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows=db.execute(query.order_by(order.asc() if direction=='asc' else order.desc(),User.id).offset(offset).limit(limit)).all()
    return {'items':[service.admin_payload(u,s) for u,s in rows],'total':total,'offset':offset,'limit':limit,
            'counts':{'total_users':sum(counts.values()),**{s:counts.get(s,0) for s in ('active','pending','inactive','rejected','revoked','expired')}}}

@admin_router.get('/subscribers/{user_id}')
def subscriber(user_id:str,db=Depends(get_db)):
    """Handle the `subscriber` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    user=db.get(User,user_id)
    if not user or user.role!='user': raise HTTPException(404,'Regular account not found.')
    return service.admin_payload(user,db.get(Subscription,user_id))

@admin_router.get('/subscribers/{user_id}/history')
def subscriber_history(user_id:str,offset:int=Query(0,ge=0),limit:int=Query(30,ge=1,le=100),db=Depends(get_db)):
    """Handle the `subscriber history` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    user=db.get(User,user_id)
    if not user or user.role!='user': raise HTTPException(404,'Regular account not found.')
    return history(db,user_id,offset,limit,private=True)

@admin_router.post('/subscribers/bulk-grant')
def bulk_grant(payload:dict,actor=Depends(require_admin),db=Depends(get_db)):
    """Handle the `bulk grant` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return bulk(db,actor,'grant',payload)

@admin_router.post('/subscribers/bulk-revoke')
def bulk_revoke(payload:dict,actor=Depends(require_admin),db=Depends(get_db)):
    """Handle the `bulk revoke` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return bulk(db,actor,'revoke',payload)

def bulk(db,actor,action,payload):
    """Handle the `bulk` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if payload.get('confirm')!='CONFIRM': raise HTTPException(400,'Bulk modification requires confirmation.')
    ids=payload.get('user_ids')
    if not isinstance(ids,list) or not 1<=len(ids)<=100 or not all(isinstance(i,str) for i in ids) or len(set(ids))!=len(ids):
        raise HTTPException(400,'Select 1–100 distinct account IDs.')
    if set(payload)-{'user_ids','confirm','duration_days','expires_at','admin_note','expected_versions'}: raise HTTPException(400,'Unknown bulk subscription field.')
    versions=payload.get('expected_versions',{})
    if not isinstance(versions,dict) or set(versions)-set(ids): raise HTTPException(400,'Invalid membership versions.')
    service.lock(db)
    changes={k:v for k,v in payload.items() if k in ('duration_days','expires_at','admin_note')}
    for user_id in ids:
        item={**changes}
        if user_id in versions: item['expected_version']=versions[user_id]
        service.transition(db,actor,user_id,action,item)
    return {'ok':True,'updated':len(ids)}

@admin_router.post('/subscribers/{user_id}/{action}')
def action(user_id:str,action:str,payload:dict=Body(default_factory=dict),actor=Depends(require_admin),db=Depends(get_db)):
    """Handle the `action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if action not in ('grant','approve','reject','revoke','restore','extend'): raise HTTPException(404,'Unknown subscription action.')
    row=service.transition(db,actor,user_id,action,payload)
    return service.admin_payload(db.get(User,user_id),row)

@admin_router.patch('/subscribers/{user_id}')
def update(user_id:str,payload:dict,actor=Depends(require_admin),db=Depends(get_db)):
    """Handle the `update` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row=service.transition(db,actor,user_id,'update',payload)
    return service.admin_payload(db.get(User,user_id),row)

@admin_router.get('/subscription-requests')
def requests(status:str='pending',offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=100),db=Depends(get_db)):
    """Handle the `requests` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if status not in ('pending','approved','rejected','fulfilled','all'): raise HTTPException(400,'Invalid request state.')
    query=select(SubscriptionRequest,User).join(User,User.id==SubscriptionRequest.user_id).where(User.role=='user')
    if status!='all': query=query.where(SubscriptionRequest.status==status)
    total=db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows=db.execute(query.order_by(SubscriptionRequest.submitted_at.desc()).offset(offset).limit(limit))
    return {'items':[{**{c.name:getattr(r,c.name) for c in SubscriptionRequest.__table__.columns},'username':u.username,'email':u.email,'avatar_url':u.avatar_url} for r,u in rows], 'total':total}

@admin_router.get('/subscription-settings')
def settings(db=Depends(get_db)):
    """Handle the `settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from dataclasses import asdict
    keys=[k for k,s in SPECS.items() if s.group=='Subscription Settings']+['registration_enabled']
    return {'settings':[{**asdict(SPECS[k]),'key':k,'type':type(SPECS[k].default).__name__,'value':value(db,k)} for k in keys]}

@admin_router.patch('/subscription-settings')
def settings_update(payload:dict,actor=Depends(require_admin),db=Depends(get_db)):
    """Handle the `settings update` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    allowed={k for k,s in SPECS.items() if s.group=='Subscription Settings'}|{'registration_enabled'}
    if set(payload)-allowed: raise HTTPException(400,'Unknown subscription setting.')
    service.lock(db); set_values(db,payload,actor.username)
    return {'ok':True}

def enrich_notification(db,item):
    """Handle the `enrich notification` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    user=db.get(User,item.get('user_id')) if item.get('user_id') else None
    req=db.get(SubscriptionRequest,item.get('request_id')) if item.get('request_id') else None
    item['request_actionable']=bool(req and req.status=='pending' and user and user.role=='user')
    item['approval_actionable']=bool(str(item.get('key') or '').startswith('user.approval.') and user and user.account_status=='pending')
    if user:
        item['username']=user.username; item['email']=user.email; item['avatar_url']=user.avatar_url
        item['account_status']=user.account_status
    if req: item['request_submitted_at']=req.submitted_at
    return item

@admin_router.get('/notifications/summary')
def summary(db=Depends(get_db)):
    """Handle the `summary` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    pending_users = db.scalar(select(func.count()).select_from(User).where(User.account_status=='pending')) or 0
    pending_requests = db.scalar(select(func.count()).select_from(SubscriptionRequest).join(User,User.id==SubscriptionRequest.user_id).where(SubscriptionRequest.status=='pending',User.role=='user')) or 0
    return {'unread':db.scalar(select(func.count()).select_from(Alert).where(Alert.state=='unread')) or 0,
            'pending_users':pending_users,
            'pending_requests':pending_requests}

@admin_router.patch('/notifications/{notification_id}/read')
def read_admin_notice(notification_id:str,db=Depends(get_db)):
    """Handle the `read admin notice` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    row=db.get(Alert,notification_id)
    if not row: raise HTTPException(404,'Notification not found.')
    if row.state!='resolved': row.state='read'
    return {'ok':True}
