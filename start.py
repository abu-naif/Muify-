"""Start Muify, the Muify music server."""
from __future__ import annotations

import argparse
import logging
import os


def main():
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    parser = argparse.ArgumentParser(description='Muify private music server')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8200)
    parser.add_argument('--origin', default='')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    del args.origin, args.no_browser
    if os.environ.get("MUIFY_PLAYBACK_TIMING") == "1":
        logging.basicConfig(level=logging.WARNING)
        logging.getLogger("muify.playback_timing").setLevel(logging.INFO)

    import uvicorn
    from backend.app.main import app

    class MuifyServer(uvicorn.Server):
        async def shutdown(self, sockets=None):
            app.state.shutting_down.set()
            await super().shutdown(sockets)

    print(f'Muify ready at http://{args.host}:{args.port}')
    # Slow audio requests get a short grace period after update streams close.
    config = uvicorn.Config(
        app, host=args.host, port=args.port, log_level='info',
        timeout_graceful_shutdown=5,
    )
    server = MuifyServer(config)
    server.run()
    if not server.started:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
