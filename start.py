"""Start Muify, the Muify music server."""
from __future__ import annotations

import argparse


def main():
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    parser = argparse.ArgumentParser(description='Muify private music server')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8200)
    parser.add_argument('--origin', default='')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    del args.origin, args.no_browser
    import uvicorn
    print(f'Muify ready at http://{args.host}:{args.port}')
    # Open update streams and slow audio requests have a bounded shutdown wait.
    uvicorn.run(
        'backend.app.main:app', host=args.host, port=args.port, log_level='info',
        timeout_graceful_shutdown=5,
    )


if __name__ == '__main__':
    main()
