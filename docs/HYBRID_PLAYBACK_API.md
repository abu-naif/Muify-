# Muify Android hybrid playback API

Protocol versions **1** and **2** use the existing authenticated Muify session cookie. Active membership and normal account and track access rules apply. Session status, heartbeat, release, manifest and original streaming require the session owner. Send the session cookie only to Muify. Send upstream requests without Muify credentials or cookies.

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

## Protocol version 2

Send the same prepare request to the same endpoint with integer version 2 and an explicit capability flag.

```json
{
  "requestId": "2c49460a-0230-432b-994d-72608980dc80",
  "client": "android",
  "hybridVersion": 2,
  "supportedRepresentations": ["m4a/aac", "webm/opus"],
  "nativeExtractionSupported": true
}
```

The UUID, Android client string, version and string array are required. The array accepts at most 16 entries and only the two named representation keys participate in negotiation. Omitted nativeExtractionSupported defaults to false. Extra v2 request fields are rejected. The API accepts the video ID in the path and independently resolves the upstream resource. Do not send source URLs, paths, upstream cookies, authentication data, or requested format IDs in the body.

Successful v2 prepare responses add a nativeExtraction object to the existing playback status. This object is present on v2 prepare responses only. v1 responses omit it and continue to use server-coordinated hybrid playback. An example initial v2 response follows.

```json
{
  "state": "preparing",
  "trackId": "f94106d555504c679b56703f057fc0a1a",
  "videoId": "dQw4w9WgXcQ",
  "jobId": "b5a86788722f4cf8ae8c36e0b6c8a09d",
  "sessionId": "7b265bf94da64f42bdf781d99f604063",
  "representation": null,
  "original": null,
  "permanent": {"status": "pending", "streamUrl": null, "mimeType": null},
  "error": null,
  "nativeExtraction": {
    "allowed": true,
    "preferredContainer": "m4a",
    "preferredCodec": "aac",
    "preferredFormatId": "140",
    "expiresAt": "2026-12-05T19:46:40+00:00",
    "reason": null
  }
}
```

| Field | Type and interpretation |
| --- | --- |
| allowed | Boolean. True authorizes starting provisional independent extraction for this video and attempt. |
| preferredContainer, preferredCodec | String or null. M4A/AAC is preferred when negotiated. WebM/Opus is preferred for an Opus-only client. |
| preferredFormatId | String or null. 140 is an AAC hint. Null for Opus-only. |
| expiresAt | UTC ISO 8601 string or null. Latest time to initiate extraction using this grant, limited by the current stream and session leases. |
| reason | Null when allowed. Otherwise one of the strings below. All preference and expiry fields are null on denial. |

| Reason | What the client should do |
| --- | --- |
| permanent_ready | Play the permanent stream if playback has not started. A new attempt for an existing permanent file returns ready, no job or session ID, and creates no hybrid session record. |
| native_extraction_disabled, client_not_opted_in | Use the normal hybrid or permanent workflow indicated by state. |
| unsupported_client, hybrid_disabled, byte_quota_policy, playback_paused | Do not independently fetch audio. Follow the returned status and server playback policy. |
| unsupported_representation, session_not_opted_in, hybrid_unavailable, stream_lease_unavailable | Use the status workflow. Start a new logical attempt only when appropriate. |

HTTP errors, including missing authentication, inactive membership, admission rejection and expired or conflicting attempts, do not return a grant. Do not change protocol version or capabilities when retrying the same logical attempt. A v2 ready response without a session does not reserve the UUID. For an established session, repeating prepare re-evaluates permission against the current settings, stream lease and result without renewing the lease. Use heartbeat for normal renewal.

The server commits the queue job and session before sending v2 authorization. Authorization has no dependency on a completed server extraction. The separate native_extraction_enabled setting defaults to false and requires hybrid_playback_enabled as well. Turning native extraction off preserves ordinary hybrid playback. Accounts with configured daily or monthly streaming byte quotas cannot receive a grant. An issued grant is an instruction for cooperating clients. It does not revoke URLs at the CDN or confer rights to otherwise inaccessible upstream content.

When all eligible sessions at selection time have opted into native extraction, the server first tries format 140 within eligible M4A/AAC candidates. Legacy or mixed sessions keep the existing candidate order. The hint does not reserve an itag, guarantee availability, or identify bytes. Jobs already in progress can have selected a different representation. A status response for an opted-in session can include representation.audioCharacteristics, which is null for older stored descriptors or an object with codecIdentifier (string), sampleRateHz (number or null), and channels (number or null). Null numeric fields mean the extractor did not supply the value.

### Independent Android sequence

1. Send v2 prepare and wait for authorization. Use the permanent stream for ready. If nativeExtraction.allowed is true and the grant has not expired, start independent extraction for the same video. Continue normal status polling and heartbeat in parallel. When the grant is absent or denied, follow the existing status workflow.
2. Select only public, audio-only, non-live, unencrypted progressive HTTPS audio of a negotiated type. Prefer the hint when available. Require an unexpired direct Google Video URL and a valid asset length. Send credential-free Range requests with Accept-Encoding: identity, validate HTTP 206, exact offsets, Content-Length, total length, type and encoding, and check a strong validator when available. Reject redirects and sources that require credentials or access-control workarounds. If extraction or retrieval fails, continue with the normal server workflow. The provisional source URL belongs only to the client.
3. Buffer or provisionally play the native audio while polling. Track its video ID, itag, container, codec, byte length, duration and available stream characteristics. Track a SHA-256 hash for every complete aligned block whose bytes can contribute to playback. Buffer and verify a full aligned block before mixing providers, treating the last block according to its actual length. The canonical server descriptor may arrive before the manifest is usable.
4. Attempt handoff only once original.status is ready and the manifest is available. Require the same video, format ID, container, codec and length, with compatible stream characteristics. If a characteristic is missing, never use that absence as proof of a match. Require the canonical representation ID, manifest length, block size and strong original ETag to agree across responses. Compare **every contributing upstream block** to its canonical SHA-256 entry. Verify the server response range and ETag before changing providers.
5. If metadata or any block differs, stop using the provisional bytes for that playback source. Start the completed server original as a separate source, or restart with the permanent stream when ready. On terminal failure without an original, stop provisional use and follow normal fallback or retry. Never append incompatible bytes or substitute remuxed M4A or MP3 bytes into a verified original stream. After a verified handoff, use the complete server original URL for later reads and backward seeks, including the initial bytes.
6. Release the session on stop or when switching away. Normal account/session failures, expired leases and failed status terminate the native attempt. Android device validation is required before enabling the flag in production.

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

Playback status carries structured error codes in its error field. For a non-2xx response use the HTTP status. The standard Muify application serializes HTTP exceptions as an error string and may use a generic message for a hybrid endpoint error. Authentication, quota and request validation keep their existing response formats.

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

Set `hybrid_playback_enabled` to `true` in existing admin settings to enable new hybrid preparations, or set it to `false` to disable them. The default is false. Android’s direct upstream requests do not use Muify’s egress bandwidth. The aggregate rate limit (15 Mbps by default) and configured per-user streaming rate apply to Muify’s original and permanent audio endpoints. Accounts with daily or monthly streaming byte quotas use permanent fallback so delivery can be metered by Muify. Already issued upstream URLs remain usable until upstream expiry.

The worker prefers M4A when supported. It first skips HLS and DASH discovery for hybrid jobs and retries with the default extractor configuration if needed. Successful resolution uses a single extraction. It can try up to two distinct public, progressive, audio-only candidates per supported container before publishing one representation. A redirect, non-206 response, invalid offsets, or unknown total length disqualifies the candidate. Once published, the representation ID and source are fixed for the session. It only exposes HTTPS Google Video resource URLs that respond to unauthenticated byte ranges, have a declared length and carry an expiration. Live, fragmented and manifest workflows use the existing pipeline. Android network conditions, including CDN IP binding, can still prevent access. A job already past selection may offer permanent playback only.

Originals are limited to 64 MiB and existing song, duration, time, disk reserve and temporary storage limits. Verified originals, private source URL sidecars and manifests live under the existing temporary directory. A completed original survives conversion and remains available during active leases and in-flight reads. A verified original from a failed conversion is retained for one hour after failure when no session is active, and is reused on an eligible queue retry. Server restarts preserve lease and ready-file metadata in SQLite. Abandoned and expired files are removed by periodic cleanup. Real Android audio output and live CDN handoff require integration testing.

The server logs sanitized hybrid_upstream_range JSON on range validation failures. It includes the requested range, expected total when known, response status, returned range and length, and the validation reason. Body length is null for responses rejected before reading. Malformed header values, redirect targets and signed URLs are excluded.
