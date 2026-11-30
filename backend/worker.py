"""Run the download worker without the web server.

Start the API with MUIFY_EMBED_WORKER=0 so two processes do not download at once.
"""
from __future__ import annotations

import logging
import threading

from backend.app.main import init_db
from backend.app.worker import worker_loop


def main() -> None:
    """Run the `main` lifecycle operation. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    logging.basicConfig(level=logging.INFO, format='[muify] %(message)s')
    init_db()
    stop = threading.Event()
    try:
        from backend.app.runtime_lock import runtime_lock
        with runtime_lock():
            worker_loop(stop)
    except KeyboardInterrupt:
        stop.set()


if __name__ == '__main__':
    main()
