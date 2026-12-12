"""Latency and memory budget for next-song ranking on a large shelf."""
from __future__ import annotations

import gc
import statistics
import time
import tracemalloc
import uuid

from tests.test_muify import signup


def _rss() -> int:
    try:
        with open('/proc/self/status', encoding='ascii') as handle:
            for line in handle:
                if line.startswith('VmRSS:'):
                    return int(line.split()[1]) * 1024
    except OSError:
        import resource
        return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    return 0


def test_ranking_stays_bounded_on_a_large_catalog(client, monkeypatch):
    user = signup(client)
    from backend.app import recommend
    from backend.app.db import session_scope
    from backend.app.models import History, SongTransition, Track, User
    from backend.app.recommend import import_history, recommend_next

    monkeypatch.setattr(recommend, 'fetch_provider_candidates', lambda _video_id: ([], []))

    other_ids = []
    with session_scope() as db:
        for name in ('listener_a', 'listener_b', 'listener_c', 'listener_d'):
            other = User(
                id=uuid.uuid4().hex,
                username=name,
                display_name=name,
                password_hash='x',
                created_at=time.time(),
            )
            db.add(other)
            other_ids.append(other.id)
        tracks = []
        for index in range(1500):
            tracks.append(Track(
                id=uuid.uuid4().hex,
                video_id=f'{index:011d}',
                title=f'Song {index}',
                artist='North' if index % 17 == 0 else f'Artist {index % 80}',
                album='Room' if index % 29 == 0 else '',
                duration=180 + (index % 40),
                status='ready',
                created_at=time.time(),
            ))
        db.add_all(tracks)
        db.flush()
        seed = tracks[0]
        target = tracks[3]
        now = time.time()
        history = []
        for index in range(2000):
            history.append(History(
                id=uuid.uuid4().hex,
                user_id=user['id'],
                track_id=tracks[index % 1500].id,
                played_at=now - 5000 + index,
                listened_seconds=100,
            ))
        for other_index, other_id in enumerate(other_ids):
            for play in range(80):
                history.append(History(
                    id=uuid.uuid4().hex,
                    user_id=other_id,
                    track_id=tracks[(other_index * 20 + play) % 1500].id,
                    played_at=now - play,
                    listened_seconds=120,
                ))
            history.append(History(
                id=uuid.uuid4().hex,
                user_id=other_id,
                track_id=seed.id,
                played_at=now - 5,
                listened_seconds=170,
            ))
            history.append(History(
                id=uuid.uuid4().hex,
                user_id=other_id,
                track_id=target.id,
                played_at=now - 4,
                listened_seconds=170,
            ))
        db.add_all(history)
        for index in range(400):
            db.add(SongTransition(
                id=uuid.uuid4().hex,
                user_id=user['id'],
                from_video_id=tracks[index].video_id,
                to_video_id=tracks[(index + 11) % 400].video_id,
                weight=1,
                hits=1,
                updated_at=now,
            ))
        db.add(SongTransition(
            id=uuid.uuid4().hex,
            user_id=user['id'],
            from_video_id=seed.video_id,
            to_video_id=target.video_id,
            weight=9,
            hits=3,
            updated_at=now,
        ))
        seed_id = seed.id
        seed_video = seed.video_id
        target_video = target.video_id

    with session_scope() as db:
        import_history(db, user['id'])

    gc.collect()
    rss_before = _rss()
    tracemalloc.start()
    baseline = tracemalloc.take_snapshot()
    started = time.perf_counter()
    with session_scope() as db:
        cold = recommend_next(db, user['id'], track_id=seed_id, limit=8)
    cold_seconds = time.perf_counter() - started
    peak_cold = tracemalloc.get_traced_memory()[1]
    cold_snapshot = tracemalloc.take_snapshot()
    loaded = recommend.last_candidate_rows

    timings = []
    for index in range(12):
        mark = time.perf_counter()
        with session_scope() as db:
            warm = recommend_next(db, user['id'], track_id=seed_id, limit=8, exclude=[f'{index:011d}'])
        timings.append(time.perf_counter() - mark)
        assert warm['recommendations']
    peak_all = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    gc.collect()
    rss_after = _rss()

    added = sum(stat.size_diff for stat in cold_snapshot.compare_to(baseline, 'lineno') if stat.size_diff > 0)
    median = statistics.median(timings)
    print(
        f'recommend cold={cold_seconds * 1000:.1f}ms '
        f'median={median * 1000:.1f}ms '
        f'rows={loaded} '
        f'tracemalloc_peak={peak_all / 1024:.0f}KiB '
        f'cold_alloc={added / 1024:.0f}KiB '
        f'rss_delta={(rss_after - rss_before) / 1024:.0f}KiB'
    )
    assert cold['recommendations'][0]['videoId'] == target_video
    assert loaded <= 48
    assert cold_seconds < 0.15
    assert median < 0.05
    assert added < 1_500_000
    assert peak_cold < 2_000_000
