# Hybrid playback startup optimization

Median cold time to first upstream byte dropped from **2,744 to 1,568 ms** (43%). Median extraction dropped from **1,770 to 1,240 ms** (30%). Median committed queue wait dropped from **645 to 1.2 ms** in the embedded worker. These are small, paired live samples. The queue baseline varied with the phase of the one-second poll.

## Implemented changes

Hybrid jobs first extract with the supported yt-dlp YouTube extractor argument for skipping HLS and DASH manifests. Muify retains the watch page, default player clients, normal format preference, and the existing representation eligibility and Range checks. An extraction failure or lack of a usable original triggers the previous extraction settings. Cancellation and rate limiting keep their existing error paths. After publication, another extraction cannot replace the representation already exposed to a client. The default fallback downloader uses the info returned by that extractor instance. Success uses a single extraction and stages the same verified original for the existing permanent pipeline.

New and requeued downloads notify the embedded scheduler after the SQLite transaction commits. The scheduler clears the event before checking SQLite and drains available claims until the existing admission checks or executor capacity block further work. A concurrent commit either becomes visible to the claim or leaves the event set. The one-second poll still handles separate worker processes and recovery. Atomic SQLite claims, priority, concurrency, pause, maintenance, resource protection and backoff still apply.

There were no repeated successful extractions within one job to eliminate with a cross-job cache. A cache would provide no hit for these cold songs and would add signed-URL and authorization lifetime concerns. The representation is published by the existing transaction immediately after validating both Range responses. The full GET then continues into the server original download. Status handling and the sequential probe plus full GET were small relative to extraction. No SQLite tuning, HTTP connection pooling or publication changes were made. The probe establishes the length and optional ETag needed by the full GET.

The optimization updates the download path in [youtube.py](../backend/app/youtube.py) and [hybrid.py](../backend/app/hybrid.py), and the commit and scheduling path in [db.py](../backend/app/db.py), [library.py](../backend/app/library.py), [routes.py](../backend/app/routes.py), and [worker.py](../backend/app/worker.py). Regression coverage is in [test_hybrid.py](../tests/test_hybrid.py) and [test_worker_wakeup.py](../tests/test_worker_wakeup.py).

## Extractor configuration experiment

The installed yt-dlp version was **2026.10.26**. Muify passes no cookies or explicit player clients and requests best audio with the existing M4A and MP3 preference. The installed extractor defaults to VisionOS with no JS runtime available; the tested environment followed that path. With an available JS runtime its anonymous defaults are Samsung TV, VisionOS and web. The observed stock requests were the watch page, player API and a manifest. Both tested progressive formats were present without manifest discovery. The extractor still reads metadata from the watch and player responses for the existing eligibility and library pipeline.

Configurations were rotated across three video IDs. Ranges are observed min–max. Eligibility means that Muify selected each codec and checked a live one-byte Range response in this configuration experiment.

| Configuration | Extraction median (range), ms | Eligible M4A/AAC and WebM/Opus |
|---|---:|---:|
| Existing defaults | 1,864 (1,849–2,211) | 3/3 each |
| Skip HLS and DASH discovery | 1,332 (1,178–1,450) | 3/3 each |
| Also skip watch page | 883 (873–907), failed attempts | 0/3 each |
| Skip manifests and pin VisionOS | 1,292 (1,109–1,329) | 3/3 each |

Skipping the watch page added a next API call and failed with a sign-in requirement. Pinning VisionOS showed the same request sequence as default clients without manifests, with overlapping times. It provided no demonstrated reduction in work and would reduce client selection flexibility on other hosts.

## Paired before and after

Each arm used the same three absent video IDs (2vjPBrBU-TM, kJQP7kiw5Fk and OPf0YbXqDm0), three copied existing permanent files, fresh isolated SQLite and media directories, identical account and bandwidth settings (15 Mbps aggregate, 8 Mbps per user), the same host and an in-process client sending the Android payload. It polled about every 200 ms and fetched the first bytes over the live CDN. The results include live network variation. Neither arm ran Android or measured native-player start or public API network delivery. All six cold runs selected M4A/AAC and verified the upstream block and complete original against the SHA-256 manifest. Ready times below use backend commits.

| Stage (ms) | before | after |
|---|---:|---:|
| Existing permanent first byte | 45.3 (26.7–49.1) | 28.0 (25.4–63.2) |
| Cold prepare call → response | 24.5 (20.9–27.0) | 24.3 (20.9–25.2) |
| Commit → claim | 645.4 (33.3–675.0) | 1.2 (1.0–1.2) |
| Claim → extraction start | 66.2 (50.8–81.8) | 46.3 (45.6–72.0) |
| Extraction | 1770.4 (1658.4–1837.2) | 1240.3 (980.0–1324.8) |
| Representation selection | 0.5 (0.5–0.6) | 0.5 (0.5–0.6) |
| One-byte validation | 20.5 (19.3–60.7) | 17.6 (16.0–17.8) |
| Full Range validation | 17.1 (15.6–21.5) | 16.8 (16.5–17.0) |
| Call → published | 2531.3 (1820.6–2708.8) | 1352.5 (1084.2–1463.0) |
| Published → status response | 184.3 (67.1–200.1) | 184.9 (182.3–200.0) |
| Call → first upstream byte | 2744.3 (1923.7–2937.4) | 1568.3 (1313.0–1685.3) |
| Full server original transfer and manifest | 411.3 (355.0–415.9) | 401.7 (347.9–417.3) |
| Published → usable original | 393.2 (331.4–399.3) | 384.2 (329.6–399.2) |
| Call → original ready | 2924.5 (2219.9–3040.3) | 1751.7 (1468.3–1792.7) |
| Permanent processing | 425.1 (423.2–555.1) | 412.3 (398.5–679.3) |
| Call → permanent ready | 3466.8 (2644.5–3480.9) | 2165.4 (1868.2–2473.3) |
| /watch | 230.5 (229.9–322.2) | 258.8 (246.8–412.0) |
| /youtubei/v1/player | 130.5 (130.5–178.1) | 179.6 (132.8–180.5) |
| manifest | 621.4 (608.7–623.8) | — |
| Watch headers → player request | 563.2 (561.1–610.2) | 615.1 (514.0–704.3) |

The manifest request disappeared from the measured optimized path. The largest remaining cost is extraction, including the watch-response-to-player-request interval. Polling and the remaining worker setup are secondary. The observed ready-track variation does not establish an improvement for already downloaded files.

An additional optimized WebM/Opus-only pass used the same three cold tracks and chose format 251 in all cases. Extraction took a median 1,123 ms (933–1,229 ms), time to upstream first byte was 1,509 ms (1,114–1,582 ms), and verified original readiness was 1,675 ms (1,416–1,740 ms). Permanent processing completed through the existing MP3 conversion path. The WebM runs verified all three original files and the independently fetched upstream first blocks.

## Android next-track integration

For an account with a spare distinct-song lease, the existing preparation endpoint already supports preparing one upcoming queued song. No backend or Android changes were made for this task. A future Android implementation can opt into the feature for one known next song, call prepare with a stable request UUID and current representation capabilities, and keep the returned session for the transition. Poll while preparing, use the normal heartbeat when renewal is needed, and release a superseded or abandoned session. A release cleans up session eligibility and eventually the original; it does not cancel a deduplicated queue job or remove a permanent download. Do not use search readiness hints to skip actual server readiness checks.

Preparation currently uses playback admission semantics and can replace an older lease when the distinct-song cap is already full. Enable this integration only where a spare lease is assured. General support for capped accounts would need an opt-in preparation mode that checks capacity under the existing admission lock and defers without replacing the active lease, plus ordinary admission when the song is actually played. The existing web prefetch header is for stored-stream requests. The hybrid prepare route deliberately ignores it. Avoid sending prepare requests for visible catalogue results or multiple future songs.

## Server-original streaming feasibility

A completed original is already usable before permanent conversion. Measured publication-to-original-readiness was **330–399 ms** after the optimization. Waiting for verified completion is feasible for compatible clients. It adds that transfer interval before accounting for another status poll, API network delivery and server-side throttling. Median server original readiness was **1,752 ms** from prepare and the measured upstream first byte was **1,568 ms**. The 184 ms difference compares separate medians measured at different boundaries and excludes delivery of the first server byte. The current fallback is available subject to session admission and bandwidth limits.

A separate optimized three-track test used roughly 200 ms polling and requested one byte from the actual server-original endpoint as soon as status exposed it as ready. Median first-byte time was **1,794 ms** via the completed original (1,623–1,902 ms) and **1,373 ms** from upstream in the same runs (1,336–1,657 ms). The completed-original path took **245–458 ms** longer per track, with a paired median of **249 ms**. All three sampled M4A originals began with ftyp and moov before the media fragments. That layout can support sequential startup in a compatible decoder. These samples do not establish that every eligible original has that layout.

Serving while the original is being written would require a pinned growing file, byte-availability coordination, bounded readers, cancellation and error propagation, and a policy for seeking beyond downloaded bytes. The current original endpoint requires a complete file, committed digest and matching length. An early response could consume validated blocks while downloading, but the current complete-object SHA-256 ETag and manifest cannot be promised until completion. M4A may have its moov atom at the end and then needs a tail range or a complete file before decoding. WebM needs its initialization headers and complete clusters to start, and seeking may require cues or later data. The existing permanent M4A remux and MP3 conversion remain the browser-compatible path.

Server-origin delivery would also place the entire listener load under the existing 15 Mbps aggregate limit, per-user throttles and byte quotas. Under these sample conditions the maximum additional head start over waiting for completion was roughly 0.4 s, with actual savings dependent on container layout, polling, network topology and congestion. No growing-file stream or architecture change was implemented.
