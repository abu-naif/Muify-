# Native extraction backend validation

The Android v2 prepare response can authorize independent extraction as soon as the existing account, membership, quota, file and transaction checks complete. No extractor runs in the API request. The native feature flag defaults to false. Measurements used the flag only in an isolated test instance. The public Android app and server deployment were untouched.

## Server resolver comparison

Tested ytmusicapi 1.12.3 against the existing optimized yt-dlp 2026.10.26 extraction, with 20 distinct public song and video IDs, including sources for which yt-dlp returned M4A/AAC and WebM/Opus. The probe used ordinary anonymous upstream access and requested small ranges in memory only where a direct resource passed Muify's URL checks. No cookies, sign-in overrides, cipher decoding, or full media downloads were used in this resolver experiment. Neither resolver was given Android or Muify credentials.

| Metric | YTMusic.get_song | yt-dlp with manifest discovery skipped |
|---|---:|---:|
| Extraction median | 766 ms | 1,225 ms |
| Extraction p95, nearest rank | 973 ms | 1,546 ms |
| Video IDs with usable validated Range responses | 0/20 | 19/20 |
| M4A/AAC with valid ranges | 0/20 | 18/20 |
| WebM/Opus with valid ranges | 0/20 | 19/20 |
| Extraction plus available Range probes, median / p95 | 766 / 973 ms | 1,458 / 1,685 ms |

YTMusic returned player status OK for 15 IDs, UNPLAYABLE for four and ERROR for one. The OK responses contained 60 audio entries total, with format ID, codec and container in the MIME field, content length, duration, sample rate, channel count and response-level expiry. All 60 contained a signature cipher, zero contained a direct URL, and no safe media request header set was advertised. Without an independently usable URL, validation and byte identity comparisons could not succeed. The yt-dlp probe validated range headers, length and sample byte digests at two offsets on eligible sources. These sampled digests alone are insufficient for handoff.

Every YTMusic-first attempt would have fallen back. For these paired probes, the estimated sequential time through yt-dlp Range validation was 2,182 ms median and 2,675 ms p95, calculated by adding both measurements per ID. The application uses only yt-dlp and adds no YTMusic resolution work to playback. Existing catalogue search still uses ytmusicapi. The default-configuration yt-dlp fallback remains covered by regression tests.

## Backend timing

The prior controlled optimization benchmark found that skipping HLS and DASH discovery reduced median extraction from 1,770 to 1,240 ms, post-commit wakeups reduced median worker wait from 645 to 1.2 ms, and median server-coordinated time to first upstream byte fell from 2,744 to 1,568 ms. This task reuses those mechanisms. The installed yt-dlp supports both skip arguments. See the previous configuration and paired results. [Playback optimization benchmark](HYBRID_PLAYBACK_OPTIMIZATION.md)

For this task, each protocol ran against the same three genuinely undownloaded tracks and three existing permanent tracks with isolated SQLite and media directories, equivalent settings, and a local in-process client. Only the public upstream extraction and byte requests crossed the network. The client fetched upstream bytes after receiving the server descriptor in both runs. These times measure the compatibility path and grant availability.

| Stage (ms) | native-v1 | native-v2 |
|---|---:|---:|
| Existing permanent first byte | 47.6 (26.2–55.2) | 28.9 (26.3–64.2) |
| Cold prepare call → response | 21.4 (19.8–29.4) | 23.5 (22.3–27.8) |
| Commit → claim | 1.1 (0.9–1.2) | 2.6 (2.4–3.1) |
| Claim → extraction start | 47.6 (47.1–71.4) | 46.9 (45.7–72.7) |
| Extraction | 1388.9 (1160.6–1494.3) | 1047.5 (950.9–1299.6) |
| Representation selection | 0.5 (0.5–0.6) | 0.3 (0.2–0.3) |
| One-byte validation | 16.7 (16.1–22.5) | 19.3 (16.9–35.5) |
| Full Range validation | 17.8 (15.0–20.7) | 20.8 (16.8–31.9) |
| Call → published | 1538.2 (1268.1–1596.3) | 1192.7 (1057.4–1441.1) |
| Published → status response | 41.5 (25.8–126.5) | 180.1 (33.4–185.5) |
| Call → first upstream byte | 1618.2 (1336.3–1756.7) | 1408.1 (1267.5–1504.6) |
| Full server original transfer and manifest | 401.3 (353.5–417.8) | 416.2 (352.3–416.9) |
| Published → usable original | 385.3 (331.1–399.1) | 383.3 (329.9–398.4) |
| Call → original ready | 1869.3 (1667.2–1981.6) | 1522.6 (1455.7–1824.4) |
| Permanent processing | 433.2 (398.1–442.5) | 441.9 (418.7–444.6) |
| Call → permanent ready | 2268.8 (2101.7–2425.7) | 1942.6 (1901.6–2267.7) |
| /watch | 314.0 (267.0–320.1) | 231.6 (223.0–327.5) |
| /youtubei/v1/player | 125.0 (123.8–179.4) | 137.2 (124.1–209.0) |
| Watch headers → player request | 788.0 (668.4–1051.4) | 566.0 (539.6–678.6) |

The v2 authorization response was sent **997–1,347 ms before server extraction completed**. The reported first-upstream-byte differences between v1 and v2 reflect separate small live samples and polling phases. Native extraction speed and first rendered audio were not measured. The device still needs to resolve and fetch an actually authorized, Range-compatible source. CDN access may differ on Android networks. Every cold backend run used format 140 and verified the first upstream block and the complete server original.

## Diagnostics

Set MUIFY_PLAYBACK_TIMING=1 for the API and worker. The existing monotonic records cover authentication, membership and quota validation, lookup, enqueue and claim, validated representation publication, and permanent commit. The additional records capture native permission outcome and reason, wakeup signal, yt-dlp resolver identity, and manifest readiness. The v2 prepare response-send record carries the permission result. Signed URLs, credentials and raw request headers are excluded.
