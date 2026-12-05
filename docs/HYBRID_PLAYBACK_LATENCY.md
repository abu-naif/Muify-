# Hybrid playback startup latency

**yt-dlp extraction is the measured cold-start bottleneck.** In the detailed run, it took 1,909–2,021 ms, or 73–74% of the time to the first upstream byte. Queue commit to worker claim was next at 273–541 ms. Both Googlevideo Range validations combined took 33–80 ms. For existing permanent files, server preparation took 12–68 ms and the test client received a byte from the permanent stream in 26–95 ms from the prepare call.

## Measurement setup

Two passes used isolated databases and media directories, the normal application and embedded worker, yt-dlp 2026.10.26, and live YouTube and Googlevideo requests. Each of the three cold video IDs was absent from the production track table and each fresh database. The three ready samples used copies of files from the existing server library. Production was accessed read-only. The test account had active membership, hybrid enabled and an 8 Mbps per-user stream rate. The isolated filesystem used a 512 MiB disk reserve. The test client sent the Android prepare payload with both supported representations and polled roughly every 200 ms. Each successful cold start selected format 140 (M4A/AAC).

The tables show the second pass. The first pass independently measured 1,702–1,736 ms in extraction, 144–727 ms in queue wait, and 2,237–2,887 ms to the first upstream byte. The in-process HTTP client made real upstream requests. The ASGI send event marks the server-side boundary. The original Android timing of 4.330 s to first bytes and 4.856 s to observed playback lacked matching server, worker, and client traces, so its exact breakdown remains unmeasured. The elapsed time from first bytes to observed playback in that test was 526 ms.

## Preparation and permanently downloaded tracks

The first three columns are ready tracks. A dash denotes a skipped or inapplicable stage. Nested and cumulative rows overlap.

| Interval (ms) | O_xFSe4fZuA | Hdrf2M6QV5Y | gZtHQtRF12I | 2vjPBrBU-TM | kJQP7kiw5Fk | OPf0YbXqDm0 |
|---|---:|---:|---:|---:|---:|---:|
| API rate check | 10.54 | 1.49 | 1.33 | 1.42 | 1.80 | 1.51 |
| Request received → first authentication call | 18.86 | 2.63 | 2.40 | 2.50 | 3.24 | 2.74 |
| Membership dependency authentication | 9.45 | 0.84 | 0.79 | 0.81 | 1.13 | 0.90 |
| Membership validation | 1.63 | 0.27 | 0.25 | 0.25 | 0.39 | 0.31 |
| Visibility dependency authentication | 4.04 | 0.66 | 0.67 | 20.39 | 0.82 | 0.68 |
| Endpoint authentication | 7.32 | 0.84 | 0.80 | 2.60 | 1.03 | 0.82 |
| Request received → all authentication complete | 44.46 | 5.99 | 5.60 | 27.92 | 7.42 | 6.14 |
| Authentication complete → writer lock start | 1.03 | 0.35 | 0.34 | 0.71 | 0.42 | 0.34 |
| Writer lock | 0.27 | 0.09 | 0.09 | 0.11 | 0.12 | 0.09 |
| Idempotency and track lookup | 9.31 | 1.08 | 0.99 | 0.76 | 0.94 | 0.77 |
| Lookup complete → file check start | 0.09 | 0.05 | 0.04 | 0.05 | 0.05 | 0.04 |
| Permanent file check | 0.23 | 0.13 | 0.13 | 0.03 | 0.04 | 0.03 |
| File check complete → enqueue start | — | — | — | 0.03 | 0.04 | 0.03 |
| Enqueue work before import admission | — | — | — | 5.84 | 2.47 | 1.95 |
| Import admission and disk limits | — | — | — | 4.25 | 2.90 | 2.35 |
| Remaining enqueue work | — | — | — | 1.98 | 1.19 | 0.96 |
| Enqueue total (includes import admission) | — | — | — | 12.07 | 6.55 | 5.27 |
| Enqueue complete → stream admission start | — | — | — | 0.08 | 0.09 | 0.07 |
| Stream quota and lease admission | 9.60 | 2.66 | 3.88 | 3.43 | 4.10 | 3.30 |
| Stream admission complete → response assembly | 1.02 | 0.31 | 0.33 | 0.33 | 0.44 | 0.35 |
| Prepare response assembly including repeat file check | 0.27 | 0.23 | 0.21 | 0.88 | 0.56 | 0.48 |
| Response assembly complete → prepare send | 1.78 | 1.22 | 1.32 | 1.30 | 1.54 | 1.30 |
| Request received → prepare response sent | 68.23 | 12.19 | 12.99 | 47.73 | 22.36 | 18.24 |
| Enqueue finished → committed | — | — | — | 6.88 | 7.70 | 6.29 |
| Prepare call → first permanent stream byte | 94.72 | 26.13 | 26.01 | — | — | — |

## Cold tracks and first upstream bytes

Full Range validation covers the 206 response headers and strong validator comparison when a validator is present. The full server original download starts with that same GET, so the download interval overlaps publication and client startup. One status poll had already arrived when the worker published the descriptor, producing the negative interval in that column.

| Interval (ms) | 2vjPBrBU-TM | kJQP7kiw5Fk | OPf0YbXqDm0 |
|---|---:|---:|---:|
| Queue commit → worker claim | 272.83 | 541.14 | 320.32 |
| Worker claim → task start | 0.77 | 1.12 | 0.74 |
| Task start → yt-dlp extraction start | 75.11 | 78.99 | 50.89 |
| yt-dlp extraction | 1909.34 | 2021.33 | 1962.19 |
| Extraction complete → representation selection start | 0.61 | 0.60 | 0.62 |
| Representation selection | 0.63 | 0.52 | 0.57 |
| Selection complete → Range probe start | 1.52 | 1.30 | 2.81 |
| One-byte Range validation | 62.76 | 16.65 | 38.76 |
| Probe complete → full Range start (resource checks) | 0.99 | 0.27 | 0.81 |
| Full Range headers and validator | 17.11 | 16.21 | 18.56 |
| Full Range validation complete → representation published | 1.74 | 1.58 | 0.89 |
| Request received → representation published | 2391.99 | 2703.04 | 2416.18 |
| Published → first upstream-enabled poll received | 188.23 | -4.08 | 187.39 |
| Session and track lookup | 0.77 | 0.86 | 0.83 |
| Upstream-enabled status processing → response sent | 10.10 | 11.39 | 10.27 |
| Published → upstream-enabled status response sent | 198.33 | 7.30 | 197.66 |
| Response sent → test client observes descriptor | 0.93 | 1.02 | 0.86 |
| Client observes descriptor → first upstream byte | 29.77 | 48.68 | 29.17 |
| Prepare call → first upstream byte | 2622.31 | 2761.58 | 2645.30 |
| Full server original request → original and manifest committed | 348.94 | 417.35 | 408.29 |
| Representation published → server body read starts | 0.07 | 0.05 | 0.05 |
| Server body read, write and SHA-256 hashing | 327.96 | 397.94 | 387.14 |
| Body complete → manifest and digest published | 1.85 | 1.54 | 1.60 |
| Original complete → permanent processing starts | 1.42 | 1.43 | 1.44 |
| Permanent normalization | 782.52 | 90.03 | 88.88 |
| Artwork fetch within processing | 316.12 | 349.42 | 336.22 |
| Permanent processing through ready commit | 1114.37 | 448.62 | 434.69 |
| Prepare call → permanent ready commit | 3838.94 | 3554.15 | 3242.53 |

For every cold sample, the independently fetched 64 KiB client block matched the first SHA-256 manifest entry and the server original matched the manifest's file SHA-256. The server committed each permanent file in 3.24–3.84 s from prepare. The harness finished in 7.77–8.25 s because it subsequently fetched the complete original through the bandwidth-limited stream for verification. Artwork accounted for 316–349 ms of permanent processing. The 783 ms normalization outlier occurred after publication.

## Inside yt-dlp extraction

A temporary timing wrapper measured yt-dlp HTTP calls through response headers with the original transport and options. The three calls occurred in order on all detailed samples.

| Interval (ms) | 2vjPBrBU-TM | kJQP7kiw5Fk | OPf0YbXqDm0 |
|---|---:|---:|---:|
| Watch page request to headers | 231.90 | 288.21 | 293.84 |
| Watch headers to player API request | 736.10 | 865.85 | 714.19 |
| Player API request to headers | 144.03 | 150.08 | 145.16 |
| Player API headers to manifest request | 54.01 | 59.52 | 54.08 |
| Manifest request to headers | 639.83 | 610.56 | 621.07 |

The manifest was the slowest individual HTTP request. The largest gap was between the watch response headers and the player API request. That gap includes reading the watch response body and yt-dlp's intervening work. The wrapper did not partition their contribution. All three operations occurred before selecting the progressive representation, which took under 1 ms.

## Backend findings and ranked recommendations

1. **Investigate extraction first.** It accounts for 1.70–2.02 s across the two passes. Profile watch-body reads and the subsequent player API setup individually. Measure whether yt-dlp can omit the manifest fetch for progressive-compatible requests while preserving the current extraction path for videos or formats that need it. Its header latency alone was 611–640 ms in the detailed pass. There was one extract_info call per cold job. Hybrid fallback calls process_info with the extracted object, and a verified original can be reused on conversion retry. Muify has no playback extraction metadata cache. The catalogue cache has a 30-minute TTL and yt-dlp has internal player-data caches. Those caches supply catalogue data and player artifacts respectively. If repeated extraction is seen in production, benchmark a short-lived server-only metadata cache keyed by video and extraction settings, bounded by the signed source expiry. Revalidate the selected representation on every use and fall back to fresh extraction on stale or invalid entries. A cache hit could avoid about 1.7–2.0 s of extraction. Unique cold songs would still require live extraction.
2. **Wake the worker after a successful queue commit.** Idle poll wait was 144–727 ms across both passes. The scheduler attempts one claim per 1-second cycle, even with spare capacity. It prioritizes playback jobs, enforces the database-wide active download cap, and has eight local executor slots. It records liveness every 5 s and checks for stale jobs every 30 s. Scheduler errors back off from 1 to 30 s. The default 7 s job delay and 60 s rate-limit delay hold a local executor slot after a task finishes. Claims can continue when other slots are free. A post-commit wakeup for the embedded worker with periodic polling as a fallback would target the measured idle wait while preserving separate worker support, admission, caps and recovery.
3. **Measure the real Android poll cadence and transport.** With 200 ms test polling, publication to the usable status response took 7–198 ms. Status handling itself took 10–11 ms, and the client-to-CDN request took 29–49 ms to first byte. Capture Android prepare send, each poll response, first upstream byte, and player start using Android's monotonic clock. Pair those with server request and job IDs. An earlier pending descriptor could signal progress. Safe use of its source URL currently depends on the one-byte probe and the full Range headers and validator. Publication already happens before the server finishes reading and hashing the original. Preserve the SHA-256 block and file checks for server handoff.
4. **Evaluate reuse of the upstream connection across both Range requests.** Each currently creates and closes an HTTPSConnection. The probe provides the exact length and optional strong ETag for the full request, so the current requests have a data dependency. Benchmark reusing the same validated host connection after consuming the probe response. Both Range validations combined took 33–84 ms across the passes, which bounds the measured work this targets. Preserve Range, MIME, length, encoding, validator, byte-prefix and digest checks. yt-dlp uses its own transport within an extraction and builds a fresh downloader per job. Catalogue search already reuses HTTP sessions per search worker.
5. **Consolidate local work after the larger delays.** The membership dependency, track visibility dependency and endpoint each call load_user, which repeats the session-to-user join and account check. Stream admission also checks account status. Request-local identity reuse could preserve every authorization decision while removing repeated joins. Prepare performs an idempotency lookup, a hidden-aware track lookup and a primary-key load for a known track. Enqueue looks up the video again, and response assembly repeats the permanent file check. Stream admission computes monthly usage even when its byte limit is zero. Individual operations generally took single-digit milliseconds, with one 20 ms visibility-auth outlier and a 68 ms first ready request. Keep hidden-track rules, transaction visibility and configured limits when consolidating them. Search's available field and the library's status and stream URL are readiness hints based on database status and a recorded filename. The prepare and streaming endpoints check the actual file. Search and library hints can go stale or describe a file that is missing or empty.

## Running diagnostics

Set MUIFY_PLAYBACK_TIMING=1 in the API and worker process environments. The standard API and standalone worker launchers emit the muify.playback_timing logger at INFO when tracing is enabled. Trace records contain monotonic nanoseconds and process IDs. Join API records by request ID, connect prepare and status records via session/job ID, and join worker records by job ID. Compare timestamps on the same host and calculate durations from differences. Capture receipt on the client separately for network delivery. Reused jobs can have worker events that precede the new prepare call. The instrumentation omits signed URLs, credentials, and request headers.
