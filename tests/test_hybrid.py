"""Hybrid playback with deterministic upstream Range responses."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from hashlib import sha256
from io import BytesIO
import json
import shutil
import subprocess
import time
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app import hybrid, worker
from backend.app.admin_models import AdminSetting
from backend.app.db import reset_db, session_scope
from backend.app.models import HybridSession, Job
from test_muify import VIDEO, signup


def settings(**values):
    with session_scope() as db:
        for key, val in values.items():
            db.merge(AdminSetting(key=key, value=json.dumps(val)))


def prepare(client, request_id=None, **payload):
    return client.post(f'/api/playback/prepare/{VIDEO}', json={
        'requestId': request_id or str(uuid4()), 'client': 'android', 'hybridVersion': 1,
        'supportedRepresentations': ['m4a/aac', 'webm/opus'], **payload,
    })


def upstream(monkeypatch, body, container, *, changed=False, unsupported=False, on_body=None):
    import yt_dlp

    class FakeYDL:
        def __init__(self, options):
            self.options = options
            self.calls = 0

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def extract_info(self, url, download):
            self.calls += 1
            assert self.calls == 1
            info = {
                'ext': container, 'acodec': 'mp4a.40.2' if container == 'm4a' else 'opus',
                'format_id': 'fixture-itag', 'vcodec': 'none', 'duration': 70,
                'availability': 'public', 'protocol': 'm3u8' if unsupported else 'https',
                'url': f'https://fixture.googlevideo.com/videoplayback?expire={int(time.time() + 5000)}',
            }
            if download:
                self.process_info(info)
            return info

        def process_info(self, info):
            from pathlib import Path
            Path(self.options['outtmpl'].replace('%(ext)s', container)).write_bytes(body)

    class Response(BytesIO):
        status = 206

        def read(self, size=-1):
            if on_body and size == hybrid.BLOCK_SIZE and self.tell() == 0:
                on_body()
            return super().read(size)

    @contextmanager
    def ranged(url, headers):
        start, end = map(int, headers['Range'].removeprefix('bytes=').split('-'))
        content = body[start:end + 1]
        if changed and end > 0:
            content = b'!' + content[1:]
        with Response(content) as response:
            response.headers = {'content-range': f'bytes {start}-{end}/{len(body)}',
                                'content-length': str(len(content)), 'etag': '"fixture"'}
            yield response

    monkeypatch.setattr(yt_dlp, 'YoutubeDL', FakeYDL)
    monkeypatch.setattr(hybrid, 'upstream_range', ranged)


@pytest.mark.parametrize('container,mime', [('m4a', 'audio/mp4'), ('webm', 'audio/mpeg')])
def test_hybrid_lifecycle(client, monkeypatch, tmp_path, container, mime):
    signup(client)
    settings(hybrid_playback_enabled=True, aggregate_stream_mbps=0)
    other = TestClient(client.app)
    signup(other, username='grace_hopper')
    request_id = str(uuid4())
    with ThreadPoolExecutor(max_workers=2) as pool:
        first_request = pool.submit(prepare, client, request_id)
        second_request = pool.submit(prepare, other)
        first, second = first_request.result().json(), second_request.result().json()
    assert first['state'] == 'preparing', first
    assert prepare(client, request_id).json() == first
    assert second['jobId'] == first['jobId']
    assert second['sessionId'] != first['sessionId']
    status = f"/api/playback/sessions/{first['sessionId']}"
    second_status = f"/api/playback/sessions/{second['sessionId']}"
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        pytest.skip('FFmpeg is required for conversion integration')
    fixture = tmp_path / f'tone.{container}'
    codec = 'aac' if container == 'm4a' else 'libopus'
    subprocess.run([ffmpeg, '-v', 'error', '-f', 'lavfi', '-i',
                    'sine=frequency=440:duration=12', '-c:a', codec, '-b:a', '128k', str(fixture)],
                   check=True)
    body = fixture.read_bytes()
    assert len(body) > 65536 and len(body) % 65536
    def while_downloading():
        current = client.post(status + '/heartbeat').json()
        assert current['state'] == 'hybrid'
        assert current['representation']['sourceUrl']
        assert current['original']['status'] == 'pending'
        assert client.get(current['original']['streamUrl']).status_code == 409
        assert client.get(current['original']['manifestUrl']).status_code == 409

    upstream(monkeypatch, body, container, on_body=while_downloading)
    observed = {}
    from backend.app.youtube import normalize_audio

    def normalize(source, dest, key):
        # This callback executes before the worker publishes permanent readiness.
        reset_db()
        during = client.get(status).json()
        observed.update(during)
        assert during['state'] == 'hybrid', during
        assert during['permanent']['status'] == 'pending'
        assert during['original']['status'] == 'ready'
        assert source.read_bytes() == body
        return normalize_audio(source, dest, key)

    monkeypatch.setattr('backend.app.youtube.normalize_audio', normalize)
    assert worker.process_next().did
    assert observed
    original_url = observed['original']['streamUrl']
    assert client.get(status).json()['permanent']['status'] == 'ready'
    assert client.get(status).json()['state'] == 'hybrid'
    manifest = client.get(observed['original']['manifestUrl']).json()
    expected = [sha256(body[i:i + 65536]).hexdigest() for i in range(0, len(body), 65536)]
    assert manifest['blockHashes'] == expected
    assert manifest['fileSha256'] == sha256(body).hexdigest()
    assert manifest['contentLength'] == len(body)
    changed = b'!' + body[:65536][1:]
    assert sha256(changed).hexdigest() != manifest['blockHashes'][0]
    assert other.get(original_url).status_code == 404
    assert TestClient(client.app).get(original_url).status_code == 401
    assert client.get(original_url).content == body
    for spec, expected_slice in [('65536-', body[65536:]), ('0-65535', body[:65536]), ('0-', body)]:
        response = client.get(original_url, headers={'Range': f'bytes={spec}'})
        assert response.status_code == 206
        assert response.content == expected_slice
        assert response.headers['etag'] == f'"sha256-{manifest["fileSha256"]}"'
        assert response.headers['content-range'].endswith(f'/{len(body)}')
    assert client.head(original_url).headers['content-length'] == str(len(body))
    invalid = client.get(original_url, headers={'Range': 'bytes=999999-'})
    assert invalid.status_code == 416
    assert invalid.headers['content-range'] == f'bytes */{len(body)}'

    ready = prepare(client).json()
    assert ready['state'] == 'ready'
    assert ready['sessionId'] is ready['jobId'] is None
    assert ready['permanent']['mimeType'] == mime
    permanent = client.get(ready['permanent']['streamUrl'])
    assert permanent.status_code == 200
    assert permanent.content and permanent.content != body
    assert not worker.process_next().did

    rep_dir = hybrid.directory(manifest['representationId'])
    with session_scope() as db:
        hybrid.cleanup(db)
    assert rep_dir.exists()
    assert client.delete(status).status_code == 204
    assert client.delete(status).status_code == 204
    assert client.get(original_url).status_code == 410
    other_url = other.get(second_status).json()['original']['streamUrl']
    assert other.get(other_url).content == body
    with hybrid.pin(rep_dir):
        assert other.delete(second_status).status_code == 204
        assert rep_dir.exists()
    with session_scope() as db:
        hybrid.cleanup(db)
    assert not rep_dir.exists()


@pytest.mark.parametrize('mode,code', [
    ('disabled', 'hybrid_disabled'), ('bandwidth', 'hybrid_disabled'),
    ('unsupported', 'unsupported_representation'), ('changed', 'representation_mismatch'),
])
def test_fallback_uses_permanent_pipeline(client, monkeypatch, mode, code):
    signup(client)
    settings(hybrid_playback_enabled=mode != 'disabled',
             aggregate_stream_mbps=15 if mode == 'bandwidth' else 0)
    initial = prepare(client).json()
    upstream(monkeypatch, b'original fixture', 'm4a', changed=mode == 'changed',
             unsupported=mode == 'unsupported')
    monkeypatch.setattr('backend.app.youtube.normalize_audio', lambda source, *_: (source, 'audio/mp4'))
    assert worker.process_next().did
    result = client.get(f"/api/playback/sessions/{initial['sessionId']}").json()
    assert result['state'] == 'fallback', result
    assert result['error']['code'] == code
    assert result['permanent']['status'] == 'ready'


def test_failed_conversion_recovery_and_expiration(client, monkeypatch):
    signup(client)
    settings(hybrid_playback_enabled=True, aggregate_stream_mbps=0, audio_format='mp3')
    first = prepare(client).json()
    upstream(monkeypatch, b'original fixture', 'm4a')
    monkeypatch.setattr('backend.app.youtube.transcode_mp3', lambda *_: False)
    assert worker.process_next().did
    status = f"/api/playback/sessions/{first['sessionId']}"
    result = client.get(status).json()
    assert result['original']['status'] == 'ready'
    assert result['permanent']['status'] == 'failed'
    assert result['error']['code'] == 'conversion_failed'
    original = result['original']['streamUrl']
    assert client.get(original).content == b'original fixture'

    with session_scope() as db:
        db.get(HybridSession, first['sessionId']).expires_at = time.time() - 1
    assert client.post(status + '/heartbeat').status_code == 410
    assert client.get(original).status_code == 410
    path = hybrid.directory(result['representation']['id'])
    with session_scope() as db:
        hybrid.cleanup(db)
    assert path.exists()
    with session_scope() as db:
        db.get(Job, first['jobId']).finished_at -= hybrid.RECOVERY + 1
    with session_scope() as db:
        hybrid.cleanup(db)
    assert not path.exists()



def test_conversion_retry_reuses_verified_bytes(client, monkeypatch):
    signup(client)
    settings(hybrid_playback_enabled=True, aggregate_stream_mbps=0, audio_format='mp3')
    prepared = prepare(client).json()
    body = b'original fixture'
    upstream(monkeypatch, body, 'm4a')
    monkeypatch.setattr('backend.app.youtube.transcode_mp3', lambda *_: False)
    assert worker.process_next().did
    url = f"/api/playback/sessions/{prepared['sessionId']}"
    failed = client.get(url).json()
    assert failed['permanent']['status'] == 'failed'

    def forbidden_upstream(*args, **kwargs):
        pytest.fail('Conversion retry reacquired the original')

    def convert(source, destination):
        assert source.read_bytes() == body
        destination.write_bytes(b'converted on retry')
        return True

    monkeypatch.setattr(hybrid, 'upstream_range', forbidden_upstream)
    monkeypatch.setattr('backend.app.youtube.transcode_mp3', convert)
    assert client.post(f"/api/downloads/{prepared['jobId']}/retry").status_code == 200
    assert worker.process_next().did
    ready = client.get(url).json()
    assert ready['representation']['id'] == failed['representation']['id']
    assert ready['permanent']['status'] == 'ready'
    assert client.get(ready['original']['streamUrl']).content == body
