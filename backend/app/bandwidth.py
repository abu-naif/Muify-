"""Cooperative pacing for one API process; bounds aggregate wire payload rate.

No full-file buffering: each ASGI response chunk is delayed before it is sent.
Deploy one Uvicorn process for the SQLite deployment described in ADMIN.md.
"""
import asyncio

class BandwidthMiddleware:
    def __init__(self, app):
        """Provide the internal `init  ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        self.app = app
        self.aggregate_next = 0.0
        self.users = {}
        self.loop = None

    async def __call__(self, scope, receive, send):
        """Provide the internal `call  ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        if scope['type'] != 'http' or not scope.get('path','').startswith('/api/stream/'):
            await self.app(scope, receive, send)
            return
        # Force chunked file sends so server path-send optimizations cannot bypass pacing.
        scope = dict(scope)
        scope['extensions'] = {k:v for k,v in scope.get('extensions', {}).items() if k != 'http.response.pathsend'}
        async def paced(message):
            """Implement `paced` for bandwidth pacing. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
            state = scope.get('state', {})
            user = state.get('stream_user')
            body = message.get('body', b'')
            if message['type']=='http.response.body' and user and body:
                loop = asyncio.get_running_loop()
                if self.loop is not loop:
                    self.loop = loop
                    self.aggregate_next = 0.0
                    self.users = {}
                now = loop.time()
                # Values are captured by the authenticated endpoint, never request headers.
                aggregate, individual = state['stream_rates']
                user_next = self.users.get(user, now)
                start = max(now, self.aggregate_next if aggregate else now, user_next if individual else now)
                self.aggregate_next = start + len(body)/aggregate if aggregate else now
                self.users[user] = start + len(body)/individual if individual else now
                if len(self.users)>1000:
                    self.users = {k:v for k,v in self.users.items() if v>now}
                if start>now:
                    await asyncio.sleep(start-now)
            await send(message)
        await self.app(scope, receive, paced)
