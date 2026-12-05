"""Opt-in monotonic playback diagnostics. Compare timestamps on the same host."""
import logging
import os
from contextlib import contextmanager
from time import monotonic_ns
from uuid import uuid4

log = logging.getLogger('muify.playback_timing')


def mark(stage, **fields):
    if os.environ.get('MUIFY_PLAYBACK_TIMING') == '1':
        log.info('playback_timing %s', dict(stage=stage, ns=monotonic_ns(), pid=os.getpid(), **fields))


@contextmanager
def span(stage, **fields):
    mark(f'{stage}_started', **fields)
    outcome = 'error'
    try:
        yield
        outcome = 'ok'
    finally:
        mark(f'{stage}_completed', outcome=outcome, **fields)


def request_mark(request, stage, **fields):
    trace = getattr(request.state, 'playback_timing', None)
    if trace is not None:
        mark(stage, **trace, **fields)


class PlaybackTimingMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or os.environ.get('MUIFY_PLAYBACK_TIMING') != '1':
            return await self.app(scope, receive, send)
        path, method = scope['path'], scope['method']
        prepare = method == 'POST' and path.startswith('/api/playback/prepare/')
        status = method == 'GET' and path.startswith('/api/playback/sessions/') and path.count('/') == 4
        if not (prepare or status):
            return await self.app(scope, receive, send)

        trace = dict(request_id=uuid4().hex)
        scope.setdefault('state', {})['playback_timing'] = trace
        kind = 'prepare' if prepare else 'status'
        mark(f'{kind}_received', **trace)

        async def timed_send(message):
            if message['type'] == 'http.response.start':
                trace['http_status'] = message['status']
            await send(message)
            if message['type'] == 'http.response.body' and not message.get('more_body', False):
                mark(f'{kind}_response_sent', **trace)

        return await self.app(scope, receive, timed_send)
