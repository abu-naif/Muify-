# Muify

Muify is a private music server. It runs on your Ubuntu machine, stores songs in SQLite and on disk, and serves a React website for listening, playlists, downloads, and administration.

Accounts, playlists, favourites, artwork, and downloaded audio from the earlier Senak deployment are kept. The session cookie is still named `senak_session`. Public names, launch paths, and the systemd unit use Muify.

## What the website does

A signed-in member with an active Premium membership can:

- Browse a home shelf built from their library
- Search songs already stored on the server, and search YouTube Music for songs to import
- Play audio with a persistent player, queue, shuffle, and repeat
- Keep a personal library, favourites, playlists, and artist follows
- Queue YouTube songs for download onto the server
- Save songs onto the phone or browser for offline listening
- Open listening stats and playback settings

New accounts start without music access. An administrator approves a request or grants Premium from `/admin`. Administrators also manage users, imports, storage, backups, and server limits from `/admin`.

## Documentation

The maintained guides are [architecture](docs/ARCHITECTURE.md), [website behavior](docs/WEBSITE.md), [files](docs/FILES.md), [HTTP API](docs/API.md), [function responsibilities](docs/FUNCTIONS.md), [administration](docs/ADMIN.md), [recommendations](docs/RECOMMENDATIONS.md), [subscriptions](docs/SUBSCRIPTIONS.md), [download recovery](docs/DOWNLOAD_RECOVERY.md), and [implementation limits](docs/IMPLEMENTATION.md). The generated [function inventory](docs/Muify_Function_Reference.md) provides a compact symbol index.

## Stack

- **API:** FastAPI, served by Uvicorn from `start.py` (default `127.0.0.1:8200`)
- **Data:** SQLite through SQLAlchemy. Default file: `data/senak.sqlite3`
- **Website:** React 19, TypeScript, Vite, Tailwind, Zustand. Built into `frontend/dist` and served by the API
- **Imports:** yt-dlp and YouTube Music search (`ytmusicapi`)
- **Audio tools:** `ffmpeg` and `ffprobe` on the host, for conversion and container checks

## Start

```sh
cd ~/Muify
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
.venv/bin/python start.py --host 127.0.0.1 --port 8200
```

Open http://127.0.0.1:8200. Register if needed, then promote the administrator from the server:

```sh
cd ~/Muify
.venv/bin/python -m backend.admin YOUR_USERNAME
```

Sign in again and open `/admin`. Regular accounts cannot call admin APIs.

## Ubuntu service

```sh
cd ~/Muify
./scripts/activate-muify.sh
```

That installs `muify.service` for the current user, stops the old `senak` unit when it exists, and enables Muify. Run it on the host. The sandbox used to edit this repo cannot reach the systemd user bus.

```sh
systemctl --user restart muify
journalctl --user -u muify -n 100 --no-pager
```

Keep any Tailscale or reverse-proxy destination at `127.0.0.1:8200`.

## Worker

The API starts the download workers, the host sampler, the audio scanner, and the backup scheduler. Download and conversion concurrency are admin settings.

To run the downloader as its own process, set `MUIFY_EMBED_WORKER=0` on the API and start:

```sh
cd ~/Muify
MUIFY_EMBED_WORKER=0 .venv/bin/python -m backend.worker
```

Run one API process. Bandwidth pacing and the operational sampler are built for this single SQLite deployment. Job claims are coordinated through SQLite if more than one worker process is running.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `MUIFY_DATABASE` | `data/senak.sqlite3` | SQLite file. The historical filename is kept on purpose. |
| `MUIFY_MUSIC_DIR` | `data/audio` | Finished audio files |
| `MUIFY_ARTWORK_DIR` | `data/artwork` | Saved cover images |
| `MUIFY_TEMP_DIR` | `data/temporary` | In-progress downloads |
| `MUIFY_SECRET_FILE` | `data/audio_secret` | HMAC secret for stream tokens |
| `MUIFY_MAX_TRACKS` | `1000` | Library cap. New imports stop at the cap. Existing songs stay. |
| `MUIFY_JOB_DELAY` | `7` | Seconds between jobs in a worker slot |
| `MUIFY_EMBED_WORKER` | `1` | `0` leaves downloading to `python -m backend.worker` |
| `MUIFY_EXISTING_SUBSCRIPTIONS` | `retain` | `retain` or `require-approval` on the first membership migration |
| `MUIFY_UPDATE_WATCH` | `1` | `0` disables the frontend-revision watcher |

Other limits (storage quota, listeners, bitrate, registration, backups) live in the admin panel. They are typed settings stored in the database. Default music quota is 50 GiB, disk reserve 10 GiB, song size 20 MiB, downloads 2, conversions 1, users 50, listeners 10, streams per account 2, aggregate audio bandwidth 15 Mbps, MP3 target 128 kbps.

## Checks

```sh
.venv/bin/python -m pytest tests -q
npm test --prefix frontend
npm run build --prefix frontend
```

Backend tests use temporary databases and a fake downloader. They do not touch the real music library.
