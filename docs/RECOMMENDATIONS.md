# Personalized Recommendations

Muify ranks music suggestions on the server in `backend/app/recommend.py` with acoustic feature extraction in `backend/app/audio_features.py`. The engine runs inside the FastAPI process directly against SQLite with zero external ML runtimes, Redis, or extra databases, keeping ranking under ~50 ms median and <2 MB peak memory.

## Endpoints

| Method | Path | Role |
| --- | --- | --- |
| `GET` | `/api/recommendations/home?limit=20&exclude=` | Multi-seed personalized Home feed combining recent mood, rediscoveries, and taste clusters. |
| `GET` | `/api/recommendations/next?trackId=&videoId=&limit=8&exclude=` | Session-aware next-song ranking for the active playback queue and radio continuation. |
| `POST` | `/api/listening-events` | Records `play`, `skip`, `complete`, `like`, `unlike`, and `transition` signals with `position`, `duration`, and `source`. |
| `GET` | `/api/listening-events?limit=50` | Lists recent listening events for the signed-in account. |

## Ranking Signals (`/api/recommendations/next`)

Candidates are pulled from local SQLite tables (bounded to `CANDIDATE_CAP = 48` rows) plus live YouTube Music watch radio and related tracks (`ytmusicapi`) for open-world discovery:

| Signal | Weight | Behavior |
| --- | ---: | --- |
| `markov` | `1.35` | Personal `SongTransition` edges from the current seed, scaled by 30-day half-life exponential time decay (25% long-term floor). |
| `acoustic` | `0.85` | Cosine similarity against a blended **session acoustic centroid** (70% current seed + 30% last 4 session tracks), thresholded above `0.65`. Surfaces acoustically matching tracks across different artists. |
| `radio` | `0.85` | YouTube Music watch-radio order (`get_watch_playlist(radio=True)`). |
| `collaborative` | `0.90` | Co-listen counts across up to 24 recent neighbour listeners (180-day window). |
| `related` | `0.75` | YouTube Music related-song shelf (`get_song_related`). |
| `metadata` | `0.70` | Artist ID/name, album, genre, duration ratio, and title-token Jaccard overlap. |
| `session` | `0.65` | Time-decayed transitions from up to 4 recent distinct songs played in the active 45-minute session (`0.55 / 0.30 / 0.15 / 0.10` recency weights). |
| `markov_global` | `0.55` | Cross-user `SongTransition` edges with time decay. |
| `preference` | `0.50` | Liked songs, followed artists, and time-decayed top-30 played artist affinity. |

### Implicit Feedback & Modifiers
- **Continuous completion scaling (`_edge_delta`)**:
  - `complete` with `position / duration >= 0.85` receives a stronger positive boost (`+1.75`).
  - `skip` with `position / duration < 0.15` applies a steeper penalty (`-1.62`), while late skips (`>= 0.50`) penalize more gently (`-0.81`).
- **Repetition & skip suppression**: Songs played repeatedly within the last 24 plays decay (`0.78 → 0.50 → 0.30 → 0.0`), and songs skipped more than completed are multiplied by `0.40` or `0.12`.
- **MMR-style diversity re-ranking (`_diversify`)**: Always keeps the top-ranked item first, then applies artist spacing (`0.64 ** count`), adjacent same-album damping (`0.86`), and near-identical consecutive acoustic damping (`0.88` when cosine similarity `> 0.97`).

## Multi-Seed Home Feed (`/api/recommendations/home`)

To avoid a single outlier play hijacking the entire Home screen, `recommend_home()` selects up to **3 diverse seeds** across recent plays and favourites, blends their transition/collaborative/metadata/acoustic signals with open-world radio, and mixes in a **Rediscover** pocket (liked or frequently played library tracks not played in ≥5 days, up to 35% of the list). New accounts with no history fall back to ready catalog tracks.

## Acoustic Feature Extraction (`audio_features.py`)

When `backend/app/worker.py` finishes storing a downloaded song into `data/audio`, it decodes up to 30 seconds of mono 11,025 Hz PCM via `ffmpeg` and computes an **8-float normalized vector** stored in `tracks.audio_features` (migrated additively by `backend/app/admin_migrate.py`):

1. `energy` — normalized RMS loudness
2. `dynamics` — frame-to-frame RMS spread
3. `zcr` — zero-crossing brightness/percussiveness
4. `low_ratio` — bass energy ratio (`< 300 Hz`)
5. `mid_ratio` — vocal/mid energy ratio (`300 Hz – 2.5 kHz`)
6. `high_ratio` — treble brilliance ratio (`> 2.5 kHz`)
7. `tempo_proxy` — rhythmic onset density
8. `steadiness` — inverse spectral flux variance

Extraction is non-fatal and uses only `ffmpeg` + Python stdlib (`array`, `math`).

## Caching & Verification

- Ranked responses are cached for 10 minutes in memory (`MEMORY_MAX = 32`) and SQLite (`recommendation_cache`, `CACHE_MAX_ROWS = 200`), and invalidated automatically on new listening events for that user.
- Automated verification:
  ```sh
  .venv/bin/python -m pytest tests/test_recommendations.py tests/test_recommend_cost.py -v
  ```
