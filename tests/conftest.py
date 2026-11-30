"""Keep pytest off the real Senak database and off the network."""
from __future__ import annotations

import pytest


@pytest.fixture()
def make_client(tmp_path, monkeypatch):
    def _make(**extra: str):
        values = {
            'MUIFY_DATABASE': str(tmp_path / 'muify.db'),
            'MUIFY_MUSIC_DIR': str(tmp_path / 'music'),
            'MUIFY_ARTWORK_DIR': str(tmp_path / 'artwork'),
            'MUIFY_TEMP_DIR': str(tmp_path / 'temporary'),
            'MUIFY_SECRET_FILE': str(tmp_path / 'audio_secret'),
            'MUIFY_EMBED_WORKER': '0',
            'MUIFY_UPDATE_WATCH': '0',
            'MUIFY_MIN_FREE_BYTES': '1',
            'MUIFY_MAX_TRACKS': '1000',
        }
        values.update(extra)
        for key, value in values.items():
            monkeypatch.setenv(key, value)
        from backend.app.config import clear_settings
        from backend.app.db import reset_db
        from backend.app.main import create_app
        clear_settings()
        reset_db()
        from fastapi.testclient import TestClient
        return TestClient(create_app())

    yield _make
    from backend.app.config import clear_settings
    from backend.app.db import reset_db
    clear_settings()
    reset_db()


@pytest.fixture()
def client(make_client):
    with make_client() as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def disable_external_search(monkeypatch):
    def offline(_query: str, _scope: str = ''):
        raise RuntimeError('external search is disabled in tests')

    monkeypatch.setattr('backend.app.search.external_search', offline)
