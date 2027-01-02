# Makucut `work.json` format, sharing, and API quick reference

This is a compact field reference for external agents that read and write Makucut works in **bring-your-own-generation (Mode A)** and **platform generation (Mode B)**. Always treat the live values from `GET /api/v1/agent/manifest` (`node "${SKILL_DIR}/scripts/makucut.mjs" manifest`) as authoritative for enums and endpoints.

> **Scope:** Makucut stores the **pre-render intermediate state** and H5 preview/review data, not a final video. Final 1080p/4K rendering and YouTube Shorts / TikTok publishing happen outside Makucut.
>
> **Keys:** never put a user provider key in a work, asset, prompt, upload, or log, and never call a legacy `creator/credentials` endpoint. A user's provider key stays on their machine (environment variable or keyrotator Keychain) for a Local Worker / local Agent. Makucut's platform keys are separate, are used only for credit-based platform generation, and are never exposed to this Skill. The legacy `billingMode: "byok"` path that relies on server-stored credentials is being removed in Phase 1.

---

## 1. Work top-level structure (`schemaVersion: 1`)

| Field | Type / values | Notes |
| --- | --- | --- |
| `schemaVersion` | `1` | Fixed at `1` |
| `id` | `wrk_<8-32 chars>` | Work ID (server-generated) |
| `revision` | positive integer | Optimistic-lock version; increments on every write |
| `title` | `string` (1–120 chars) | **Required on create**: work title |
| `mode` | `"watch"` | Watch-mode works are the only active mode (`"interactive"` is not live and returns `501`) |
| `subType` | `"mv" \| "narration" \| "hook" \| "commercial" \| "momo" \| "other" \| null` | Watch sub-type; `"narration"` is a safe default |
| `workflowOrder` | `"audio_first" \| "video_first"` | Production order: audio-first (default) or video-first |
| `genre` | `string` | **Required on create (no server default)**: genre ID; use `"other"` for unknown or custom values |
| `directorStyle` | `string` | **Required on create (no server default)**: style ID; use `"other"` for unknown or custom values |
| `aspectRatio` | `"9:16" \| "16:9" \| "1:1"` | Frame ratio; defaults to `"9:16"` |
| `outline` | `{ hook, progression, ending, notes }` | Four-part work outline. For MV see the treatment below |
| `audioMaster` | `AudioMaster` | Main voiceover, full-work BGM, and subtitle controls |
| `assets` | `AssetCard[]` | Work asset cards |
| `units` | `ProductionUnit[]` | Production units and shot sequences |

### Safe fallback (`"other"`)

`create-work` requires explicit `title`, `genre`, and `directorStyle`. If an external agent sends a `genre`, `directorStyle`, or `unit.recipe.presetId` that is not in the platform presets, the server does not return `400` for an enum mismatch. It normalizes the value to the safe fallback `"other"` and keeps the custom description in an allowed notes field.

### Style single source of truth (`mv.direction` / `mv.music`)

For MV works, `mv.direction` and `mv.music` are the **single source of truth** for visual and music style. Top-level `directorStyle` and `musicIntent` are write-compatibility inputs and read-back compatibility mirrors only; do not dual-write conflicting values.

| Top-level field (compatibility) | Canonical MV field (source of truth) | Behavior |
| --- | --- | --- |
| `directorStyle` | `mv.direction` (`values`: visual style / color / lighting / composition) | Mapped on write when `mv.direction` is not already confirmed; returned compatibly on read |
| `musicIntent` | `mv.music` (7 music-style default dimensions) | Mapped on write without overwriting confirmed `mv.music` selections; returned compatibly on read |

To avoid drift, prefer reading and updating `mv.direction` / `mv.music` directly on existing MV works.

---

## MV song and visual plan

Use the following Bash example with Node 22+, jq, a configured Creator CLI, a 15-second song and four PNGs. Confirm settings before creating. For an existing work read its revision and skip completed steps. Stop on conflict. Never replay a submission with unknown status.

The main song uses the voice slot. Store lyrics separately from style. Write all timed cues in milliseconds. Send `mvOutline` (`kind: "mv"`, `conceptSummary`, `visualMotifs`) via `patch-work`, or use the table workflow (`export-table --scope outline|units|shots` → `preflight-table` → `apply-table`). Do not send `treatment.sections` on `patch-work` (returns `400`). The server derives `outline.fountain`. Outline text alone leaves `outline.present` blocked and unit creation returns `409`. Keep each shot `endMs - startMs <= 10000` ms (`10s`); if `storyboardReviewRequired` becomes `true`, review shots and clear it via `patch-work --json '{"clearStaleStages":["storyboard"]}'`.

```bash
set -euo pipefail
mc() { node "$SKILL_DIR/scripts/makucut.mjs" "$@"; }
mc manifest >/dev/null
out=$(mc create-work --json '{"title":"Dawn","genre":"other","directorStyle":"other","subType":"mv","pipelineId":"mv_song_v1","configConfirmed":true,"musicIntent":"indie_rock"}')
w=$(jq -er .work.id <<<"$out")
rev=$(jq -er .work.revision <<<"$out")
write_mv() {
  out=$(mc "$@" --work-id "$w" --revision "$rev")
  rev=$(jq -er '.work.revision // .revision' <<<"$out")
}
write_mv patch-work --json '{"audioMaster":{"subtitles":{"scriptText":"Night\nWind\nLight\nSun\nDay"}}}'
write_mv upload-audio --kind voice --file song.wav
write_mv patch-work --json "$(jq -nc '{audioMaster:{subtitles:{cues:["Night","Wind","Light","Sun","Day"]|to_entries|map({id:("cue_mv_line_"+(.key|tostring)),text:.value,startMs:(.key*3000),endMs:((.key+1)*3000)})}}}')"
write_mv patch-work --json '{"mvOutline":{"kind":"mv","conceptSummary":"Dawn","visualMotifs":["Pier"]}}'
mc get-work --work-id "$w" --select work.mvOutline
mc state --work-id "$w" --select nextPrimaryAction | grep -x upsert-unit
write_mv upsert-unit --json '{"title":"Dawn","nodeType":"watch"}'
u=$(jq -er .unit.id <<<"$out")
shot() {
  write_mv upsert-shot --unit-id "$u" --json "$1"
  s=$(jq -er .shot.id <<<"$out")
  write_mv upload-shot --unit-id "$u" --shot-id "$s" --slot referenceFrame --file "$2"
}
shot '{"title":"Night","startMs":0,"endMs":5000,"framePrompts":{"motionType":"static","startFrame":"Pier"}}' 1.png
shot '{"title":"Sun","startMs":5000,"endMs":10000,"framePrompts":{"motionType":"action","startFrame":"Dark sky","action":"Sun rises","endFrame":"Light sky"}}' 2.png
write_mv upload-shot --unit-id "$u" --shot-id "$s" --slot endFrame --file end.png
shot '{"title":"Day","startMs":10000,"endMs":15000,"framePrompts":{"motionType":"static","startFrame":"Bright pier"}}' 3.png
mc preview-manifest --work-id "$w" | jq -e '.playable and (.subtitles.cues|length == 5) and ([.shots[].endImage.status] == ["missing","ready","missing"])'
job=$(mc export-video-pack --work-id "$w" --revision "$rev" --select job.id)
mc wait-job --job-id "$job"
```

For an action shot use `--slot endFrame` on that shot only. Check the exported pack for three first images and only one `endFramePath` on the middle shot.

**Optional platform song instead of upload.** Check that CLI help explicitly supports song mode. Older versions of `generate-music` always request BGM. Quote with `mc quote --json '{"capability":"music","count":1,"mode":"platform"}'`. Only after explicit cost approval, replace the upload with `mc generate-music --work-id "$w" --revision "$rev" --execution-mode platform --json '{"kind":"song","musicStylePrompt":"Indie rock","confirmPlatform":true}'`. Reuse saved lyrics. Wait for success, read back the song and refresh `rev` with `get-work --select work.revision` before timing. Local Worker music targets BGM. Never switch to platform automatically.

**Low-level compatibility.** For `generate-audio` with `kind: "song"`, first quote one music generation and obtain explicit approval. Only then include `"confirmPlatform":true` in the JSON. The CLI consumes this boolean locally. A quote alone does not confirm. Missing or false confirmation returns `needs_platform_confirmation` with no generation request. On cancellation stop. On timeout or failure check the original job or work before any new approval. Never resubmit automatically or substitute BGM. Older CLIs may submit directly without this check.

## 2. `audioMaster` (voiceover / BGM / subtitles)

```json
{
  "voice": {
    "source": "none",
    "file": null,
    "durationMs": 0,
    "voicePresetId": null
  },
  "bgm": {
    "enabled": true,
    "source": "none",
    "file": null,
    "prompt": "",
    "fadeInMs": 800,
    "fadeOutMs": 1200,
    "volume": 35
  },
  "subtitles": {
    "enabled": true,
    "scriptText": "First line\nSecond line",
    "cues": [
      {
        "id": "cue_01JFK9A0B1C2D3E4",
        "startMs": 0,
        "endMs": 3000,
        "text": "First line",
        "unitId": "uni_01JFK9A0B1C2D3E4"
      }
    ]
  }
}
```

Key constraints:

- **Disable BGM (`noBgm`)**: set `audioMaster.bgm.enabled` to `false`.
- **Disable subtitles (`noSubtitles`)**: set `audioMaster.subtitles.enabled` to `false`.
- **BGM fades and volume**: `fadeInMs` / `fadeOutMs` are non-negative integer milliseconds; `volume` is an integer from `0` to `100`.
- **Subtitle timeline `cues[]`**:
  - `id` must match `cue_<8-32 chars>`;
  - `startMs >= 0` and `endMs > startMs`;
  - `text` is 1–200 characters;
  - the list must be sorted by ascending `startMs` and must not overlap (each `startMs >=` the previous `endMs`).

---

### 2a. Subtitles and alignment

- **Bring exact timestamps.** When the manifest's `features.externalSubtitleCuesSupported` is true, update `audioMaster.subtitles` with `patch-work`, optionally including `enabled`, `scriptText`, and `cues`. Passing `cues` replaces the full timeline and validates against the cue rules; up to 5,000 cues are allowed. This costs 0 platform credits and uses milliseconds.
- **Assign subtitles by shot yourself.** If you already have a script, call `generate-subtitles` with `source: "script"`; when shots exist, time is assigned per shot at 0 platform credits. The synchronous response is `{ subtitles, revision }`; read it back, adjust cues, and write them again.
- **Generate voiceover and subtitles in one call.** Use `generate-audio` with `kind: "voice"`, `includeSubtitles: true`, and `scriptText`. The audio track and cues are written in the same revision. Omit `voicePresetId` for the default voice, or pass a CosyVoice voice ID that supports timestamps in the selected region.
- **Transcribe an existing recording.** Upload a separate voiceover, then call `generate-subtitles` with `source: "voice"`. Add `preserveScriptText: true` to keep an existing script; timed cues still come from the recording. If no script exists, recognized text is written.
- **Local DashScope ASR → upload SRT (0 credits, 0 ASR quota).** Run DashScope ASR locally on your machine to produce an `.srt` file, then preview and apply it with `preflight-srt --work-id <id> --file <path.srt>` → `save-srt --work-id <id> --file <path.srt> --revision <n> --digest <digest> --save-draft` (do not enter timestamps manually).
- **Voice generation** is quoted as `voice_line` (show the current quote’s `finalCredits` and obtain approval before submitting). The legacy DashScope BYOK path is being removed; for local voice, generate on your machine and upload the audio instead. **ASR transcription** costs no credits but consumes the account's ASR quota (see 2b). Both return `202 { job, replayed }`; use `wait-job` until success, then read `get-work --select work.audioMaster`. Generated MP3 files are available at `GET /api/v1/works/:workId/media/<voice.file.fileId>.mp3` with work authorization.
- SRT can be converted to cues for import or standalone rendering. When merging multiple voice segments, convert each segment's timestamps to the global timeline first and resolve adjacent overlaps.

```json
{
  "audioMaster": {
    "subtitles": {
      "enabled": true,
      "scriptText": "The key is on the cabinet.",
      "cues": [{ "id": "cue_import0001", "startMs": 100, "endMs": 1600, "text": "The key is on the cabinet." }]
    }
  }
}
```

### 2b. ASR quota, `402`, and credit packs

Subtitle transcription (`generate-subtitles` with `source: "voice"` / `"video"`) calls a third-party cloud ASR service. It **does not consume platform credits, but consumes cumulative ASR quota**:

- Each account gets 10 free uses. After that, every US$1 of credit-pack purchases adds 7 uses, based on the actual USD amount paid.
- Quota is cumulative and does not reset daily. Free uses are consumed before purchased uses. Platform mode and the legacy server-side BYOK path consume this quota; the delegation token still needs the `voice_line` capability. A fully local ASR pipeline does not use Makucut's quota.
- **Do not poll or proactively show the remaining quota.** Studio does not show it proactively, and agents must not query it during normal flow or report it in delivery summaries. Query it only when the user explicitly asks or when diagnosing a `402`.

Query command:

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota
```

This maps to `GET /api/v1/billing/asr-quota`. Example response:

```json
{
  "freeQuota": 10,
  "freeUsed": 10,
  "freeRemaining": 0,
  "paidRemaining": 7,
  "totalRemaining": 7,
  "updatedAt": "2026-12-06T00:00:00.000Z"
}
```

When quota is exhausted, `POST /api/v1/works/:workId/subtitles/generate` returns `402 INSUFFICIENT_CREDITS`. The error context includes `reason`, `feature`, `freeRemaining`, `paidRemaining`, `catalogEndpoint`, and `checkoutEndpoint`:

```json
{
  "error": {
    "code": "INSUFFICIENT_CREDITS",
    "message": "ASR 转字幕次数已到限额，购买积分包后可恢复额度。",
    "reason": "asr_quota_exhausted",
    "feature": "asr",
    "freeRemaining": 0,
    "paidRemaining": 0,
    "catalogEndpoint": "/api/v1/payments/catalog",
    "checkoutEndpoint": "/api/v1/payments/checkout"
  }
}
```

Tell the user that the ASR subtitle quota is exhausted and that purchasing a credit pack restores it. You can use the `catalogEndpoint` and `checkoutEndpoint` from the error context. Do not automatically retry the same request. To purchase:

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" payments-catalog
node "${SKILL_DIR}/scripts/makucut.mjs" create-checkout --sku <id> --return-url /me
```

- `payments-catalog` → `GET /api/v1/payments/catalog`, returns `{ enabled, skus }`; each SKU contains `id`, `label`, `credits`, `amountCents`, and `currency`.
- `create-checkout` → `POST /api/v1/payments/checkout` with body `{ "sku": "<id>", "returnUrl": "/me" }`. The CLI automatically adds `Idempotency-Key` and `Origin` (defaults to the current API origin; override with `--origin <url>`). It returns `{ orderId, checkoutUrl }`.
- Give `checkoutUrl` to the user and let them pay in the browser. **Never automate payment, and never ask for or fill in card details.**

> The API may return localized error messages. Treat `code`, `reason`, and the other structured context fields as authoritative.

## 3. `assets[]` (asset cards)

`assets[]` allows **only four `kind` values**:

- `character`
- `scene`
- `prop`
- `sfx`

> **Important:** **Never** create a `kind: "bgm"` asset card. Background music is managed by `audioMaster.bgm` (full work) or `unit.bgmOverride` (unit override).

### Character turnaround

A character turnaround (角色三视图) is **one landscape image per character**. Show the same person three times in a single row, full-length and at matching scale, facing front, in true profile, and from behind. Check identity, proportions, hair, costume, footwear, framing and alignment across the sheet. A single portrait, a group photo or three loose files fails this check. Count each candidate sheet once, even when a view fails. Keep historical costs separate.

On the legacy interface, upload the complete sheet once as `--role front` and verify the actual image and its character binding. Leave legacy side/back files intact unless migration is explicitly authorized. When the interface changes, verify the current upload contract. The table lists accepted API values only.

Allowed `role` values when uploading files for each `kind` (the CLI accepts `--role` or `--view`; when `--role` is omitted, it infers the default from `asset.kind`):

| `asset.kind` | Allowed `role` | CLI default `role` | File types |
| --- | --- | --- | --- |
| `character` | `front`, `side`, `back` | `front` | Images (PNG / JPEG / WebP) |
| `scene` | `primary`, `extra` | `primary` | Images (PNG / JPEG / WebP) |
| `prop` | `primary` | `primary` | Images (PNG / JPEG / WebP) |
| `sfx` | `audio` | `audio` | Audio (single effect ≤ 30 seconds) |

---

## 4. `units[]` (production units) and `shots[]` (shots)

### Production unit (`ProductionUnit`)

- `id`: `uni_*`
- `title`: unit title (1–120 chars)
- `outline`: outline for this segment
- `script`: dialogue / voiceover script for this segment
- `recipe`: `{ presetId: string | null, customNote: string }` (single-layer visual recipe; custom recipes use `presetId: null`, and unknown IDs are treated as custom)
- `bgmOverride`: `{ mode: "inherit" | "custom" | "mute", file: MediaFileRef | null, fadeInMs, fadeOutMs, volume }`
- `nodeType`: currently fixed to `"watch"`; `flow: { nodeType: "watch", nextUnitId: string | null }`

### Shot (`Shot`)

- `id`: `sht_*`
- `title`: shot title (≤ 120 chars)
- `startMs` / `endMs`: non-negative integer milliseconds, strictly `endMs > startMs`
- `visualNotes`: visual description
- `params`:
  ```json
  {
    "action": "subject action",
    "framing": "framing",
    "camera": "camera movement",
    "color": "color tone",
    "lighting": "lighting",
    "overrides": [{ "key": "custom_key", "value": "custom_value" }]
  }
  ```
- `assetIds`: referenced asset-card IDs (`ast_*`)
- `prompt`: shot image description (optional in bring-your-own-generation mode; may contain your own description)
- `framePrompts`: when provided, include `motionType` and `startFrame`. For `action` include the action description. Use `endFrame` for the last image prompt.
- `referenceFrame`: `{ startFrame: MediaFileRef | null, endFrame: MediaFileRef | null }`
- `videoClip`: `MediaFileRef | null`

---

## 5. Media upload endpoints and size limits (all 0 credits)

All media uploads use `multipart/form-data`. The CLI should send the current revision; if both `If-Match` and the form `revision` are sent, they must match. `upload-shot`, `upload-asset`, and `upload-audio` can omit `--revision`; the CLI then calls `GET /api/v1/works/:workId` to fetch the latest revision before uploading. The server validates magic bytes, MIME type, and size limits:

| Category | Supported formats | Per-file limit | Endpoint and key form fields |
| --- | --- | --- | --- |
| Shot reference frame | PNG / JPEG / WebP | **≤ 10 MiB** | `POST /api/v1/works/:workId/units/:unitId/shots/:shotId/upload` (`file`, `slot=referenceFrame` for first or `slot=endFrame` for last) |
| Shot short video | MP4 / WebM | **≤ 20 MiB** | `POST /api/v1/works/:workId/units/:unitId/shots/:shotId/upload` (`file`, optional `slot=videoClip`) |
| Asset-card image | PNG / JPEG / WebP | **≤ 10 MiB** | `POST /api/v1/works/:workId/assets/:assetId/upload` (`file`, `role`, optional `replaceFileId`) |
| Asset-card sound effect | MP3 / WAV / M4A / OGG / WebM | **≤ 20 MiB** (≤ 30s) | `POST /api/v1/works/:workId/assets/:assetId/upload` (`file`, `role=audio`) |
| Full-work voiceover or MV song (voice) / BGM | MP3 / WAV / M4A / OGG / WebM | **≤ 20 MiB** | `POST /api/v1/works/:workId/audio/upload` (`file`, `kind=voice\|bgm`) |

An end frame changes only the last image and revision, preserving stale status. After a first frame or video clip is uploaded, the server realigns that shot's `renderedInputHash` (clearing the `stale` state) and increments the work `revision`.

---

## 6. Concurrency control and idempotency headers

- **Optimistic locking:** after every draft-body or asset change, use the revision returned by the server. For requests with version constraints, the CLI writes both `If-Match` and `revision` in the body or form. On `409 REVISION_CONFLICT`, read `currentRevision` from the error context or call `get-work`, merge, and retry.
- **Idempotency keys:** billing and async generation endpoints (`generate-*`, `split-units`, `refine-outline`, `submit-candidate`, `export-video-pack`, `create-checkout`) require a unique `Idempotency-Key` (the CLI generates a UUID automatically).
- **Job terminal states and reconciliation:** poll async jobs with `GET /api/v1/jobs/:jobId`. Terminal states are `succeeded` / `failed` / `cancelled`. On `pending_reconcile`, stop waiting immediately and ask the user to verify manually; never resubmit automatically.

---

## 7. Export packs, wall listing, and sharing (0 credits)

> **Publishing and share slots:** publishing requires all shots complete. A work is unpublished until published; each published draft occupies one share slot. Team collaboration and external read-only review links do not occupy share slots; wall works are exempt, public, and must have no access code. Non-members cannot share unfinished works.

### `export-video-pack` (`POST /api/v1/works/:workId/export/video-pack`)

- Optional fields: `includeRawAudio` (boolean), `includeSubtitles` (boolean).
- Returns an async `job` (`202`). After `wait-job` succeeds, download `video-pack.zip` from `GET /api/v1/works/:workId/export/video-pack/:jobId/download`.

### `export-review-mp4` (local 0-credit review renderer)

- Runs locally on the host with `ffmpeg`/`ffprobe` (never inside Cloud Run API) from `--pack <video-pack.zip>` or `--work-id <wrk_...>`.
- Outputs 720p H.264 + AAC `faststart` MP4 with watermark (`--watermark`), shot badge, real-time timecode, optional subtitles (`--no-subtitles` to disable), and voice/BGM mix. Automatically falls back to pure-Node PNG `overlay` when `ffmpeg` lacks `drawtext`.

### Transfer an editable draft between sites

Set the source and target origins and delegation credentials independently. Pass
`--source-config` and `--target-config` for private connection files, or use
`MAKUCUT_SOURCE_TOKEN` and `MAKUCUT_TARGET_TOKEN` with the corresponding base URLs.
An omitted site falls back to the configured site or `https://makucut.com`.
Shared environment credentials apply to `MAKUCUT_BASE_URL` or the default site.
The source delegation needs read access to the source work. The target delegation
needs permission to create a work and read it back for verification.

```sh
node "$SKILL_DIR/scripts/makucut.mjs" transfer-work --work-id "$SOURCE_WORK_ID" \
  --source-base-url "$SOURCE_ORIGIN" --target-base-url "$TARGET_ORIGIN" --out ./work-bundle
```

The separate steps are `export-work --work-id <source id> --out <dir>`,
`import-work --bundle <dir>`, and `verify-work --bundle <dir> --work-id <target id>`.
An interrupted import can resume with the same bundle. The target skips media
whose SHA-256 and size already match, then creates an editable draft when every
file is present. The report includes the target work ID, remapped references, and
any mismatched fields or files. Transfer uses zero generation credits.
An inconsistent report returns exit code `2` and `ok: false` with
`TRANSFER_INCONSISTENT`. The error includes the target work ID and mismatch
details even with `--quiet` or `--select`.

### `submit-candidate` (`POST /api/v1/works/:workId/candidates`)

- Optional field: `notes` (string; version or publish/wall recommendation).
- The delegation token must have `canSubmitCandidate: true`. Returns `release.releaseId`, `release.previewUrl`, and `deduplicated`.
- The host in `previewUrl` / `playUrl` comes from the server's `MAKUCUT_PUBLIC_ORIGIN` (defaults to `https://makucut.com` when unset).

### `update-sharing` (`PATCH /api/v1/works/:workId/sharing`)

> `visibility` values are link-permission internals. Product-wise a published link may be key/no-key; an external read-only link for an unfinished draft is member-only, no-login, read-only, and does not occupy a share slot. Wall works must have no access code and do not expire with share links.

Exact request-body structure (`UpdateSharingRequestSchema`):

| Field | Type / values | Required |
| --- | --- | --- |
| `visibility` | `"h5_only" \| "public_materials" \| "code_materials"` | **Required** (never `"public"`) |
| `allowDownloadAndCopy` | `boolean` | **Required** (defaults to `false` when using the CLI `--visibility` shortcut) |
| `consentConfirmed` | `boolean` | Must be explicitly `true` when `allowDownloadAndCopy: true` |
| `accessCode` | `string` (4–32 characters, no spaces) | **Required** when `visibility: "code_materials"` |

CLI shortcuts:

```bash
# H5 playback page only
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility h5_only

# Public materials with download/fork enabled
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility public_materials --allow-download --consent-confirmed

# Access-code-protected materials
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility code_materials --access-code 8842
```

---

## 8. Mode B (platform generation) required fields

| CLI command | Endpoint | Required fields | Common optional fields |
| --- | --- | --- | --- |
| `quote` | `POST /api/v1/billing/quote` | `capability`, `count` (1–100) | `mode` (`"platform"`; `"byok"` is legacy server-side billing), `workId`; video quotes also take `tier` (default `"basic"`), `resolution` (`480p/720p/1080p`), `durationSeconds` (2–12, default 6) |
| `generate-ideas` | `POST /api/v1/ideas/generate` | `prompt`, `genre` (may be `"other"`) | `mode` (`"watch"`), `subType` |
| `refine-outline` | `POST /api/v1/works/:workId/outline/refine` | `instruction` | `billingMode`, `quote` |
| `split-units` | `POST /api/v1/works/:workId/split-units` | None (empty object `{}` is fine) | `targetUnitCount` (1–20), `replaceExisting` |
| `generate-subtitles` | `POST /api/v1/works/:workId/subtitles/generate` | `source` (`"outline" \| "script" \| "voice"`) | `language` (default `"zh"`), `preserveScriptText` (keep the script when transcribing a recording) |
| `generate-assets` | `POST /api/v1/works/:workId/assets/generate-batch` | None (empty object defaults to `scope: "missing"`) | `scope` (`"missing" \| "all"`), `assetIds` |
| `generate-shots` | `POST /api/v1/works/:workId/units/:unitId/shots/generate` | `mode` (platform mode uses `"storyboard_only"` or `"frames_only"`, in two steps) | `scope` (`"missing" \| "stale_and_missing" \| "all"`), `shotIds`, `instruction` |
| `generate-audio` | `POST /api/v1/works/:workId/audio/generate` | `kind` (`"voice" \| "bgm" \| "song"`) | `musicStylePrompt`, `lyrics`, `prompt`, `durationMs`, `voicePresetId`; pass `includeSubtitles: true` and `scriptText` to produce a synchronized timeline |
| `asr-quota` | `GET /api/v1/billing/asr-quota` | None | Only call when the user asks or when diagnosing a `402` |
| `payments-catalog` | `GET /api/v1/payments/catalog` | None | Returns `{ enabled, skus }` |
| `create-checkout` | `POST /api/v1/payments/checkout` | `sku`, `returnUrl` (same-origin absolute path; CLI default `/me`) | `origin` header (defaults to the current API origin) |

`capability` enum: `creative_ideas | creative_script | asset_image | shot_frame | voice_line | music | sfx_audio | video_clip`.

> **Platform mode splits shots in two steps:** first run `generate-shots --json '{"mode":"storyboard_only","scope":"missing"}'` for text, then run `{"mode":"frames_only","scope":"missing"}` for first-frame reference images. Get separate valid quotes for `creative_script` and `shot_frame`. Confirm each scope and its `finalCredits` with the user before submission. Passing `storyboard_and_frames` in platform mode returns `400` (`PLATFORM_SHOTS_COMBINED_NOT_SUPPORTED`); the combined mode is available only through the legacy server-side BYOK path, which is being removed. Do not use it for new work.

> **Membership and credit packs:** platform generation is quoted in credits. Credit packs are one-time utility purchases. Membership is Free / Creator / Studio; Creator and Studio are **monthly recurring subscriptions** (US$9.90/month and US$19.90/month) that auto-renew until canceled, with access through the current billing period. `membership_passes` are manual/comp grants only. Membership does **not** include consumable credits; platform generation is still billed against credit packs. Membership is planned but **not yet purchasable**. Do not promise specific limits, unlimited generation, or that membership is on sale.

---

## 9. Headless delegation tokens (`POST /api/v1/creator/delegations`)

Tokens can be issued graphically in Studio → account drawer → Agent Delegation. For local development or when a primary account session is available, call `POST /api/v1/creator/delegations` directly. Delegation tokens cannot issue nested delegations.

To allow only Mode A (read/write + 0-credit uploads, with platform billing physically disabled), use this exact permission set:

```json
{
  "label": "mode-a-uploader",
  "workOps": ["read", "write"],
  "workIds": null,
  "capabilities": [],
  "allowedModes": ["byok"],
  "canSubmitCandidate": true,
  "expiresInHours": 168
}
```

- With `capabilities: []` and no `"platform"` mode, every platform billing endpoint returns `403 DELEGATION_FORBIDDEN`, which physically prevents accidental charges.
- `allowedModes: ["byok"]` is a **legacy billing marker**. It only disables platform credit charges; it does not authorize Makucut to store the user's provider key. The key stays local, and uploads still use this delegation token or (after the protocol ships) a scoped Worker Token.
- When the Worker Token protocol is available, prefer it for a Local Worker: bind it to the account and `workIds`, grant only `jobs:claim`, `jobs:heartbeat`, `assets:upload`, and `preview:write` (plus `candidates:submit` only with explicit user consent). It cannot manage keys, wallets, payments, delegations, final render, or publishing.

### Agent operation, local-worker bridge, and playback feedback

Use `--output json` to read a single stdout object. Write responses include an
`operation` receipt with the before and after revisions, touched work paths,
entity IDs, validation findings, and the next pipeline action. Inspect
`error.code`, `error.fieldPath`, and `error.retryPolicy` on failure. A revision
conflict requires reading and merging the latest draft. A pending reconciliation
requires manual review of the existing job.

- **`configConfirmed` order and `WORKFLOW_PREREQUISITE_REQUIRED`:** Confirm configuration (`"configConfirmed": true` on `create-work` or `patch-work`) **before** writing outline/text or creating units. HTTP `409 WORKFLOW_PREREQUISITE_REQUIRED` indicates a missing prerequisite (unconfirmed config, missing `real_audio` / `timed_subtitles` in `audio_first`, or pending `storyboardReviewRequired`). Run `state --work-id <id> --output json` (or read `details.missingPrerequisites` / `details.redirectStageId`), complete the prerequisite, refresh `revision`, and retry.
- **`audioPreferences` fields and normalization:** `{ "voiceMode": "dialogue" | "narration_only" | "none", "voiceEnabled": boolean, "captionsEnabled": boolean, "bgmEnabled": boolean }`. Server canonicalization: under `audio_first`, `narration` normalizes `voiceMode` to `"narration_only"` (or `"none"`) and `voiceEnabled` to `false`, while `mv` normalizes to `voiceMode: "none"`, `voiceEnabled: false`, `bgmEnabled: false`; under `video_first`, `"dialogue"` forces `voiceEnabled: true`, `"none"` forces `voiceEnabled: false` and `captionsEnabled: false`, and `"narration_only"` preserves `voiceEnabled` (default `true`) and defaults `captionsEnabled` to `voiceEnabled`.
- **Local Worker setup:** see the `makucut-local-worker` Skill (`npx skills add makucut/skills`, select `makucut-local-worker`) for Worker installation and credential configuration.

**Minimal local-text bridge (`needs_local_text` → Worker `basic-text` → JSON check → `--local-result-file`):**

```bash
step=$(node "${SKILL_DIR}/scripts/makucut.mjs" generate-outline --work-id "$W" --revision "$REV" --execution-mode local-worker --json '{"instruction":"1-minute rainy reunion"}' --output json)
jq -e '.data.status == "needs_local_text"' <<<"$step" >/dev/null
jq -n --argjson s "$step" '{
  promptTier: "basic",
  outputSchemaVersion: 1,
  basicPrompt: $s.data.basicPrompt,
  workId: $s.workId,
  revision: $s.revision,
  subject: "generate-outline"
}' > outline-req.json
node "$LOCAL_WORKER_CLI" basic-text outline-req.json > outline-res.json
jq -e 'type == "object" and (.outline | type == "object" and (.hook | type == "string" and length > 0))' outline-res.json >/dev/null
node "${SKILL_DIR}/scripts/makucut.mjs" generate-outline --work-id "$W" --revision "$(jq -r .revision <<<"$step")" --local-result-file outline-res.json --output json
```

**Targeted local queue run (avoid hanging when no daemon Worker is running):**

```bash
queued=$(node "${SKILL_DIR}/scripts/makucut.mjs" render-shot-frames --work-id "$W" --unit-id "$U" --revision "$REV" --execution-mode local-worker --no-wait --json '{"scope":"missing"}' --output json)
JOB_ID=$(jq -er '.job.id' <<<"$queued")
node "$LOCAL_WORKER_CLI" run --once --work-id "$W" --job-id "$JOB_ID"
node "${SKILL_DIR}/scripts/makucut.mjs" wait-job --job-id "$JOB_ID" --output json
node "${SKILL_DIR}/scripts/makucut.mjs" get-work --work-id "$W" --output json
```

Run `state --work-id <id> --output json` for the current revision, playback
readiness, blockers, warnings, and next action. Run
`preview-manifest --work-id <id> --output json` for ordered shot timing and
readable media bindings. The manifest's relative media paths use normal work
access. Blockers can be resolved by uploading the missing media or saving timing
and subtitle edits, then reading state again.

### Commercial visual settings

Read `mv-presets --pipeline-id visual_led_v1` and the current work revision first. Check `modeCards.supportedVisualOps` and the target site's field support. Keep the work type.

| Operation | CLI payload | Fields |
| --- | --- | --- |
| `unitVisual` | `patch-unit` → `mvVisual` | `look`, `color`, `lighting`, `composition` |
| `shotParams` | `patch-shot` → `mvParams` | `look`, `color`, `lighting`, `composition`, `framing`, `depthOfField`, `camera` |

Use `look` for visual style, `composition` for layout and `framing` for shot size. Send only changed fields. Structured settings take precedence over same-key plain text. For a catalog card use `mode: "card"` with its `id` and `version` after checking the field and level. Do not send a bare ID.

Examples for `--json` (supply IDs and the latest `--revision` separately):

- Unit style: `{"mvVisual":{"look":{"mode":"custom","text":"natural daylight photography"}}}`
- One shot: `{"mvParams":{"look":{"mode":"custom","text":"abstract woven shapes"},"composition":{"mode":"custom","text":"subject in the left third"}}}`
- Restore only the shot style: `{"mvParams":{"look":{"mode":"inherit"}}}`. Composition stays unchanged. Use `{"mvParams":{"look":{"mode":"off"}}}` to disable style inheritance.

Each field resolves independently from shot to unit to work. After saving, read the new revision and check `effectiveSettings` and both frame prompts in `reference-prompts` against a fresh `prepare-frames` pack. Check an adjacent shot too. If the site rejects a field, stop and report it. Do not overwrite the work style.

For MV cards, export the units or shots table instead. Edit the target unit's `visual.look` or shot's `params.look` / `params.composition`, preserve timing and other rows, then preflight and confirm the reviewed document and digest.
