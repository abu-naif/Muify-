"""All administrative routes are protected centrally and documented by FastAPI."""
from dataclasses import asdict
from datetime import datetime, timezone
import hashlib
import json
import secrets
import time
import uuid
from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select, text
from .db import get_db
from .models import (Favourite, Follow, History, Job, LibraryItem, ListenEvent, ListenerStat, Playlist, PlaylistTrack,
                     PushSubscription, RecommendationCache, RecommendationState, SearchCache, Session as SessionRow,
                     SongTransition, Track, User, UserSetting)
from .admin_models import Alert, AuditEvent, Backup, Invitation, MetricSample, StreamLease, UsageDay
from .admin_auth import require_admin, superadmin
from .admin_limits import lock
from .admin_settings import SPECS, audit, set_values, value
from .admin_ops import (backup_path, cleanup_temporary, digest_file, dir_size, health,
                        queue_backup, verify_backup)
from .config import get_settings
from .security import hash_password, normalize_username, allowed_image_url

router = APIRouter(prefix='/api/admin', tags=['administration'], dependencies=[Depends(require_admin)])

def row_dict(row, exclude=()):
    """Handle the `row dict` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {col.name: getattr(row,col.name) for col in row.__table__.columns if col.name not in exclude}

def page(db, model, query=None, offset=0, limit=50):
    """Handle the `page` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query = query if query is not None else select(model)
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    return {'items':[row_dict(row) for row in db.scalars(query.offset(offset).limit(limit))], 'total':total, 'offset':offset, 'limit':limit}

@router.get('/settings')
def settings(db=Depends(get_db)):
    """Handle the `settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'settings':[{**asdict(spec), 'key':key, 'value':value(db,key), 'type':type(spec.default).__name__} for key,spec in SPECS.items()],
            'diagnostics': ['Audio player persists across navigation.', 'HTTP Range streaming uses file responses.',
                'Stored audio is served at its stored quality; bitrate applies to future MP3 imports.',
                'Playback leases count distinct songs per account, not individual browser tabs.',
                'Stream byte quotas reserve response ranges; interrupted responses may overcount.',
                'Pause queue prevents new jobs; an active conversion may finish.']}

@router.patch('/settings')
def update_settings(payload: dict, user=Depends(require_admin), db=Depends(get_db)):
    """Handle the `update settings` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user)
    lock(db)
    set_values(db, payload, user.username)
    return {'ok':True}

@router.get('/overview')
def overview(db=Depends(get_db)):
    """Handle the `overview` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    now = time.time()
    today = datetime.now(timezone.utc).replace(hour=0,minute=0,second=0,microsecond=0)
    count = lambda model, *criteria: db.scalar(select(func.count()).select_from(model).where(*criteria)) or 0
    stats = {'songs':count(Track), 'artists':db.scalar(select(func.count(func.distinct(Track.artist))).where(Track.artist!='')) or 0,
             'albums':db.scalar(select(func.count(func.distinct(Track.album))).where(Track.album!='')) or 0,
             'playlists':count(Playlist), 'users':count(User),
             'pendingUsers':count(User,User.account_status=='pending'),
             'dailyActiveUsers':db.scalar(select(func.count(func.distinct(History.user_id))).where(History.played_at>=today.timestamp())) or 0,
             'activeListeners':db.scalar(select(func.count(func.distinct(StreamLease.user_id))).where(StreamLease.touched_at>now-value(db,'stream_timeout'))) or 0,
             'streamSessions':count(StreamLease,StreamLease.touched_at>now-value(db,'stream_timeout')),
             'streamsToday':count(History,History.played_at>=today.timestamp()),
             'streamsMonth':count(History,History.played_at>=today.replace(day=1).timestamp()),
             'downloadJobs':count(Job), 'pendingDownloads':count(Job,Job.status=='queued'),
             'failedDownloads':count(Job,Job.status=='failed'),
             'activeDownloads':count(Job,Job.status=='downloading'), 'activeConversions':count(Job,Job.status=='processing'),
             'musicBytes':dir_size(get_settings().music_dir), 'temporaryBytes':dir_size(get_settings().temp_dir),
             'cacheBytes':db.scalar(select(func.sum(func.length(SearchCache.payload)))) or 0,
             'backend':'running', 'database':'ok' if db.execute(text('SELECT 1')).scalar()==1 else 'error'}
    from .worker_health import status as worker_status
    stats['worker'] = worker_status(db)['state']
    return {'stats':stats,'health':health(), 'announcement':value(db,'announcement')}

@router.get('/analytics')
def analytics(days: int=Query(30,ge=1,le=366), start: float | None=None, end: float | None=None, db=Depends(get_db)):
    """Handle the `analytics` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    end = end if end is not None else time.time()
    start = start if start is not None else end-days*86400
    if start>end or end-start>366*86400:
        raise HTTPException(400,'Date range must be ordered and at most 366 days.')
    criteria = (History.played_at>=start, History.played_at<=end)
    day = func.strftime('%Y-%m-%d', History.played_at, 'unixepoch')
    daily = db.execute(select(day,func.count(),func.count(func.distinct(History.user_id)),func.sum(History.listened_seconds)).where(*criteria).group_by(day).order_by(day)).all()
    ranked = lambda field: [{'name':name,'plays':count} for name,count in db.execute(select(field,func.count()).select_from(History).join(Track,Track.id==History.track_id).where(*criteria).group_by(field).order_by(func.count().desc()).limit(10))]
    hours = db.execute(select(func.strftime('%H',History.played_at,'unixepoch'),func.count()).where(*criteria).group_by(func.strftime('%H',History.played_at,'unixepoch'))).all()
    jobs = db.execute(select(Job.status,func.count()).where(Job.created_at>=start,Job.created_at<=end).group_by(Job.status)).all()
    from sqlalchemy import Integer
    bucket = max(60, (end-start)/200)
    sample_ids = select(func.max(MetricSample.id)).where(MetricSample.timestamp>=start,MetricSample.timestamp<=end).group_by(func.cast(MetricSample.timestamp/bucket, Integer))
    samples = list(db.scalars(select(MetricSample).where(MetricSample.id.in_(sample_ids)).order_by(MetricSample.timestamp)))
    # Downsample chart output to <= 200 points, while retaining aggregates in SQL.
    stride = max(1,(len(samples)+199)//200)
    storage = [{'timestamp':r.timestamp,**json.loads(r.payload)} for r in samples[::stride]]
    start_day = datetime.fromtimestamp(start,timezone.utc).strftime('%Y-%m-%d')
    end_day = datetime.fromtimestamp(end,timezone.utc).strftime('%Y-%m-%d')
    bandwidth = [{'day':day,'bytes':count} for day,count in db.execute(select(UsageDay.day,func.sum(UsageDay.bytes_sent)).where(UsageDay.day>=start_day,UsageDay.day<=end_day).group_by(UsageDay.day).order_by(UsageDay.day))]
    return {'daily':[{'day':d,'streams':n,'users':u,'seconds':sec or 0} for d,n,u,sec in daily],
            'songs':ranked(Track.title),'artists':ranked(Track.artist),'albums':ranked(Track.album),
            'hours':[{'hour':h,'streams':n} for h,n in hours], 'jobs':dict(jobs),'storage':storage,'bandwidth':bandwidth,
            'totalStreams':db.scalar(select(func.count()).select_from(History).where(*criteria)) or 0,
            'uniqueListeners':db.scalar(select(func.count(func.distinct(History.user_id))).where(*criteria)) or 0}

@router.get('/tracks')
def tracks(q: str=Query('',max_length=200), status: str='', offset: int=Query(0,ge=0), limit: int=Query(50,ge=1,le=200), db=Depends(get_db)):
    """Handle the `tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query = select(Track)
    if q:
        query = query.where(or_(*(field.ilike('%'+q+'%') for field in (Track.title,Track.artist,Track.album,Track.genre))))
    if status:
        query = query.where(Track.status==status)
    result = page(db,Track,query.order_by(Track.created_at.desc()),offset,limit)
    ids = [r['id'] for r in result['items']]
    plays = dict(db.execute(select(History.track_id,func.count()).where(History.track_id.in_(ids)).group_by(History.track_id)).all())
    for item in result['items']:
        item['plays'] = plays.get(item['id'],0)
        item['source_url'] = 'https://www.youtube.com/watch?v='+item['video_id']
        item['format'] = item['mime']
        item['estimated_bitrate'] = round(item['size']*8/item['duration']/1000) if item['duration'] else None
        item['artwork_url'] = '/api/artwork/'+item['id'] if item['artwork_path'] else allowed_image_url(item['thumbnail_url']) or None
    return result

@router.patch('/tracks/{track_id}')
def edit_track(track_id: str, payload: dict, user=Depends(require_admin), db=Depends(get_db)):
    """Handle the `edit track` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    lock(db)
    track = db.get(Track,track_id)
    if not track: raise HTTPException(404,'Song not found.')
    allowed = {'title','artist','album','genre','hidden','featured','thumbnail_url'}
    if not payload or set(payload)-allowed: raise HTTPException(400,'Unknown metadata field.')
    for key,val in payload.items():
        if key in ('hidden','featured'):
            if type(val) is not bool: raise HTTPException(400,'Expected boolean.')
            setattr(track,key,int(val))
        else:
            if not isinstance(val,str) or len(val)>500: raise HTTPException(400,'Metadata must be text up to 500 characters.')
            if key=='thumbnail_url' and val and not allowed_image_url(val): raise HTTPException(400,'Artwork must use an approved HTTPS image host.')
            if key=='title' and not val.strip(): raise HTTPException(400,'Title is required.')
            setattr(track,key,val.strip())
            if key=='thumbnail_url': track.artwork_path=''
    audit(db,user.username,'song.metadata',track_id,','.join(payload))
    return {'ok':True}

@router.post('/tracks/delete')
def delete_tracks(payload: dict, user=Depends(require_admin), db=Depends(get_db)):
    """Handle the `delete tracks` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import music_path
    if payload.get('confirm') != 'DELETE': raise HTTPException(400,'Deletion confirmation required.')
    ids = payload.get('ids')
    if not isinstance(ids,list) or not 1<=len(ids)<=100 or not all(isinstance(x,str) for x in ids): raise HTTPException(400,'Select 1–100 songs.')
    lock(db)
    tracks = list(db.scalars(select(Track).where(Track.id.in_(ids))))
    if db.scalar(select(Job.id).where(Job.track_id.in_(ids),Job.status.in_(('downloading','processing'))).limit(1)):
        raise HTTPException(409,'Cancel active downloads and wait for their worker to stop before deleting.')
    # Stage files on their own filesystem. Roll back file moves if the DB transaction fails.
    moved = []
    try:
        for track in tracks:
            for base,name,field in ((get_settings().music_dir,track.file_name,Track.file_name),(get_settings().artwork_dir,track.artwork_path,Track.artwork_path)):
                from .security import safe_file_name
                shared = db.scalar(select(Track.id).where(field==name, Track.id.not_in(ids)).limit(1)) if name else None
                if name and safe_file_name(name) and not shared:
                    source = base/name
                    if source.is_file() and not source.is_symlink():
                        target = base/('.delete-'+track.id+'-'+name)
                        if target.exists(): raise HTTPException(409,'Unfinished file deletion detected. Restart the service to recover it.')
                        source.rename(target); moved.append((source,target))
            for model in (LibraryItem,Favourite,PlaylistTrack,History,Job):
                db.query(model).filter(model.track_id==track.id).delete()
            db.query(StreamLease).filter(StreamLease.track_id==track.id).delete()
            audit(db,user.username,'song.delete',track.id,track.title)
            db.delete(track)
        db.commit()
    except Exception:
        db.rollback()
        for source,target in moved:
            if target.exists(): target.rename(source)
        raise
    for _,target in moved: target.unlink(missing_ok=True)
    return {'deleted':len(tracks)}

@router.post('/imports')
def imports(payload: dict, user=Depends(require_admin), db=Depends(get_db)):
    """Handle the `imports` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import enqueue, job_dict
    urls = payload.get('urls')
    if not isinstance(urls,list) or not 1<=len(urls)<=50 or not all(isinstance(x,str) and len(x)<=2000 for x in urls): raise HTTPException(400,'Supply 1–50 YouTube video URLs.')
    lock(db)
    jobs = []
    for url in urls:
        track,job,created = enqueue(db,user,{'url':url})
        jobs.append({'trackId':track.id,'job':job_dict(job) if job else None,'created':created})
    return {'items':jobs}

@router.get('/jobs')
def jobs(status: str='', offset: int=Query(0,ge=0), limit: int=Query(50,ge=1,le=200), db=Depends(get_db)):
    """Handle the `jobs` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query = select(Job)
    if status: query = query.where(Job.status==status)
    return page(db,Job,query.order_by(Job.created_at.desc()),offset,limit)

@router.post('/jobs/{job_id}/{action}')
def job_action(job_id: str, action: str, user=Depends(require_admin), db=Depends(get_db)):
    """Handle the `job action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    lock(db)
    job = db.get(Job,job_id)
    if not job: raise HTTPException(404,'Download not found.')
    if action=='cancel' and job.status in ('queued','downloading','processing'):
        job.status,job.finished_at,job.error = 'cancelled',time.time(),'Cancelled by administrator'
        track = db.get(Track,job.track_id)
        if track and track.status!='ready': track.status='missing'
    elif action=='retry' and job.status in ('failed','cancelled'):
        from .admin_limits import import_admission
        import_admission(db,user,{})
        job.status,job.progress,job.error,job.attempts = 'queued',0,'',0
        job.started_at=job.finished_at=job.heartbeat_at=None
        track=db.get(Track,job.track_id)
        if track and track.status!='ready': track.status='pending'
    elif action=='prioritize' and job.status=='queued':
        job.priority = (db.scalar(select(func.max(Job.priority)).where(Job.status=='queued')) or 0)+1
    else: raise HTTPException(409,'Action is not available for this job state.')
    if action == 'retry': audit(db,user.username,'song.import',job.track_id,'Retry')
    audit(db,user.username,'job.'+action,job.id)
    return {'ok':True}

@router.get('/users')
def users(q: str=Query('',max_length=100), status: str=Query('',max_length=24), offset: int=Query(0,ge=0), limit: int=Query(50,ge=1,le=200), db=Depends(get_db)):
    """Handle the `users` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query = select(User).where(or_(User.username.ilike('%'+q+'%'),User.display_name.ilike('%'+q+'%'),User.email.ilike('%'+q+'%')))
    if status:
        if status not in ('active','pending','rejected','disabled','suspended','banned'):
            raise HTTPException(400,'Unknown account status filter.')
        query = query.where(User.account_status == status)
    result = page(db,User,query.order_by(User.created_at.desc()),offset,limit)
    for row in result['items']:
        row['two_factor_enabled'] = bool(row.get('totp_secret'))
        for key in ('password_hash','totp_secret','totp_pending','totp_pending_at','totp_last_step'): row.pop(key,None)
    result['pendingCount'] = db.scalar(select(func.count()).select_from(User).where(User.account_status=='pending')) or 0
    return result

@router.post('/users')
def create_user(payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `create user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user); lock(db)
    name=normalize_username(str(payload.get('username') or ''))
    password=payload.get('password')
    if not name or not isinstance(password,str) or not 12<=len(password)<=200: raise HTTPException(400,'Valid username and password of 12–200 characters required.')
    if db.scalar(select(User.id).where(User.username==name)): raise HTTPException(409,'Username already exists.')
    maximum=value(db,'max_users')
    if maximum and db.scalar(select(func.count()).select_from(User))>=maximum: raise HTTPException(409,'User limit reached.')
    row=User(id=uuid.uuid4().hex,username=name,display_name=name,password_hash=hash_password(password),created_at=time.time())
    db.add(row); db.flush()
    from .subscriptions import ensure
    ensure(db,row.id)
    audit(db,user.username,'user.create',row.id)
    return {'id':row.id}

@router.patch('/users/{user_id}')
def edit_user(user_id: str,payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `edit user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user); lock(db)
    row=db.get(User,user_id)
    if not row: raise HTTPException(404,'Account not found.')
    if set(payload)-{'role','account_status','suspended_until','quotas'}: raise HTTPException(400,'Unknown account field.')
    if 'role' in payload and payload['role'] not in ('user','admin'): raise HTTPException(400,'Unknown role.')
    if 'account_status' in payload and payload['account_status'] not in ('active','pending','rejected','disabled','suspended','banned'): raise HTTPException(400,'Unknown account status.')
    if row.role in ('admin','superadmin') and (payload.get('role',row.role) not in ('admin','superadmin') or payload.get('account_status',row.account_status)!='active'):
        others=db.scalar(select(func.count()).select_from(User).where(User.role.in_(('admin','superadmin')),User.account_status=='active',User.id!=row.id))
        if not others: raise HTTPException(409,'Cannot disable or demote the last active administrator.')
    previous_status = row.account_status
    if 'suspended_until' in payload:
        v=payload['suspended_until']
        if type(v) not in (int,float) or not 0<=v<=time.time()+10*365*86400: raise HTTPException(400,'Invalid suspension expiry.')
        row.suspended_until=v
    if 'quotas' in payload:
        quotas=payload['quotas']
        allowed={'daily_imports','daily_stream_bytes','monthly_stream_bytes','streams_per_user','max_playlists','max_playlist_songs','max_favourites'}
        if not isinstance(quotas,dict) or set(quotas)-allowed or any(type(v) is not int or not 0<=v<=10**15 or (k=='streams_per_user' and v<1) for k,v in quotas.items()): raise HTTPException(400,'Invalid individual quotas.')
        row.quotas=json.dumps(quotas)
    for key in ('role','account_status'):
        if key in payload: setattr(row,key,payload[key])
    approving_pending = (
        previous_status in ('pending', 'rejected')
        and payload.get('account_status') == 'active'
        and 'role' not in payload
    )
    if payload.get('account_status') in ('active', 'rejected'):
        db.query(Alert).filter(Alert.key=='user.approval.'+row.id).update({'state':'resolved'}, synchronize_session=False)
    if ('role' in payload or 'account_status' in payload) and not approving_pending:
        row.audio_revoked_at = time.time()
        db.query(SessionRow).filter(SessionRow.user_id==row.id).delete()
        db.query(StreamLease).filter(StreamLease.user_id==row.id).delete()
    audit(db,user.username,'user.update',user_id,','.join(payload))
    return {'ok':True}

@router.post('/users/{user_id}/approve')
def approve_user(user_id: str, user=Depends(require_admin), db=Depends(get_db)):
    """Approve a pending or rejected user account so they can access Reso immediately."""
    superadmin(user); lock(db)
    row = db.get(User, user_id)
    if not row: raise HTTPException(404, 'Account not found.')
    row.account_status = 'active'
    db.query(Alert).filter(Alert.key == 'user.approval.' + row.id).update({'state': 'resolved'}, synchronize_session=False)
    audit(db, user.username, 'user.approve', row.id, row.username)
    return {'ok': True, 'account_status': row.account_status}

@router.post('/users/{user_id}/reject')
def reject_user(user_id: str, user=Depends(require_admin), db=Depends(get_db)):
    """Reject a pending user registration and keep music access blocked."""
    superadmin(user); lock(db)
    row = db.get(User, user_id)
    if not row: raise HTTPException(404, 'Account not found.')
    if row.role in ('admin', 'superadmin'):
        raise HTTPException(409, 'Administrator accounts cannot be rejected.')
    row.account_status = 'rejected'
    row.audio_revoked_at = time.time()
    db.query(StreamLease).filter(StreamLease.user_id == row.id).delete()
    db.query(Alert).filter(Alert.key == 'user.approval.' + row.id).update({'state': 'resolved'}, synchronize_session=False)
    audit(db, user.username, 'user.reject', row.id, row.username)
    return {'ok': True, 'account_status': row.account_status}

@router.delete('/users/{user_id}')
def delete_user(user_id: str,confirm: str='',user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `delete user` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user); lock(db)
    row=db.get(User,user_id)
    if not row: raise HTTPException(404,'Account not found.')
    if confirm!=row.username: raise HTTPException(400,'Confirm deletion with the account username.')
    if row.role in ('admin','superadmin') and not db.scalar(select(func.count()).select_from(User).where(User.role.in_(('admin','superadmin')),User.account_status=='active',User.id!=row.id)): raise HTTPException(409,'Cannot delete the last administrator.')
    playlists=select(Playlist.id).where(Playlist.user_id==row.id)
    db.query(PlaylistTrack).filter(PlaylistTrack.playlist_id.in_(playlists)).delete(synchronize_session=False)
    db.query(Job).filter(Job.user_id==row.id).update({'user_id':None})
    for model in (Favourite,Follow,History,LibraryItem,ListenEvent,ListenerStat,SongTransition,RecommendationCache,RecommendationState,Playlist,PushSubscription,UserSetting,SessionRow,StreamLease,UsageDay):
        db.query(model).filter(model.user_id==row.id).delete(synchronize_session=False)
    audit(db,user.username,'user.delete',row.id,row.username); db.delete(row)
    return {'ok':True}

@router.get('/users/{user_id}/sessions')
def sessions(user_id: str,db=Depends(get_db)):
    """Handle the `sessions` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    rows=db.scalars(select(SessionRow).where(SessionRow.user_id==user_id,SessionRow.expires_at>time.time()).order_by(SessionRow.created_at.desc()))
    return {'items':[{'id':hashlib.sha256(r.token.encode()).hexdigest(),'created_at':r.created_at,'expires_at':r.expires_at} for r in rows],
            'usage':[row_dict(r) for r in db.scalars(select(UsageDay).where(UsageDay.user_id==user_id).order_by(UsageDay.day.desc()).limit(31))]}

@router.delete('/users/{user_id}/sessions')
def revoke_sessions(user_id: str,session_id: str='',user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `revoke sessions` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user)
    account = db.get(User,user_id)
    if account: account.audio_revoked_at = time.time()
    rows=list(db.scalars(select(SessionRow).where(SessionRow.user_id==user_id)))
    for row in rows:
        if not session_id or hashlib.sha256(row.token.encode()).hexdigest()==session_id: db.delete(row)
    audit(db,user.username,'session.revoke',user_id)
    return {'ok':True}

@router.get('/invitations')
def invitations(db=Depends(get_db)):
    """Handle the `invitations` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return page(db,Invitation,select(Invitation).order_by(Invitation.created_at.desc()))

@router.post('/invitations')
def invite(payload: dict | None = Body(default=None), user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `invite` endpoint. Supports either an admin-supplied custom code or an auto-generated code."""
    superadmin(user)
    body = payload if isinstance(payload, dict) else {}
    custom = str(body.get('code') or '').strip()
    if custom:
        if not 4 <= len(custom) <= 64 or any(ch.isspace() for ch in custom):
            raise HTTPException(400, 'Invitation code must be 4–64 characters with no spaces.')
        code = custom
    else:
        code = secrets.token_urlsafe(24)
    days_raw = body.get('days', 7)
    try:
        days = int(days_raw)
    except (ValueError, TypeError):
        raise HTTPException(400, 'Expiry days must be a number between 1 and 365.')
    if not 1 <= days <= 365:
        raise HTTPException(400, 'Expiry days must be between 1 and 365.')
    digest = hashlib.sha256(code.encode()).hexdigest()
    if db.get(Invitation, digest):
        raise HTTPException(409, 'That invitation code already exists.')
    now = time.time()
    row = Invitation(digest=digest, created_at=now, expires_at=now + days * 86400)
    db.add(row); audit(db,user.username,'invitation.create',row.digest)
    return {'code':code,'expires_at':row.expires_at}

@router.delete('/invitations/{digest}')
def revoke_invite(digest: str,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `revoke invite` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user)
    row=db.get(Invitation,digest)
    if not row: raise HTTPException(404,'Invitation not found.')
    row.revoked=1; audit(db,user.username,'invitation.revoke',digest)
    return {'ok':True}

@router.get('/catalog')
def catalog(db=Depends(get_db)):
    """Handle the `catalog` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    def groups(field):
        """Handle the `groups` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        return [{'name':name,'songs':n} for name,n in db.execute(select(field,func.count()).where(field!='').group_by(field).order_by(field).limit(1000))]
    return {'artists':groups(Track.artist),'albums':groups(Track.album)}

@router.post('/catalog/rename')
def rename_catalog(payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `rename catalog` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    kind=payload.get('kind'); old=payload.get('old'); new=payload.get('name')
    if kind not in ('artist','album') or not isinstance(old,str) or not isinstance(new,str) or not 1<=len(new.strip())<=300: raise HTTPException(400,'Supply artist or album and a valid name.')
    column=getattr(Track,kind)
    count=db.query(Track).filter(column==old).update({kind:new.strip()})
    audit(db,user.username,'catalog.rename',kind,old+' → '+new.strip())
    return {'updated':count}

@router.get('/playlists')
def playlists(offset: int=Query(0,ge=0),db=Depends(get_db)):
    """Handle the `playlists` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return page(db,Playlist,select(Playlist).order_by(Playlist.created_at.desc()),offset)

@router.delete('/playlists/{playlist_id}')
def remove_playlist(playlist_id: str,confirm: str='',user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `remove playlist` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if confirm!='DELETE': raise HTTPException(400,'Deletion confirmation required.')
    row=db.get(Playlist,playlist_id)
    if not row: raise HTTPException(404,'Playlist not found.')
    db.query(PlaylistTrack).filter(PlaylistTrack.playlist_id==row.id).delete()
    db.delete(row); audit(db,user.username,'playlist.delete',playlist_id)
    return {'ok':True}

@router.get('/logs')
def logs(q: str=Query('',max_length=200),result: str='',offset: int=Query(0,ge=0),db=Depends(get_db)):
    """Handle the `logs` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    query=select(AuditEvent).where(or_(AuditEvent.actor.ilike('%'+q+'%'),AuditEvent.action.ilike('%'+q+'%'),AuditEvent.resource.ilike('%'+q+'%')))
    if result: query=query.where(AuditEvent.result==result)
    return page(db,AuditEvent,query.order_by(AuditEvent.timestamp.desc()),offset)

@router.get('/notifications')
def notifications(offset: int=Query(0,ge=0),db=Depends(get_db)):
    """Handle the `notifications` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .subscription_api import enrich_notification
    result=page(db,Alert,select(Alert).order_by(Alert.timestamp.desc()),offset)
    result['items']=[enrich_notification(db,item) for item in result['items']]
    return result

@router.patch('/notifications/{alert_id}')
def notification(alert_id: str,payload: dict,db=Depends(get_db)):
    """Handle the `notification` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    state=payload.get('state')
    if state not in ('read','resolved'): raise HTTPException(400,'Invalid alert state.')
    row=db.get(Alert,alert_id)
    if not row: raise HTTPException(404,'Alert not found.')
    row.state=state
    return {'ok':True}

@router.get('/storage')
def storage(db=Depends(get_db)):
    """Handle the `storage` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    settings=get_settings()
    known=set(db.scalars(select(Track.file_name).where(Track.file_name!='')))
    missing=[{'id':r.id,'title':r.title} for r in db.scalars(select(Track).where(Track.status=='ready')) if not r.file_name or not (settings.music_dir/r.file_name).is_file()]
    orphans=[{'name':p.name,'bytes':p.stat().st_size} for p in settings.music_dir.iterdir() if p.is_file() and not p.is_symlink() and p.name not in known and not p.name.startswith('.')]
    duplicates=[{'title':title,'artist':artist,'count':n} for title,artist,n in db.execute(select(Track.title,Track.artist,func.count()).group_by(func.lower(Track.title),func.lower(Track.artist)).having(func.count()>1).limit(200))]
    return {'musicBytes':dir_size(settings.music_dir),'temporaryBytes':dir_size(settings.temp_dir),'artworkBytes':dir_size(settings.artwork_dir),'missing':missing[:500],'orphans':orphans[:500],'duplicates':duplicates,
            'note':'Duplicate candidates use title and artist. Orphan files are never deleted automatically.'}

@router.post('/storage/{action}')
def storage_action(action: str,payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `storage action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if payload.get('confirm')!='CONFIRM': raise HTTPException(400,'Confirmation required.')
    if action=='integrity':
        result=[r[0] for r in db.execute(text('PRAGMA integrity_check')).all()]
    elif action=='optimize':
        db.execute(text('PRAGMA optimize')); result='Database query planner optimized.'
    elif action=='cleanup-temporary': result=cleanup_temporary(db)
    elif action=='cleanup-cache':
        result=db.query(SearchCache).filter(SearchCache.fetched_at<time.time()-value(db,'metadata_cache_seconds')).delete()
    else: raise HTTPException(404,'Unknown maintenance action.')
    audit(db,user.username,'storage.'+action)
    return {'result':result}

@router.get('/backups')
def backups(db=Depends(get_db)):
    """Handle the `backups` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return page(db,Backup,select(Backup).order_by(Backup.created_at.desc()))

@router.post('/backups')
def backup(user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user); lock(db)
    return row_dict(queue_backup(db,user.username))

@router.get('/backups/{backup_id}/download')
def download_backup(backup_id: str,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `download backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user)
    row=db.get(Backup,backup_id)
    if not row or row.status!='ready': raise HTTPException(404,'Backup not ready.')
    path=backup_path(row.id)
    if not path.is_file(): raise HTTPException(404,'Backup file missing.')
    audit(db,user.username,'backup.download',row.id)
    return FileResponse(path,filename='muify-'+row.id+'.sqlite3',media_type='application/octet-stream',headers={'Cache-Control':'no-store'})

@router.post('/backups/{backup_id}/verify')
def check_backup(backup_id: str,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `check backup` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    superadmin(user)
    row=db.get(Backup,backup_id)
    if not row or row.status!='ready': raise HTTPException(404,'Backup not ready.')
    path=backup_path(row.id)
    good=path.is_file() and digest_file(path)==row.sha256 and verify_backup(path)
    audit(db,user.username,'backup.verify',row.id,result='success' if good else 'failure')
    return {'valid':good}

@router.get('/security/totp')
def totp_status(user=Depends(require_admin)):
    """Handle the `totp status` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return {'enabled':bool(user.totp_secret)}

@router.post('/security/totp/{action}')
def totp_action(action: str,payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `totp action` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .security import verify_password
    from .totp import new_secret,verify
    from urllib.parse import quote
    if not verify_password(str(payload.get('password') or ''),user.password_hash):
        raise HTTPException(403,'Enter your current password.')
    lock(db)
    if action=='setup':
        if user.totp_secret: raise HTTPException(409,'Two-factor authentication is already enabled.')
        user.totp_pending=new_secret(); user.totp_pending_at=time.time()
        return {'secret':user.totp_pending,'uri':f'otpauth://totp/Muify:{quote(user.username)}?secret={user.totp_pending}&issuer=Muify&digits=6&period=30'}
    if action=='enable':
        if not user.totp_pending or user.totp_pending_at < time.time()-600: raise HTTPException(400,'Enrollment expired. Start again.')
        step=verify(user.totp_pending,payload.get('code'))
        if step is None: raise HTTPException(400,'Invalid authenticator code.')
        user.totp_secret=user.totp_pending; user.totp_pending=''; user.totp_pending_at=0; user.totp_last_step=step
    elif action=='disable':
        if not user.totp_secret or verify(user.totp_secret,payload.get('code'),user.totp_last_step) is None: raise HTTPException(400,'Invalid authenticator code.')
        user.totp_secret=user.totp_pending=''; user.totp_last_step=-1
    else: raise HTTPException(404,'Unknown two-factor operation.')
    audit(db,user.username,'security.totp.'+action,user.id)
    return {'ok':True}

@router.post('/tracks/{track_id}/reimport')
def reimport(track_id: str,payload: dict,user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `reimport` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import enqueue
    lock(db)
    track=db.get(Track,track_id)
    if not track: raise HTTPException(404,'Song not found.')
    job=db.scalar(select(Job).where(Job.track_id==track.id))
    if job and job.status in ('queued','downloading','processing'): raise HTTPException(409,'This song already has an active import.')
    track.status='missing'
    db.flush()
    enqueue(db,user,{'videoId':track.video_id,'title':track.title,'artist':track.artist,'album':track.album})
    audit(db,user.username,'song.reimport',track_id)
    return {'ok':True}

@router.get('/storage-scans')
def scans(db=Depends(get_db)):
    """Handle the `scans` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_models import StorageScan
    return page(db,StorageScan,select(StorageScan).order_by(StorageScan.created_at.desc()),limit=10)

@router.post('/storage-scans')
def start_scan(user=Depends(require_admin),db=Depends(get_db)):
    """Handle the `start scan` endpoint. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .admin_models import StorageScan
    lock(db)
    row=db.scalar(select(StorageScan).where(StorageScan.status.in_(('queued','running'))))
    if not row:
        row=StorageScan(id=uuid.uuid4().hex,created_at=time.time()); db.add(row); db.flush()
        audit(db,user.username,'storage.scan.request',row.id)
    return row_dict(row)
