# Muify documentation

These documents are the maintained project documentation. They describe the infrastructure, request and worker workflows, API contract, operational behavior, and function responsibilities without duplicating the source tree.

## How the site fits together

1. [ARCHITECTURE.md](ARCHITECTURE.md) — processes, data, and the path of a page, a play, and a download.
2. [WEBSITE.md](WEBSITE.md) — every screen, route, and what the listener can do there.
3. [API.md](API.md) — every HTTP route, who may call it, and what it returns.
4. [FILES.md](FILES.md) — every source file, grouped by folder.
5. [FUNCTIONS.md](FUNCTIONS.md) — every function in the live server and React app, and how it behaves.

## Topic notes

- [ADMIN.md](ADMIN.md) — roles, settings, backups, security, and verification.
- [RECOMMENDATIONS.md](RECOMMENDATIONS.md) — personalized recommendation engine, acoustic vectors, session context, and multi-seed Home feed.
- [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md) — Premium requests, grants, expiration, and migration.
- [DOWNLOAD_RECOVERY.md](DOWNLOAD_RECOVERY.md) — how a locked database used to stall the queue, and how the worker recovers.
- [IMPLEMENTATION.md](IMPLEMENTATION.md) — implemented behavior and the limits that are still real.

## Generated inventory

[Muify_Function_Reference.md](Muify_Function_Reference.md) is produced by `scripts/generate_function_docs.py`. It lists symbols, signatures, and implementation summaries. Use [FUNCTIONS.md](FUNCTIONS.md) when you want behavior explained in domain terms.

```sh
.venv/bin/python scripts/generate_function_docs.py
```

## What is not documented as application source

- `.venv/` and `frontend/node_modules/` are installed packages.
- `frontend/dist/` is the Vite build the server actually serves.
- `data/` holds the live database, audio, artwork, temporary downloads, and backups. It is created at startup and is not source.
- Root `index.html`, `app.js`, `styles.css`, and `sw.js` are the previous single-file client. The running server serves `frontend/dist`, not those files. Their function index is at the end of [FUNCTIONS.md](FUNCTIONS.md).
