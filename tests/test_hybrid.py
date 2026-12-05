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
from backend.app.bandwidth import BandwidthMiddleware
from backend.app.db import reset_db, session_scope
from backend.app.models import HybridSession, Job
from test_muify import VIDEO, signup


def settings(**values):
    with session_scope() as db:
        for key, val in values.items():
            db.merge(AdminSetting(key=key, value=json.dumps(val)))


def prepare(http, request_id=None, **payload):
    return http.post(f'/api/playback/prepare/{VIDEO}', json={
        'requestId': request_id or str(uuid4()), 'client': 'android', 'hybridVersion': 1,
        'supportedRepresentations': ['m4a/aac', 'webm/opus'], **payload,
    })


def upstream(monkeypatch, body, container, *, changed=False, unsupported=False, on_body=None,
             alternate=False, reject_at=None, progressive_unavailable=False, on_extract=None):
    import yt_dlp

    extractions = []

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
            if on_extract:
                on_extract()
            args = self.options.get("extractor_args", {})
            extractions.append(args)
            info = {
                'ext': container, 'acodec': 'mp4a.40.2' if container == 'm4a' else 'opus',
                'format_id': 'fixture-itag', 'vcodec': 'none', 'duration': 70,
                'availability': 'public', 'protocol': 'm3u8' if unsupported or (progressive_unavailable and args) else 'https',
                'url': f'https://fixture.googlevideo.com/videoplayback?expire={int(time.time() + 5000)}',
            }
            if alternate:
                info['formats'] = [
                    {**info, 'format_id': '251', 'ext': 'webm', 'acodec': 'opus',
                     'url': info['url'] + '&format=251'},
                    {**info, 'format_id': '140', 'url': info['url'] + '&format=140'},
                ]
                info.update(info['formats'][-1])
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
        primary = 'format=251' not in url
        if primary and ((reject_at == 'probe' and end == 0) or (reject_at == 'download' and end > 0)):
            with Response(b'') as response:
                response.status = 302
                response.headers = {'content-length': '0', 'location': url + '&secret=redact-me'}
                yield response
            return
        with Response(content) as response:
            response.headers = {'content-range': f'bytes {start}-{end}/{len(body)}',
                                'content-length': str(len(content)), 'etag': '"fixture"'}
            yield response

    monkeypatch.setattr(yt_dlp, 'YoutubeDL', FakeYDL)
    monkeypatch.setattr(hybrid, 'upstream_range', ranged)
    return extractions


@pytest.mark.parametrize('version', [1, 2])
@pytest.mark.parametrize('container,mime', [('m4a', 'audio/mp4'), ('webm', 'audio/mpeg')])
def test_hybrid_lifecycle(client, monkeypatch, tmp_path, container, mime, version):
    user = signup(client)
    settings(hybrid_playback_enabled=True, native_extraction_enabled=True,
             aggregate_stream_mbps=15, user_stream_kbps=8000)
    options = dict(hybridVersion=version, nativeExtractionSupported=version == 2)
    other = TestClient(client.app)
    signup(other, username='grace_hopper')
    request_id = str(uuid4())
    with ThreadPoolExecutor(max_workers=2) as pool:
        first_request = pool.submit(prepare, client, request_id, **options)
        second_request = pool.submit(prepare, other, **options)
        first, second = first_request.result().json(), second_request.result().json()
    assert first['state'] == 'preparing', first
    assert prepare(client, request_id, **options).json() == first
    if version == 2:
        assert first['nativeExtraction']['allowed']
        assert first['nativeExtraction']['preferredFormatId'] == '140'
    else:
        assert 'nativeExtraction' not in first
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
    response = client.get(original_url, headers={'Range': 'bytes=0-65535'})
    assert response.status_code == 206 and response.content == body[:65536]
    limiter = client.app.middleware_stack
    while not isinstance(limiter, BandwidthMiddleware):
        limiter = limiter.app
    # One 64 KiB chunk reserves time against both the 15 Mbps aggregate and
    # the 8 Mbps account schedule in the installed ASGI middleware.
    expected_gap = 65536 / 1_000_000 - 65536 / 1_875_000
    assert limiter.users[user['id']] - limiter.aggregate_next == pytest.approx(expected_gap)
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

    from sqlalchemy import func, select
    with session_scope() as db:
        count = db.scalar(select(func.count()).select_from(HybridSession))
    ready = prepare(client, **options).json()
    if version == 2:
        assert ready['nativeExtraction']['reason'] == 'permanent_ready'
        assert not ready['nativeExtraction']['allowed']
        with session_scope() as db:
            assert db.scalar(select(func.count()).select_from(HybridSession)) == count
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
    ('disabled', 'hybrid_disabled'), ('byte_quota', 'hybrid_disabled'),
    ('unsupported', 'unsupported_representation'), ('changed', 'representation_mismatch'),
])
def test_fallback_uses_permanent_pipeline(client, monkeypatch, mode, code):
    signup(client)
    settings(hybrid_playback_enabled=mode != 'disabled',
             aggregate_stream_mbps=15, daily_stream_bytes=1024 if mode == 'byte_quota' else 0)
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


def test_hybrid_routes_are_mounted_in_real_application(client):
    schema = client.get('/openapi.json')
    assert schema.status_code == 200
    paths = schema.json()['paths']
    expected = {
        '/api/playback/prepare/{video_id}': {'post'},
        '/api/playback/sessions/{session_id}': {'get', 'delete'},
        '/api/playback/sessions/{session_id}/heartbeat': {'post'},
        '/api/playback/sessions/{session_id}/manifest': {'get'},
        '/api/stream/original/{session_id}/{representation_id}': {'get', 'head'},
    }
    for path, methods in expected.items():
        assert set(paths[path]) == methods
    assert prepare(client).status_code == 401
    assert client.get(f'/api/playback/prepare/{VIDEO}').status_code == 404


@pytest.mark.parametrize('reject_at', ['probe', 'download'])
@pytest.mark.parametrize('support_alternate', [True, False])
def test_redirect_requires_an_independently_valid_candidate(client, monkeypatch, caplog,
                                                           reject_at, support_alternate):
    signup(client)
    settings(hybrid_playback_enabled=True, aggregate_stream_mbps=15, user_stream_kbps=8000)
    supported = ['m4a/aac', 'webm/opus'] if support_alternate else ['m4a/aac']
    created = prepare(client, supportedRepresentations=supported).json()
    body = b'original audio fixture'
    upstream(monkeypatch, body, 'm4a', alternate=True, reject_at=reject_at)

    def normalize(source, dest, key):
        output = dest / 'final.mp3'
        output.write_bytes(b'converted')
        return output, 'audio/mpeg'

    monkeypatch.setattr('backend.app.youtube.normalize_audio', normalize)
    with caplog.at_level('INFO', logger='muify.hybrid'):
        assert worker.process_next().did
    records = [record.getMessage() for record in caplog.records if record.name == 'muify.hybrid']
    assert len(records) == (1 if support_alternate else 2)
    diagnostic = json.loads(records[0].split(' ', 1)[1])
    assert diagnostic['reason'] == 'redirect'
    assert diagnostic['httpStatus'] == 302
    assert diagnostic['formatId'] == '140'
    assert diagnostic['container'] == 'm4a' and diagnostic['codec'] == 'aac'
    assert diagnostic['contentRange'] is None and diagnostic['contentLength'] == '0'
    assert diagnostic['bodyLength'] is None
    if reject_at == 'probe':
        assert diagnostic['requestedRange'] == 'bytes=0-0'
    else:
        assert diagnostic['requestedRange'] == f'bytes=0-{len(body)-1}'
        assert diagnostic['expectedContentLength'] == len(body)
    assert 'redact-me' not in records[0] and 'googlevideo' not in records[0]

    current = client.get(f"/api/playback/sessions/{created['sessionId']}").json()
    assert current['permanent']['status'] == 'ready'
    if support_alternate:
        assert current['state'] == 'hybrid'
        assert current['representation']['formatId'] == '251'
        assert client.get(current['original']['streamUrl'], headers={'Range': 'bytes=0-'}).content == body
        assert client.get(current['original']['manifestUrl']).json()['fileSha256'] == sha256(body).hexdigest()
    else:
        assert current['state'] == 'fallback'
        assert current['error']['code'] == 'invalid_range_response'
        assert current['representation'] is None


@pytest.mark.parametrize('status,headers,reason', [
    (200, {}, 'unexpected_status'),
    (206, {}, 'missing_content_range'),
    (206, {'content-range': 'bytes 0-0/*'}, 'invalid_content_range'),
    (206, {'content-range': 'bytes 1-1/10'}, 'incorrect_offsets'),
    (206, {'content-range': 'bytes 0-0/10', 'content-length': '2'}, 'incorrect_content_length'),
    (206, {'content-range': 'https://signed.example/secret'}, 'invalid_content_range'),
    (206, {'content-encoding': 'gzip'}, 'non_identity_encoding'),
])
def test_range_validation_does_not_relax_identity(status, headers, reason, caplog):
    from types import SimpleNamespace

    result = SimpleNamespace(status=status, headers=headers)
    descriptor = {'formatId': '140', 'container': 'm4a', 'codec': 'aac'}
    with caplog.at_level('INFO', logger='muify.hybrid'), pytest.raises(hybrid.Unavailable):
        hybrid.validate_range(result, descriptor, 'bytes=0-0', 0, 0)
    diagnostic = json.loads(caplog.records[-1].getMessage().split(' ', 1)[1])
    assert diagnostic['reason'] == reason
    assert 'signed.example' not in caplog.text


def test_published_representation_is_not_replaced_after_body_mismatch(client, monkeypatch, caplog):
    signup(client)
    settings(hybrid_playback_enabled=True, aggregate_stream_mbps=15)
    created = prepare(client).json()
    upstream(monkeypatch, b'original audio fixture', 'm4a', alternate=True, changed=True)
    monkeypatch.setattr('backend.app.youtube.normalize_audio', lambda source, *_: (source, 'audio/mp4'))
    with caplog.at_level('INFO', logger='muify.hybrid'):
        assert worker.process_next().did
    records = [record.getMessage() for record in caplog.records if record.name == 'muify.hybrid']
    assert len(records) == 1
    diagnostic = json.loads(records[0].split(' ', 1)[1])
    assert diagnostic['formatId'] == '140'
    assert diagnostic['reason'] == 'probe_prefix_mismatch'
    assert diagnostic['bodyLength'] > 0
    current = client.get(f"/api/playback/sessions/{created['sessionId']}").json()
    assert current['state'] == 'fallback'
    assert current['original']['status'] == 'failed'
    assert current['representation']['formatId'] == '140'
    assert current['representation']['sourceUrl'] is None
    assert current['permanent']['status'] == 'ready'


@pytest.mark.parametrize("progressive_unavailable", [False, True])
def test_progressive_extraction_only_retries_with_defaults_when_needed(
    client, monkeypatch, progressive_unavailable,
):
    signup(client)
    settings(hybrid_playback_enabled=True)
    initial = prepare(client).json()
    calls = upstream(monkeypatch, b'original fixture', 'm4a',
                     progressive_unavailable=progressive_unavailable)
    monkeypatch.setattr('backend.app.youtube.normalize_audio', lambda source, *_: (source, 'audio/mp4'))

    assert worker.process_next().did
    status = client.get(f"/api/playback/sessions/{initial['sessionId']}").json()
    assert status['state'] == 'hybrid'
    assert status['original']['status'] == status['permanent']['status'] == 'ready'
    assert calls == [{'youtube': {'skip': ['hls', 'dash']}}] + ([{}] if progressive_unavailable else [])


@pytest.mark.parametrize(('changes', 'options', 'reason', 'hybrid_state'), [
    ({'native_extraction_enabled': False}, {}, 'native_extraction_disabled', 'hybrid'),
    ({'daily_stream_bytes': 1024}, {}, 'byte_quota_policy', 'fallback'),
    ({'monthly_stream_bytes': 1024}, {}, 'byte_quota_policy', 'fallback'),
    ({'hybrid_playback_enabled': False}, {}, 'hybrid_disabled', 'fallback'),
    ({}, {'nativeExtractionSupported': False}, 'client_not_opted_in', 'hybrid'),
    ({}, {'supportedRepresentations': ['wav/pcm']}, 'unsupported_representation', 'fallback'),
    ({}, {'client': 'web'}, 'unsupported_client', 'fallback'),
])
def test_v2_denial_preserves_available_playback(client, monkeypatch, changes, options, reason, hybrid_state):
    signup(client)
    settings(**({'hybrid_playback_enabled': True, 'native_extraction_enabled': True} | changes))
    initial = prepare(client, **({'hybridVersion': 2, 'nativeExtractionSupported': True} | options)).json()
    assert initial['nativeExtraction'] == dict(allowed=False, preferredContainer=None, preferredCodec=None,
                                               preferredFormatId=None, expiresAt=None, reason=reason)
    upstream(monkeypatch, b'original fixture', 'm4a')
    monkeypatch.setattr('backend.app.youtube.normalize_audio', lambda source, *_: (source, 'audio/mp4'))
    assert worker.process_next().did
    status = client.get(f"/api/playback/sessions/{initial['sessionId']}").json()
    assert status['state'] == hybrid_state
    assert status['permanent']['status'] == 'ready'


def test_v2_needs_membership_and_does_not_accept_source_urls(client):
    v2 = dict(hybridVersion=2, nativeExtractionSupported=True)
    assert prepare(client, **v2).status_code == 401
    signed = client.post('/api/signup', json={'username': 'new_listener', 'password': 'correct horse battery'})
    assert signed.status_code == 201
    assert prepare(client, **v2).status_code == 403
    signup(client)
    assert prepare(client, **v2, sourceUrl='https://example.invalid/audio').status_code == 422
    with session_scope() as db:
        from sqlalchemy import select
        assert db.scalar(select(Job.id)) is None


def test_v2_permission_returns_while_embedded_extractor_is_blocked(make_client, monkeypatch):
    from threading import Event

    started, unblock = Event(), Event()

    def on_extract():
        started.set()
        if not unblock.wait(8):
            raise RuntimeError('test must release extraction')

    with make_client(MUIFY_EMBED_WORKER='1') as app:
        signup(app)
        settings(hybrid_playback_enabled=True, native_extraction_enabled=True)
        upstream(monkeypatch, b'original fixture', 'm4a', on_extract=on_extract)
        monkeypatch.setattr('backend.app.youtube.normalize_audio', lambda source, *_: (source, 'audio/mp4'))
        try:
            response = prepare(app, hybridVersion=2, nativeExtractionSupported=True)
            assert response.status_code == 200
            result = response.json()
            assert result['nativeExtraction']['allowed']
            assert result['representation'] is None
            assert started.wait(5)
            assert app.get(f"/api/playback/sessions/{result['sessionId']}").json()['state'] == 'preparing'
        finally:
            unblock.set()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            state = app.get(f"/api/playback/sessions/{result['sessionId']}").json()
            if state['permanent']['status'] == 'ready':
                break
            time.sleep(0.05)
        assert state['permanent']['status'] == 'ready'


def test_itag_140_preference_keeps_legacy_order():
    common = dict(ext='m4a', acodec='mp4a.40.2', vcodec='none', availability='public',
                  protocol='https', duration=70)
    base = f'https://fixture.googlevideo.com/videoplayback?expire={int(time.time() + 5000)}'
    info = dict(common, formats=[
        dict(common, format_id=itag, url=f'{base}&itag={itag}') for itag in ('140', '141')
    ])
    formats = lambda prefer: [d['formatId'] for _, d in hybrid.candidates(
        info, {'m4a/aac'}, {'duration_seconds': 3600}, prefer_140=prefer)]
    assert formats(False) == ['141', '140']
    assert formats(True) == ['140', '141']


def test_v2_retry_rechecks_current_native_policy(client):
    signup(client)
    settings(hybrid_playback_enabled=True, native_extraction_enabled=True)
    request_id = str(uuid4())
    options = dict(hybridVersion=2, nativeExtractionSupported=True,
                   supportedRepresentations=['webm/opus'])
    initial = prepare(client, request_id, **options).json()
    assert initial['nativeExtraction']['preferredContainer'] == 'webm'
    assert initial['nativeExtraction']['preferredFormatId'] is None

    settings(daily_stream_bytes=1024)
    retry = prepare(client, request_id, **options).json()
    assert retry['sessionId'] == initial['sessionId']
    assert retry['jobId'] == initial['jobId']
    assert retry['nativeExtraction']['reason'] == 'byte_quota_policy'
    assert not retry['nativeExtraction']['allowed']
