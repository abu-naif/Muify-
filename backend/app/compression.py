"""Never transform byte-addressed media: ranges refer to the original file bytes."""
from starlette.middleware.gzip import GZipMiddleware

class MetadataGZipMiddleware(GZipMiddleware):
    async def __call__(self, scope, receive, send):
        """Provide the internal `call  ` helper. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
        path = scope.get('path', '')
        headers = dict(scope.get('headers', []))
        if (scope['type'] == 'http' and
            (path.startswith(('/api/stream/', '/api/artwork/', '/api/backups/'))
             or b'range' in headers or path == '/api/updates')):
            await self.app(scope, receive, send)
            return
        await super().__call__(scope, receive, send)
