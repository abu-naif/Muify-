"""Serial, bounded container checks outside API request threads."""
import json
import shutil
import subprocess
import time
from sqlalchemy import select
from .admin_models import StorageScan
from .admin_settings import audit
from .db import session_scope
from .models import Track

def run_scan(key,stop):
    """Implement `run scan` for audio and artwork storage reconciliation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    from .library import music_path
    from . import admin_ops
    ffprobe=shutil.which('ffprobe')
    errors=[]
    with session_scope() as db:
        scan=db.get(StorageScan,key)
        if not scan: return
        tracks=[(r.id,r.title,r.file_name) for r in db.scalars(select(Track).where(Track.status=='ready'))]
        scan.status='running'; scan.total=len(tracks)
    for index,(track_id,title,filename) in enumerate(tracks):
        if stop.is_set(): return
        while admin_ops.resource_paused and not stop.is_set(): stop.wait(5)
        if stop.is_set(): return
        try:
            path=music_path(filename)
            if not path.is_file():
                errors.append({'id':track_id,'title':title,'issue':'Missing file'})
            elif path.stat().st_size==0:
                errors.append({'id':track_id,'title':title,'issue':'Empty file'})
            elif ffprobe:
                result=subprocess.run([ffprobe,'-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration','-of','json','-i',str(path)],capture_output=True,timeout=10)
                if result.returncode or not json.loads(result.stdout or '{}').get('format',{}).get('duration'):
                    errors.append({'id':track_id,'title':title,'issue':'Invalid audio container or unknown duration'})
        except (OSError,ValueError,subprocess.TimeoutExpired):
            errors.append({'id':track_id,'title':title,'issue':'Unreadable audio container'})
        with session_scope() as db:
            scan=db.get(StorageScan,key)
            scan.checked=index+1
            scan.output=json.dumps(errors[:1000])
        stop.wait(.1)
    with session_scope() as db:
        scan=db.get(StorageScan,key)
        scan.status='ready' if ffprobe else 'partial'
        scan.finished_at=time.time()
        scan.output=json.dumps(errors[:1000])
        audit(db,'scanner','storage.scan.complete',key, f'{len(errors)} issues. '+('ffprobe available' if ffprobe else 'ffprobe unavailable; only missing/empty checks performed'))

def scan_loop(stop):
    """Implement `scan loop` for audio and artwork storage reconciliation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    with session_scope() as db:
        db.query(StorageScan).filter(StorageScan.status=='running').update({'status':'queued','checked':0})
    while not stop.is_set():
        with session_scope() as db:
            row=db.scalar(select(StorageScan).where(StorageScan.status=='queued').order_by(StorageScan.created_at).limit(1))
            key=row.id if row else None
        if key:
            try: run_scan(key,stop)
            except Exception:
                import logging
                logging.getLogger('muify.scan').exception('storage scan failed')
                with session_scope() as db:
                    row=db.get(StorageScan,key); row.status='failed'; row.finished_at=time.time()
        stop.wait(5)
