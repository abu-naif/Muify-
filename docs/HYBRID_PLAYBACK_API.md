# Muify Android hybrid playback API

Protocol version **1** uses the existing authenticated Muify session cookie. Active membership and normal account and track access rules apply. Session status, heartbeat, release, manifest and original streaming require the session owner. Send the session cookie only to Muify. Send upstream requests without Muify credentials or cookies.

## Endpoints

| Method | Path | Success |
| --- | --- | --- |
| POST | `/api/playback/prepare/{video_id}` | 200, playback status |
| GET | `/api/playback/sessions/{session_id}` | 200, playback status |
| POST | `/api/playback/sessions/{session_id}/heartbeat` | 200, playback status |
| DELETE | `/api/playback/sessions/{session_id}` | 204, empty |
| GET, HEAD | `/api/stream/original/{session_id}/{representation_id}` | 200 or 206, original audio |
| GET | `/api/playback/sessions/{session_id}/manifest` | 200, complete manifest |

Use `Content-Type: application/json` for prepare. Send a single UUID per logical attempt. Reuse it for transport retries. Reuse by the same account for a different video returns 409. An expired or released attempt returns 410 while its idempotency record is retained. Expired records are kept for at least 24 hours after expiry. Heartbeat and release take no body.

```json
{
  "requestId": "2c49460a-0230-432b-994d-72608980dc80",
  "client": "android",
  "hybridVersion": 1,
  "supportedRepresentations": ["m4a/aac", "webm/opus"]
}
```

The video ID must be an 11-character YouTube identifier. Track, job, representation and session IDs are opaque strings, currently 32-character hexadecimal identifiers. Unsupported clients and versions use the permanent workflow for new tracks. Existing valid permanent tracks return `ready` immediately with no exposed job or session.

## Playback status

```json
{
  "state": "hybrid",
  "trackId": "f94106d555504c679b56703f057fc0a1a",
  "videoId": "dQw4w9WgXcQ",
  "jobId": "b5a86788722f4cf8ae8c36e0b6c8a09d",
  "sessionId": "7b265bf94da64f42bdf781d99f604063",
  "representation": {
    "id": "760b30f3d588409d9b4bcf5e617737e5",
    "formatId": "251",
    "container": "webm",
    "codec": "opus",
    "mimeType": "audio/webm",
    "contentLength": 4200000,
    "durationMs": 240000,
    "sourceUrl": "https://example.googlevideo.com/videoplayback?expire=1796500000",
    "sourceHeaders": {},
    "expiresAt": "2026-12-05T19:46:40+00:00",
    "upstreamValidator": null,
    "blockSize": 65536
  },
  "original": {
    "status": "pending",
    "streamUrl": "/api/stream/original/7b265bf94da64f42bdf781d99f604063/760b30f3d588409d9b4bcf5e617737e5",
    "manifestUrl": "/api/playback/sessions/7b265bf94da64f42bdf781d99f604063/manifest",
    "etag": null
  },
  "permanent": {"status": "pending", "streamUrl": null, "mimeType": null},
  "error": null
}
```

| Field | Type and interpretation |
| --- | --- |
| `state` | String. `ready` for stored audio, `preparing` while the worker resolves the format, `hybrid` for an eligible original, `fallback` to permanent playback, or `failed` when neither path currently works. |
| `trackId`, `videoId` | Non-null strings. |
| `jobId`, `sessionId` | String or null. Null for an already downloaded song. |
| `representation` | Object or null. Contains string IDs, container, codec and MIME type. Length, duration and block size are integers in bytes, milliseconds and bytes respectively. |
| `sourceUrl`, `sourceHeaders` | Sensitive string or null, and a string-to-string object currently empty. The URL can become null once expired, when the stream lease is unavailable, or when policy prevents direct delivery. |
| `expiresAt`, `upstreamValidator` | UTC ISO 8601 string and strong upstream ETag string or null, respectively. |
| `original` | Object or null. Contains status, two relative Muify URLs and a strong quoted ETag string or null. |
| `permanent` | Always an object. Stream URL and MIME type are strings when ready, otherwise null. The stream URL is `/api/stream/{trackId}`. |
| `error` | Null or an object with string `code` and boolean `retryable`. |

Original and permanent statuses are independently `pending`, `ready` or `failed`. Pending preparation can return null for both original and representation. Active hybrid sessions keep the same original ID when the permanent path becomes ready. A failed conversion can return a `hybrid` state with a ready original and a failed permanent status.

## Android sequence

1. Prepare playback. Start the permanent stream immediately on `ready`. On `preparing`, poll session status with backoff. Send a heartbeat about every 30 seconds while playing or paused with the intent to resume. The lease expires after 120 seconds without renewal. Use a new request UUID after expiry.
2. On `hybrid`, if the original is ready and no upstream bytes have been supplied to the player, start from Muify. Otherwise retrieve roughly 30 seconds of compressed audio using the supplied URL, `Range` and `Accept-Encoding: identity`. Use the strong upstream validator with `If-Match` when supplied. Validate 206 responses, byte offsets and total length. Treat a blocked, expired, or inaccessible source as a fallback.
3. Keep a SHA-256 hash of **every complete aligned block** retrieved upstream that may contribute bytes to playback. Buffer and complete any partially fetched block before relying on it for handoff. The final block uses its actual shorter length. The server returns a manifest only after the original is complete.
4. Compare every contributing upstream block against the corresponding manifest entry. Require matching representation ID, content length and block size. On mismatch, discard the mixed byte path. Restart from the complete Muify original if available, or use permanent playback when ready. Metadata and a matching first block do not establish binary identity.
5. If verification succeeds, switch the byte provider to the original stream URL at the requested offset. Check the returned range, length and strong server ETag. Keep using that original for seeks and playback. Never append permanent bytes to an original stream.
6. Release the session when playback ends or the user leaves it. Release is idempotent. On `fallback`, poll until permanent status is ready and start the normal stream as a separate playback source. For `failed`, use existing retry behavior or start a new preparation as appropriate.

## Manifest and range requests

The JSON manifest contains `representationId` (string), `contentLength` and `blockSize` (integers), `hashAlgorithm` (the string `SHA-256`), `fileSha256` (64 lowercase hexadecimal characters), and `blockHashes` (array of 64-character lowercase hexadecimal strings ordered by byte offset). Its length is the ceiling of content length divided by 65,536. The server ETag is the quoted string `"sha256-<fileSha256>"`.

```http
GET /api/stream/original/7b265bf94da64f42bdf781d99f604063/760b30f3d588409d9b4bcf5e617737e5
Range: bytes=0-65535
```

A satisfiable range returns 206 with `Accept-Ranges: bytes`, the original MIME type, the strong ETag, `Content-Range: bytes 0-65535/4200000` and `Content-Length: 65536` in this example. Open-ended and suffix ranges use the same file as full GET and HEAD. Unsatisfiable ranges return 416 with `Content-Range: bytes */<length>`. The route uses the existing file responder and bandwidth middleware, with compression disabled. Session metadata and original audio are private and non-cacheable.

## Errors

Structured endpoint errors use FastAPI's `{"detail":{"code":"original_not_ready","retryable":true}}` envelope. Existing authentication, quota and validation errors preserve their existing response format.

| Code | Meaning |
| --- | --- |
| `hybrid_disabled`, `unsupported_protocol`, `unsupported_representation` | Use permanent playback. |
| `upstream_unavailable`, `upstream_expired`, `invalid_range_response` | Direct delivery cannot currently be used. |
| `representation_mismatch` | Wrong representation or inconsistent upstream bytes. Discard the incompatible bytes. |
| `original_not_ready` | HTTP 409. Retry via session status. |
| `session_expired`, `session_not_found` | HTTP 410 or 404. Start a new attempt if appropriate. |
| `download_failed`, `conversion_failed`, `resource_limit` | The operation failed. Check the independent original and permanent statuses. |
| `request_conflict`, `offline_disabled` | HTTP 409 for cross-video UUID reuse or HTTP 403 for disabled offline saves. |

## Configuration and limits

Set `hybrid_playback_enabled` to `true` in existing admin settings to enable new hybrid preparations, or set it to `false` to disable them. The default is false. Direct delivery requires `aggregate_stream_mbps=0` and zero effective per-user streaming rate, daily bytes and monthly bytes limits. The aggregate limit defaults to 15 Mbps. Keep the existing limits and use fallback wherever Muify must control delivery. Already issued upstream URLs remain usable until upstream expiry.

The worker selects a single public, progressive, audio-only AAC/M4A or Opus/WebM format, preferring M4A when supported. It only exposes HTTPS Google Video resource URLs that respond to unauthenticated byte ranges, have a declared length and carry an expiration. Live, fragmented and manifest workflows use the existing pipeline. Android network conditions, including CDN IP binding, can still prevent access. A job already past selection may offer permanent playback only.

Originals are limited to 64 MiB and existing song, duration, time, disk reserve and temporary storage limits. Verified originals, private source URL sidecars and manifests live under the existing temporary directory. A completed original survives conversion and remains available during active leases and in-flight reads. A verified original from a failed conversion is retained for one hour after failure when no session is active, and is reused on an eligible queue retry. Server restarts preserve lease and ready-file metadata in SQLite. Abandoned and expired files are removed by periodic cleanup. Real Android audio output and live CDN handoff require integration testing.
