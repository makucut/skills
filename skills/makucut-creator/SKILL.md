---
name: makucut-creator
description: Create and edit the pre-render intermediate state of short-form videos on Makucut (码酷卡) headlessly via the Agent API. Use when the user asks to create a Makucut MV, narration, or hook; upload local storyboards, images, audio, or clips (0 credits); generate ideas, outlines, units, assets, shots, subtitles, and audio through the platform API; or export a video pack for external final rendering.
---

# Makucut Creator Skill

Makucut is a **pre-render creative tool**. Its value is the intermediate state before a final video: idea → Fountain outline → production units → shot recipes → first/last frames → voice, BGM, and subtitles → H5 preview and review → video pack. **Final 1080p/4K rendering, color grading, mixing, and publishing to YouTube Shorts / TikTok happen outside Makucut.** Makucut is not a final-video host or CDN.

You can combine two modes for different stages of the same work:

- **Local generation / BYOK:** use an authorized Local Worker for text, music, or image generation on the user's machine, then upload the text, media, and existing subtitle timelines to Makucut. Direct upload and draft preview cost **0 platform credits**; upstream usage is billed by each provider. The user's provider key stays local (environment variable or keyrotator Keychain) and is used by a Local Worker or local Agent. **Never ask the user to upload, paste, or store a provider key on the Makucut website or server.**
- **Platform generation:** use the available text, music, and image models. Video generation is unavailable on both paths. You can still upload existing video clips and transcribe their audio for subtitles. Makucut uses its own platform provider keys and deducts credits at the quoted price. Works use the same work IDs, job polling, and asset reads. Confirm available capabilities from the dynamic manifest and quote.

> **Legacy BYOK billing mode:** the current API still has a `billingMode: "byok"` path that relies on server-stored creator credentials (`creator/credentials` / `CREATOR_CREDENTIALS_MASTER_KEY`). It is **legacy and being removed in Phase 1**. Do not use it for new work and do not present it as the recommended BYOK path. The supported BYOK path is local generation plus 0-credit upload.

> **Membership:** Makucut membership is Free / Creator / Studio. Paid membership is a **monthly recurring Creem subscription** (Creator US$9.90/month, Studio US$19.90/month) that auto-renews until canceled; cancellation keeps access through the current billing period, and a 7-day grace follows a failed payment before downgrade to Free. `membership_passes` exist only for manual/comp grants; credit packs remain one-time purchases. Membership does **not** include consumable credits; platform generation is still billed against credit packs. Membership is **not on sale yet**. Do not promise purchasable membership, specific limits/credits, or unlimited generation.

## Guide a first-time MV creator

Start with what is already done, one recommended next step and why it helps. Say what changes, what stays intact and what it costs. Ask at most one question when a choice is needed. Keep IDs, shell setup and credentials out of the conversation. Use the private connection prompt for authentication.

Check `<command> --help` offline first. It describes this client only. For online work, check the site's manifest and MV catalog, then the account's permissions and the quote for the chosen scope. Never infer a price from a card, membership or a previous job. Stop before any unapproved charge. If a command or feature is missing, explain the gap. Never substitute direct upload or switch to a paid platform.

**One idea.** Read `mv-presets` and compare only current names, descriptions and examples. Keep the creator's explicit choices. Offer one direction and explain why it fits. Do not save a selection, promise its effect on existing shots or start generation during comparison. Example when the catalog includes 西窗烛影 and the creator has described a rainy reunion:

> 你已经定下了雨夜重逢的主题。我建议先看看「西窗烛影」，它用青黛色暗部衬托暖烛光，适合隔窗等人的场景。现在只看介绍，不改作品，也不扣积分。你想把重逢安排在窗前吗？

**Finished song.** Offer a candidate upload first. Require `mv-v5.1` with `recordings` and verify the work before writing. After upload, identify the take and offer a local preview. Wait for explicit approval before adoption. Explain the timing review for a replacement and the subtitle clearing for an instrumental. Example after a vocal candidate upload:

> 新歌已经放进候选，原曲和歌词都没变。我建议先下载试听，听听第二遍副歌是不是你要的版本。试听和采用都不扣平台积分。只有你确认采用才会换歌，之后要重新核对歌词时间。现在先听这一版吗？

## Workflow client

Use the CLI when a terminal is available. In a chat-only client, use the same workflow tools through `@makucut/mcp` when the integration exposes them. This CLI also keeps the lower-level API commands for individual edits.

| Workflow | What it does |
| --- | --- |
| `generate-ideas` | Generate idea cards from a brief |
| `generate-outline` | Refine the selected work's outline |
| `build-assets` | Create asset cards, generate their images, or upload from local paths |
| `generate-subtitles` | Create a narration script and cues, or transcribe existing voice audio |
| `generate-music` | BGM by default. Use explicit song mode for a confirmed platform MV song or upload existing audio |
| `split-shots` | Turn the outline into production units and shots, or generate shots for an existing unit |
| `render-shot-frames` | Generate the opening and ending frames for selected shots |
| `deliver-work` | Export a Video Pack and return Studio and preview links. An immutable preview requires explicit candidate submission |

Pass `--execution-mode auto` to use the active membership and site settings. New local execution requires an active paid plan, positive Worker concurrency, the site switch and explicit `localWorkerAccess.eligible=true`. If access is missing or denied, offer manual text or upload existing files. Do not call a model automatically. The server checks authorization again at job creation, claim and media dispatch. The platform path uses credits for metered operations. Ask the user to approve metered work using a quote before proceeding. For platform ASR, explain the quota cost and obtain explicit approval even though the credit cost is zero. Auto never switches to platform billing. After approval set `--execution-mode platform` and include `"confirmPlatform":true` in the JSON payload, or `--execution-mode local-worker` to require member execution. A failed or timed-out local job requires inspection before any resubmission.

For local text, a command can return `status: needs_local_text` with a `promptTier: basic` prompt and output format. Use the authorized Worker (`makucut-local-worker` Skill — install via `npx skills add makucut/skills` and select `makucut-local-worker`; see that Skill for Worker setup) for this step. For `needs_manual_text`, let the user supply text. Repeat the command with `--local-result-file output.json` and the original `--revision` when editing a work. Preserve results on conflict. Local ideas can seed a work through `create-work`. Local outlines, shots and subtitle scripts are written using existing editing endpoints. This client rejects `platform_engine` as unavailable.

Minimal local text bridge (`needs_local_text` → Worker `basic-text` → validate → rerun with `--local-result-file` and original `--revision`):

```bash
# 1) Run the workflow command; capture workId, revision, and prompt fields on needs_local_text
step=$(node "${SKILL_DIR}/scripts/makucut.mjs" split-shots --work-id "$WORK_ID" --revision "$REV" --execution-mode local-worker --output json)
jq -e '.data.status == "needs_local_text"' <<<"$step" >/dev/null

# 2) Build the Worker basic-text input JSON and run Worker basic-text (stdout is model JSON)
jq -n --argjson s "$step" '{
  promptTier: "basic",
  outputSchemaVersion: 1,
  basicPrompt: $s.data.basicPrompt,
  workId: $s.workId,
  revision: $s.revision,
  subject: "split-shots"
}' > basic-text-req.json
node "$LOCAL_WORKER_CLI" basic-text basic-text-req.json > basic-text-out.json

# 3) Parse and validate JSON structure before accepting (never treat parse/schema failure as success)
jq -e 'type == "object" and (.units | type == "array" and length > 0)' basic-text-out.json >/dev/null

# 4) Re-run the original Creator command with --local-result-file and the original --revision
node "${SKILL_DIR}/scripts/makucut.mjs" split-shots --work-id "$WORK_ID" --revision "$(jq -r .revision <<<"$step")" --local-result-file basic-text-out.json --output json
```

Minimal local queue pairing (when no daemon Worker is running, default wait will hang):

```bash
# 1) Enqueue without blocking, then claim only this work/job with Worker run --once
queued=$(node "${SKILL_DIR}/scripts/makucut.mjs" render-shot-frames --work-id "$WORK_ID" --unit-id "$UNIT_ID" --revision "$REV" --execution-mode local-worker --no-wait --json '{"scope":"missing"}' --output json)
JOB_ID=$(jq -er '.job.id' <<<"$queued")
node "$LOCAL_WORKER_CLI" run --once --work-id "$WORK_ID" --job-id "$JOB_ID"

# 2) Poll completion and read back the updated work/revision
node "${SKILL_DIR}/scripts/makucut.mjs" wait-job --job-id "$JOB_ID" --output json
node "${SKILL_DIR}/scripts/makucut.mjs" get-work --work-id "$WORK_ID" --output json
```

**Configuration order (`configConfirmed`) and `audioPreferences`:**

- Confirm work configuration (`"configConfirmed": true` in `create-work` or `patch-work`) **before** writing outline/text or splitting units.
- If a write returns `409 WORKFLOW_PREREQUISITE_REQUIRED`, inspect `state` (or error `details.missingPrerequisites` / `details.redirectStageId`), complete the missing prerequisite (for example `patch-work --json '{"configConfirmed":true}'`, or uploading `real_audio` + `timed_subtitles` in `audio_first` works), refresh `revision`, and retry.
- `audioPreferences` takes `voiceMode` (`"dialogue" | "narration_only" | "none"`) and booleans `voiceEnabled`, `captionsEnabled`, `bgmEnabled`. The server normalizes them by `subType` and `workflowOrder`: under `audio_first`, `narration` normalizes `voiceMode` to `"narration_only"` (or `"none"`) and `voiceEnabled` to `false`, while `mv` normalizes to `voiceMode: "none"`, `voiceEnabled: false`, `bgmEnabled: false`; under `video_first`, `"dialogue"` sets `voiceEnabled: true`, `"none"` sets `voiceEnabled: false` and `captionsEnabled: false`, and `"narration_only"` defaults `captionsEnabled` to `voiceEnabled`.

Use `--file` or `filePath` for uploads. With an upgraded Worker and configured music preset, member music generation can run on-device. A local audio upload remains available when music generation is unavailable. Local subtitle transcription currently uses a voice track. Explicit platform execution supports video-source ASR.

Example:

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" generate-outline --work-id "$WORK_ID" --execution-mode auto --json '{"instruction":"Keep the story under one minute"}'
node "${SKILL_DIR}/scripts/makucut.mjs" render-shot-frames --work-id "$WORK_ID" --unit-id "$UNIT_ID" --json '{"scope":"missing"}'
```

## Install, script path, and authentication

- **Recommended install** (updatable): `npx skills add makucut/skills`, then select `makucut-creator`. Add `-g` to install for all projects. Use the actual installed skill directory as `SKILL_DIR`.
- **Fallback package:** `GET ${MAKUCUT_BASE_URL}/api/v1/agent/skill.zip` (or read `${MAKUCUT_BASE_URL}/api/v1/agent/skill/SKILL.md` directly).
- **Script path convention:** never assume the current working directory is the skill directory. Set `SKILL_DIR` to the directory containing this `SKILL.md`. Every command runs through the zero-dependency Node 22+ CLI:

```bash
export SKILL_DIR="<directory containing this SKILL.md>"
node "${SKILL_DIR}/scripts/makucut.mjs" <command> [options]
```

- **Connection setup** (creators do not need to clone the source repo; delegation tokens are issued in the Studio account drawer → Agent Delegation, or by a script with a primary account session via `POST /api/v1/creator/delegations`):

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" connect --base-url "https://makucut.com"
```

- The command prompts once for `mc_dlg_...`, calls `whoami`, and saves it to the private `~/.config/makucut/creator.env` file (`0600`). Run it again to replace an expired or revoked token. Do not ask the user to paste the delegation token into chat.
- The CLI uses command-line flags first, then the saved connection, then legacy environment variables. Do not instruct non-technical creators to edit `.zshrc` or environment variables.
- Optional `--basic-auth` is only for a gateway that is separately gated before Makucut authentication. It takes raw `username:password`. The CLI sends Basic authentication in `Authorization` and the delegation token in `X-Makucut-Authorization`; the gateway maps the token back to the application's `Authorization` header.

Check the saved connection privately with `node "${SKILL_DIR}/scripts/makucut.mjs" connection-status --output json`.
For a separate private file, add `--config <path>`. The command uses the saved settings with the usual
environment fallback. It never writes settings, refreshes a token or retries. With a site and token it makes
one read-only request to `GET /api/v1/me` at the site origin.

Read top-level `connected` / `data.status` (for `connection-status`) and top-level `authenticated` / `data.authenticated` (for `whoami`); `ok: true` only means the CLI command executed cleanly. For example, a synthetic `connection-status` result might
contain `{"ok":true,"connected":false,"data":{"status":"unknown","hasToken":true,"origin":"https://creator.example","recovery":"Check the site and delegation in Studio. Reconnect privately or reissue if necessary."}}`.
Only `connected: true` / `status: "connected"` (or `whoami` `authenticated: true`) confirms an authenticated identity. For `missing_config`, check the site and reconnect
privately. For `unreachable`, check the network. A Basic challenge can indicate `gateway_blocked`.
An anonymous response or a bare 401/403 is `unknown`. Check Studio before replacing credentials.
The diagnostic cannot infer token type, expiry, revocation, Worker access or provider readiness.

> **Reading revisions:** use `--select work.revision` for raw `create-work`, `get-work`, and `patch-work` output. Use `--select revision` for unit writes, shot writes, media uploads, and script-to-subtitles. Read the full JSON when you need both IDs and revisions.

## Step 0: always fetch the dynamic manifest first

Before any creation or upload, run:

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" manifest
```

`GET /api/v1/agent/manifest` does not require a delegation token. Development sites may still require outer Basic Auth. The manifest is not cached and returns:

- `contractVersion` and `schemaVersion`
- All available endpoints, billing flags, upload fields, and file-size limits
- Current `genres`, `directorStyles`, `unitRecipes`, and aspect ratios
- Safe fallbacks in `safeDefaults` (for example `genre: "other"`, `directorStyle: "other"`, `subType: "narration"`, `aspectRatio: "9:16"`)

> **Tolerant compatibility:** do not hardcode stale enum values. Always prefer the live lists from `manifest` (or `presets`). Custom genres and director styles normalize to `"other"`. For a custom visual recipe, use `presetId: null` and provide `customNote`.

### Account and credit-pack commands

- `node "${SKILL_DIR}/scripts/makucut.mjs" whoami` — verify the delegation token and current account.
- `node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota` — check remaining subtitle-transcription uses. **Only call this when the user asks or when diagnosing a `402`.** Do not poll it or show it proactively.
- `node "${SKILL_DIR}/scripts/makucut.mjs" payments-catalog` — list purchasable credit-pack SKUs for this site (public endpoint; returns `enabled` and `skus`).
- `node "${SKILL_DIR}/scripts/makucut.mjs" create-checkout --sku <id> [--return-url /me] [--origin <url>]` — create a payment link and return `orderId` and `checkoutUrl`. Give the link to the user and let them pay in the browser. **Never fill in card details or automate payment.**

## What Makucut does and does not do

| Makucut handles | Makucut does not handle |
| --- | --- |
| Ideas, Fountain outlines, production units, shot recipes | Final 1080p / 4K render |
| Character / scene / prop assets | Color grading, mixing, mastering, delivery encoding |
| First and last frames, low-bitrate preview clips | YouTube Shorts / TikTok publishing or distribution |
| Voice, BGM, SFX, subtitles, low-resolution animatic | Final-video hosting, public video CDN, playback delivery at scale |
| H5 preview, review links, revision feedback | Platform-side provider-key custody for users |
| Video pack export (`video-pack.zip` + `render-manifest.json`) | Rendering the pack into a final video for the user |

The **Local Worker** runs supported media jobs with a scoped **Worker Token**. A member can let an Agent enqueue or inspect jobs on an allowed work using a scoped delegation token. The Agent handles basic text locally or selects platform generation with the creator’s consent.

## Headless-first architecture

- **Headless delivery:** the CLI reads and writes the user's Studio drafts. The server-side read-back is the source of truth; Studio renders the preview.
- **Open-and-sync:**
  - When returning an editor entry point, point to **`${MAKUCUT_BASE_URL}/studio/`** (not the root path `/`; the root is the public work portal).
  - When returning a public H5 link, use `release.previewUrl` from `submit-candidate`, or `sharing.playUrl` / `sharing.materialsUrl` from `update-sharing`. The host comes from the server's `MAKUCUT_PUBLIC_ORIGIN`; verify it matches the current environment before delivery.
  - If the user has Makucut Studio open, the overview and preview pages refresh automatically when the draft changes.

## Choose endpoints by production stage

You can upload a clip recorded or produced outside Makucut, including one created with an independent third-party service. Neither the Makucut platform nor Local Worker submits video generation requests. Uploading an existing clip is free. Transcribing its audio is a separate operation requiring explicit platform confirmation. If you already have exact subtitle timestamps, write them directly. If you only have a script, use `source: "script"` to assign subtitles to existing shots at 0 platform credits; adjust the timecodes as needed.

### Align a finished vocal track with external SRT

Use `compare-srt` on any mv-v5.1 song with finalized lyrics (including confirmed, needs-review, or legacy timing) to inspect per-line old/new timestamps, millisecond deltas, change counts, repeated-chorus occurrence order, typos, timing conflicts, and track-change risks with zero writes. Use `preflight-srt` and `save-srt` only for an adopted mv-v5.1 song with unconfirmed timing. Use one UTF-8 SRT cue per nonblank finalized line, including punctuation and repeated choruses in order. Blank lines and standalone `---` delimit sections. Never reset the clock at a section, stretch the track or fill instrumental gaps. No ASR, generation or billing is needed.

```sh
cli="${SKILL_DIR}/scripts/makucut.mjs"
node "$cli" compare-srt --work-id "$W" --file ./lyrics.srt --output json
node "$cli" preflight-srt --work-id "$W" --file ./lyrics.srt
# Stop here on cancellation. Review all times. Use revision and digest from that preview only.
node "$cli" save-srt --work-id "$W" --file ./lyrics.srt --revision "$REV" --digest "$DIGEST" --save-draft
node "$cli" get-work --work-id "$W" --select work.timingStatus
node "$cli" export-srt --work-id "$W" --out ./review.srt
```

Expect `unverified`. On conflict or ambiguous response, read back before any further action. Never overwrite confirmed timing. A missing confirmation hash field may trigger legacy auto-confirmation, so stop there. After a separate human review of the saved draft and audio, use only the reviewed draft revision for `node "$cli" patch-work --work-id "$W" --revision "$DRAFT_REV" --json '{"confirmTiming":true}'`. Recheck timing and storyboard review status. Do not clear downstream flags.

### Read-only MV card comparison

Use the current account's published card ID and version from `mv-presets`. Run
`node "${SKILL_DIR}/scripts/makucut.mjs" compare-card --work-id "$W" --scope work --card-id "$CARD" --version "$VERSION" --select summary`.
For a unit add `--unit-id` with `--scope unit`. For a shot supply both IDs with `--scope shot`. Cancel by stopping here. No save, quote, reservation or generation occurs.

Example with synthetic public cards: “把作品的冷窗光换成烛光，下一次生成第一镜首帧时会改用烛光。第二镜保留手动设置。已有图片和视频不变。预检免费，生成费用未知。” A color card compares color only. A system concept is a one-time choice for outline generation, never a replacement for the approved outline or shot settings.

With `--output json`, inspect `data.target` and `data.shots`. A custom value is labeled without exposing its text. Compare sources even when the effective card stays the same. `declared` and `excluded` describe the public directory. Per-shot `possible` is conditional on later choosing a compatible task. An empty list with unknown impact is inconclusive. Directory access does not establish execution eligibility. Never assume that a video route is open or that a missing price is zero.

### V5 MV recording candidates (0 platform credits)

Before selecting a file, explain “支持 MP3、M4A（音频 MP4）、WAV、OGG、WebM 音频。每首最多 20 MiB，最长 10 分钟（600 秒）。上传后可试听，确认采用才会换歌。” Check the current manifest (`limits.audioMimeTypes`, `limits.audioMaxBytes`) and upload endpoint. If duration is known to exceed the limit, report actual and allowed values and ask for a shorter export. Unknown duration alone does not block upload.

With `--output json`, read stdout even on exit 1. Report `.error.httpStatus` and optional `.error.context.traceId` only for HTTP 413. Keep the draft and check `list-recordings` first. Never automatically retry, change keys, compress without consent or bypass candidate upload.

Use these commands for an existing vocal song or instrumental master. Require `mv-v5.1` with `recordings`. Stop if unsupported. Never fall back to `upload-audio` (direct write), `generate-music --file`, BGM or TTS.

```sh
cli="${SKILL_DIR}/scripts/makucut.mjs"
node "$cli" upload-recording --work-id "$W" --revision "$REV" --type song --file "$AUDIO" --idempotency-key "$UPLOAD_KEY"
node "$cli" list-recordings --work-id "$W"
node "$cli" preview-recording --work-id "$W" --candidate-id "$TAKE" --file-id "$FILE" --out ./listen.wav
```

Choose `song` or `instrumental`. Supply a unique 8–128 character key per write. On uncertain upload, repeat only the original file, type, revision and key. The list shows the current revision, master and recording IDs with origins. Pick both IDs from one row. Preview saves a verified copy to a new path (match the extension to the MIME type). Play it locally. Neither upload nor preview replaces the master or changes lyrics or timing.

Only after explicit approval, use the reviewed revision and a separate key. Instrumental adoption clears subtitles. A vocal replacement requires timing review and confirmation before continuing. Inspect the returned master trackVersion. On conflict or missing receipt, re-read the work and list before taking further action.

```sh
node "$cli" adopt-recording --work-id "$W" --revision "$REVIEWED_REV" --candidate-id "$TAKE" --file-id "$FILE" --idempotency-key "$ADOPT_KEY" --confirm
```

### Mode A: bring your own generation and upload (0 credits)

Use this when the creator wants to use local models, ComfyUI, local TTS, editing assets, or external image/video tools, and treat Makucut as a pre-render studio, storyboard workspace, and H5 preview/review surface. The user's provider key stays on their machine; never ask for it. Final render and publishing are outside Makucut.

**For MV, follow [the timed song and visual plan example](references/work-format.md#mv-song-and-visual-plan) instead of the generic outline below.** The main song belongs in `upload-audio --kind voice`. Save the lyrics and timed cues, then patch `mvOutline` (`kind: "mv"`, `conceptSummary`, `visualMotifs`) or use `export-table --scope outline` → `preflight-table` → `apply-table` before creating units (never send `treatment.sections`, which returns `400`). Keep each shot duration `<= 10000` ms (`10s`); if `storyboardReviewRequired` is set after audio/outline edits, inspect shots and clear it via `patch-work --json '{"clearStaleStages":["storyboard"]}'`. For an action shot supply `framePrompts.motionType`, `action` and both frame prompts. Upload the last image with `upload-shot --slot endFrame`.

For other works follow these steps in order. After each write, capture the returned revision before continuing. For an audio-first work, upload the audio and save timed cues (steps 8–9) before creating units and shots (steps 5–7).

1. `node "${SKILL_DIR}/scripts/makucut.mjs" manifest` — confirm the contract version, upload limits, and categories.
2. `node "${SKILL_DIR}/scripts/makucut.mjs" whoami` — verify token permissions and the current account.
3. `node "${SKILL_DIR}/scripts/makucut.mjs" create-work --json '{"title":"My Short","genre":"other","directorStyle":"other","subType":"narration","aspectRatio":"9:16"}'` — create the work and record `work.id` and `work.revision`. **`title`, `genre`, and `directorStyle` are required and have no server defaults; use `"other"` when unsure.**
4. `node "${SKILL_DIR}/scripts/makucut.mjs" patch-work --work-id <wrk_...> --revision <rev> --json '{"outline":{"hook":"...","progression":"...","ending":"...","notes":""},"audioMaster":{"bgm":{"enabled":true},"subtitles":{"enabled":true,"scriptText":"First line\nSecond line"}}}'` — write the outline, BGM switch/volume, and subtitle script (or set `enabled: false` to disable subtitles/BGM).
5. `node "${SKILL_DIR}/scripts/makucut.mjs" upsert-unit --work-id <wrk_...> --revision <rev> --json '{"title":"Act 1","outline":"...","script":"..."}'` (or `export-table` / `preflight-table` / `apply-table` for whole-table edits) — create or update a production unit. Use `patch-unit` for unit-level fields; do not call removed `set-recipe`.
6. `node "${SKILL_DIR}/scripts/makucut.mjs" create-asset --work-id <wrk_...> --revision <rev> --json '{"kind":"character","name":"Protagonist","description":"..."}'` plus `upload-asset --work-id <wrk_...> --asset-id <ast_...> --revision <rev> --role front --file <path>` — create and upload character/scene/prop/sfx assets. **Never create a `kind: "bgm"` asset card.** Allowed `--role` values by `kind` are in `references/work-format.md` section 3: `character` → `front|side|back`, `scene` → `primary|extra`, `prop` → `primary`, `sfx` → `audio`. If `--role` or `--revision` is omitted, the CLI fetches the work and infers the default role and current revision.
7. `node "${SKILL_DIR}/scripts/makucut.mjs" upsert-shot --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"title":"Shot 1","startMs":0,"endMs":3000,"framePrompts":{"motionType":"static","startFrame":"Pier at dawn"}"}'` plus `upload-shot --work-id <wrk_...> --unit-id <uni_...> --shot-id <sht_...> --revision <rev> --slot videoClip --file <path>` — create a shot and upload a local reference frame (PNG/JPEG/WebP ≤ 10 MiB) or short video clip (MP4/WebM ≤ 20 MiB; use `--slot referenceFrame` for images).
8. `node "${SKILL_DIR}/scripts/makucut.mjs" upload-audio --work-id <wrk_...> --revision <rev> --kind voice|bgm --file <path>` — upload local voiceover, an MV song (voice), or full-work BGM (≤ 20 MiB; omit `--revision` to auto-fetch it).
9. If your API returned subtitle timestamps, write them to `audioMaster.subtitles.cues` with `patch-work`, following the [cue format](references/work-format.md#2a-subtitles-and-alignment). Use the revision returned by the upload.
10. Run `node "${SKILL_DIR}/scripts/makucut.mjs" get-work --work-id <wrk_...>` and verify the draft, units, shots, and audio files. Return the work title and Studio entry point. Successful read-back and a playable draft are the delivery criteria.

Studio playback uses a separate main voiceover/BGM track. Audio embedded in uploaded shot clips is muted by default. Upload a separate main voiceover when dialogue must be audible. See [audio and subtitle conventions](references/work-format.md#2a-subtitles-and-alignment).

### Agent-authored storyboard with platform first frames

The Agent may author the idea, visual direction, outline or audio treatment, units, and shot descriptions itself. Write them through `create-work`, `patch-work`, `upsert-unit`, and `upsert-shot`. For an audio-first workflow, upload the actual audio and write the confirmed timed cues before creating units or shots. Respect the stage message if the work requires configuration or timing confirmation.

- Read the draft back with `get-work`. Check each shot has its saved first-frame description, timing, and asset references. Use `framePrompts.startFrame` or the legacy `prompt` field according to the live contract.
- For platform frames, preview one unit and one role at a time. Example: `render-shot-frames --execution-mode platform --work-id wrk_rain0003 --unit-id uni_window03 --revision 7 --json '{"scope":"missing","shotIds":["sht_rain0002"],"frameRole":"end"}'`. The equivalent direct `quote` JSON is `{"workId":"wrk_rain0003","mode":"platform","capability":"shot_frame","count":1,"frameScope":{"unitId":"uni_window03","revision":7,"scope":"missing","shotIds":["sht_rain0002"],"frameRole":"end"}}`.
- Show the user the actual pending shot IDs, role, count and finalCredits. Stop on cancellation or zero pending images. After explicit approval repeat the same selection and revision with the complete returned `quote` object and `confirmPlatform:true` inside the JSON. Direct `generate-shots` also needs `mode:"frames_only"` and the same confirmation. A count-only estimate cannot authorize execution. Keep the signature private. The client sends only quoteId and signature as the quote reference and derives a stable request key.
- After a job finishes read the new revision before quoting the next unit or role. Reconfirm on selection changes, expiration, QUOTE_INVALID or REVISION_CONFLICT. Inspect the existing job on IDEMPOTENCY_CONFLICT or uncertain transport outcome. Never retry automatically. Local Worker does not use platform quotes.
- Re-read the draft and require a populated `referenceFrame.startFrame` on every shot for delivery. Open the authenticated Studio draft preview at `${MAKUCUT_BASE_URL}/studio/works/<workId>/preview?scope=full` to play timed stills and the existing audio. Candidate submission and sharing are separate actions.

### Existing nine-unit work: edit unit seven only

Use this route when a work already has nine units and the user asks to change only unit seven. Choose the applicable actions below. Read the work first and record the real ID of unit seven in `U7`. Do not create another unit and do not call `split-units` for this local edit.

1. `node "${SKILL_DIR}/scripts/makucut.mjs" export-table --work-id "$W" --scope units` — read the current table, 0 credits. Save it locally and change only the row for unit seven.
2. `node "${SKILL_DIR}/scripts/makucut.mjs" preflight-table --work-id "$W" --json-file ./unit7-edited.json` — read-only review, 0 credits. Verify that only unit seven is affected and retain the returned `changeDigest`.
3. `node "${SKILL_DIR}/scripts/makucut.mjs" apply-table --work-id "$W" --json-file ./unit7-reviewed.json --idempotency-key "$TABLE_KEY"` — write the reviewed diff, 0 credits. The other eight unit rows remain unchanged.
4. `node "${SKILL_DIR}/scripts/makucut.mjs" estimate-shots --work-id "$W" --unit-id "$U7" --json-file ./unit7-estimate.json` — read-only estimate, 0 credits. It does not create shots.
5. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-shots --work-id "$W" --unit-id "$U7" --revision "$REV" --json-file ./unit7-generate.json` — submit only after a successful quote and explicit user confirmation. Quote storyboard text (`creative_script`) and pending frames (`shot_frame`) separately. Show the user each valid quote’s `finalCredits` before submission. Do not retry automatically.
6. `node "${SKILL_DIR}/scripts/makucut.mjs" patch-unit --work-id "$W" --unit-id "$U7" --revision "$REV" --json '{"outline":"Only unit seven changes"}'` — edit only that unit's fields, 0 credits.
7. `node "${SKILL_DIR}/scripts/makucut.mjs" upload-asset --work-id "$W" --asset-id "$A7" --revision "$REV" --role front --file ./unit7.png` — upload a local file to a confirmed asset, 0 credits. This command targets an asset card, not a unit.
8. `node "${SKILL_DIR}/scripts/makucut.mjs" preview-manifest --work-id "$W"` — read the preview, 0 credits. Check the unit-seven state before proposing another action.
9. `node "${SKILL_DIR}/scripts/makucut.mjs" split-shots --work-id "$W" --unit-id "$U7" --revision "$REV" --local-result-file ./unit7-shots.json` — append the local shots to unit seven. An explicit blank `--unit-id` is rejected before any request. Omitting `--unit-id` does not mean “do nothing”: a local result creates a unit and platform confirmation processes all units.

`split-units` is not part of this local-edit route. For MV tables, use the table commands. On supported works, rebuilding all units requires a valid `creative_script` quote, explicit approval and `replaceExisting:true` when units already exist. Use it only when the user explicitly asks to rebuild the whole unit structure. For unit-seven work, use the table path above or `patch-unit`.

### Delete and reorder production units and shots

Read the current draft with `get-work` first. Use the ID of the target, or a full list of IDs in the desired order. The commands below use the environment variables `WORK_ID`, `UNIT_ID`, `SHOT_ID`, and `REV`. Fill `unit-order.json` with `{"unitIds":[...]}` and `shot-order.json` with `{"shotIds":[...]}` using real IDs.

```bash
node "$SKILL_DIR/scripts/makucut.mjs" delete-unit --work-id "$WORK_ID" --unit-id "$UNIT_ID" --revision "$REV"
node "$SKILL_DIR/scripts/makucut.mjs" reorder-units --work-id "$WORK_ID" --revision "$REV" --json-file unit-order.json
node "$SKILL_DIR/scripts/makucut.mjs" delete-shot --work-id "$WORK_ID" --unit-id "$UNIT_ID" --shot-id "$SHOT_ID" --revision "$REV"
node "$SKILL_DIR/scripts/makucut.mjs" reorder-shots --work-id "$WORK_ID" --unit-id "$UNIT_ID" --revision "$REV" --json-file shot-order.json
```

Choose the relevant command. On success it prints JSON with `ok: true` and the new `revision`. Reorder commands also return `unitOrder` or `shotOrder`. Refresh the revision between writes and read the draft again on `409 REVISION_CONFLICT`. Deleting a unit also removes its shots.

### Reference prompts (0 credits, read-only)

Inspect the compiled next-stage prompt, ordered reference list, locked/editable fields, and card provenance without dispatching a job or modifying the work:

```sh
node "${SKILL_DIR}/scripts/makucut.mjs" reference-prompts --work-id <wrk_...> --stage outline
node "${SKILL_DIR}/scripts/makucut.mjs" reference-prompts --work-id <wrk_...> --stage firstFrame --unit-id <uni_...> --shot-id <sht_...>
```

- MV stages: `outline | units | shotList | asset | firstFrame | lastFrame | motion`.
- Commercial stages: `outline | units | unit_detail | shot_list | frame_start | frame_end | motion`.
- Active members can retrieve prompt suggestions and choose **direct**, **edit**, or **custom**. Non-members, including `grace`/`expired`, receive an explicit downgrade response and can only use **direct** or **custom**; do not offer suggestion-based editing.
- On any mismatch, stop and tell the user the installed version and site response. Do not invent an edit fallback or reuse stale prompts.

### Viewer watch comments (creator moderation)

Public viewers submit timestamped feedback on active watch links. Creator-side moderation currently lives in **Studio UI** under Sharing → `外部观看反馈`; there is no Creator CLI command. If a maintainer explicitly calls `GET/PATCH /api/v1/works/:workId/watch-comments`, read the list first and pass the current comment revision as `expectedRevision`; a stale revision returns `409 REVISION_CONFLICT`.

### Export, submit, and share

Run these only when the user explicitly asks.

- `node "${SKILL_DIR}/scripts/makucut.mjs" export-video-pack --work-id <wrk_...> --revision <rev>` — optional, 0 credits. Export an incremental `video-pack.zip` containing `render-manifest.json`. This is the handoff for **external** final rendering; Makucut does not render the final video.
- `node "${SKILL_DIR}/scripts/makucut.mjs" export-review-mp4 --pack <video-pack.zip> --out <review.mp4>` — optional, 0 credits, runs locally with host `ffmpeg` (never on Cloud Run). Renders a lightweight 720p H.264 + AAC `faststart` review MP4 with diagonal/corner watermark, shot badge, real-time timecode, optional subtitles, and voice/BGM mix (automatically falls back to PNG overlay when `drawtext` is absent). Also accepts `--work-id <wrk_...>` to export and download the pack first.
- `node "${SKILL_DIR}/scripts/makucut.mjs" submit-candidate --work-id <wrk_...> --revision <rev>` — build an immutable H5 **preview/review** snapshot and optionally request wall review. Publishing requires every shot to be complete; wall listing is an optional post-publish step (public, no access code, no share slot). This is not final-video publishing; YouTube Shorts / TikTok publishing is done by the user outside Makucut. The token must include `canSubmitCandidate`.
- `node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility h5_only` — create or update a preview/review share link. `visibility` is `h5_only | public_materials | code_materials` (link-permission internals; product-wise a published link is key/no-key). Enabling download/fork requires both `--allow-download --consent-confirmed`. Access-code mode requires `--access-code <4-32 characters, no spaces>`.

> **Publishing and share slots:** a work is unpublished until published. Publishing requires all shots complete, and each published draft occupies one share slot. Team collaboration and external read-only review links do not occupy share slots; wall works are exempt, must have no access code, and do not expire with share links. Non-members cannot share unfinished works.

### Transfer an editable work

Use `transfer-work` with separate source and target connections, or run
`export-work`, `import-work`, and `verify-work` independently. Preserve the bundle
when a transfer is interrupted so the target can reuse its work ID and existing
files. See [Work Format](references/work-format.md) for the commands and credential
options.

### Mode B: call Makucut's platform API (platform credits)

> Platform generation uses Makucut-owned platform keys. The legacy `byok` billing mode that depends on server-stored credentials is being removed; do not select it or ask the user to configure a key on the server.

Quote platform voice synthesis as `voice_line`. Uploading an existing recording costs 0 platform credits. On success, read the audio reference and subtitle cues with `get-work --work-id <id> --select work.audioMaster`. Subtitle transcription does not consume platform credits, but it consumes the account's ASR quota; see "ASR transcription quota and the 402 contract" below.

- **Script → voiceover and real subtitle timing:** when the manifest's `features.timedVoiceSynthesisSupported` is true, run `generate-audio --work-id <id> --revision <rev> --json '{"kind":"voice","includeSubtitles":true,"scriptText":"The key is on the hallway cabinet. Leave the light on."}'`. Use the returned `job.id` with `wait-job`, then read back the audio and subtitles.
- **Existing recording → text and real subtitle timing:** upload it as a `voice` track. For platform ASR, obtain the same quota approval as for an existing video, then run `generate-subtitles --work-id <id> --revision <rev> --execution-mode platform --json '{"source":"voice","language":"en","confirmPlatform":true}'`. Add `"preserveScriptText":true` to keep an existing script; subtitle text and timing still come from the recording.
- **Existing shot video → dialogue subtitles:** upload MP4 or WebM (≤ 20 MiB) with `upload-shot --slot videoClip`. Explain that platform ASR consumes transcription quota and costs zero platform credits. Do not query the remaining quota during normal creation. Ask for approval before submitting. Only after approval, use the revision returned by upload and run `generate-subtitles --work-id <id> --revision <rev> --execution-mode platform --json '{"source":"video","video":{"unitId":"uni_...","shotId":"sht_..."},"confirmPlatform":true}'`. The CLI waits by default. With `--no-wait`, use `wait-job` on the returned job. Read back the work to check the selected shot's cues. If timestamps are already available, write them directly without ASR.

Use platform generation when the creator does not want to configure multimodal providers and prompts, and wants structured work output validated by the server. Before each paid action, obtain a valid `quote` for the current input and scope. Show `finalCredits` and wait for explicit approval. If the quote expires or the scope changes, stop and request a new quote and approval. Required fields for each endpoint are listed below; see `references/work-format.md` section 8 for the full reference.

1. `node "${SKILL_DIR}/scripts/makucut.mjs" quote --json '{"capability":"creative_script","count":1,"mode":"platform"}'` — illustrates the quote format only. Text pricing can vary with input length.
2. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-ideas --json '{"prompt":"A pocket watch running backwards in a rainy-night repair shop","genre":"other"}'` — generate 5 structured idea cards. **Required: `prompt`, `genre`.**
3. `node "${SKILL_DIR}/scripts/makucut.mjs" refine-outline --work-id <wrk_...> --revision <rev> --json '{"instruction":"Tighten the opening and strengthen the twist"}'` — refine the outline. **Required: `instruction`.**
4. `node "${SKILL_DIR}/scripts/makucut.mjs" split-units --work-id <wrk_...> --revision <rev> --json '{"targetUnitCount":4,"replaceExisting":false}'` — split into production units and create placeholder asset cards.
5. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-subtitles --work-id <wrk_...> --revision <rev> --json '{"source":"outline","language":"en"}'` — generate subtitles from the outline, script, or voiceover. Use `source: "script"` when you already have dialogue text and want it assigned by shot. Use `source: "voice"` to transcribe the actual voiceover; submit the async job and call `wait-job`.
6. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-assets --work-id <wrk_...> --revision <rev> --json '{"scope":"missing"}'` — batch-generate asset images asynchronously; returns `job.id`.
7. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-shots --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"mode":"storyboard_only","scope":"missing","instruction":"Optional: notes for re-splitting or redrawing"}'` — in platform mode, **split the storyboard first** (`mode: "storyboard_only"`, quoted as `creative_script`). Use `wait-job` after it returns `job.id`.
8. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-shots --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"mode":"frames_only","scope":"missing"}'` — then generate reference frames for missing shots (`mode: "frames_only"`, quoted as `shot_frame` for the pending selection). **Platform mode does not support `storyboard_and_frames` and returns `400`; the combined mode is only available through the legacy server-side BYOK path (being removed).**
9. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-audio --work-id <wrk_...> --revision <rev> --json '{"kind":"voice","prompt":"Optional voice or music style notes"}'` — after cost approval, asynchronously generate voiceover or BGM, or submit a platform song. **Required: `kind` = `voice | bgm | song`.** For MV prefer `generate-music`. The low-level `generate-audio` song path also requires JSON `"confirmPlatform":true` after quote approval, even if billing mode is omitted. A `needs_platform_confirmation` result means nothing was submitted. Stop on cancellation or failure. For an existing song use `upload-audio --kind voice` at zero credits.
10. `node "${SKILL_DIR}/scripts/makucut.mjs" wait-job --job-id <job_...>` — poll an async job until it reaches a terminal state. Failure, timeout, or `pending_reconcile` exits with code `2`.

### ASR transcription quota and the 402 contract

Platform subtitle transcription (`generate-subtitles` with `source: "voice"` or `"video"`) **does not consume platform credits, but consumes cumulative ASR quota**: each account gets 10 free uses, then 7 more for every US$1 of credit packs purchased. Quota is cumulative and does not reset daily; free uses are consumed before purchased uses.

- **Do not poll or proactively show the remaining quota.** Do not call `asr-quota` during normal creation, use it as a health check, or include remaining uses in delivery summaries.
- Only when `generate-subtitles` returns `402 INSUFFICIENT_CREDITS` with error context `reason: "asr_quota_exhausted"`, tell the user: "The ASR subtitle quota has been exhausted. Purchase a credit pack to restore it." The server also returns `feature: "asr"`, `freeRemaining`, `paidRemaining`, `catalogEndpoint`, and `checkoutEndpoint` for the purchase flow.
- Call `node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota` only when the user explicitly asks for remaining uses or asks for diagnosis.
- When the user decides to purchase, run `payments-catalog` to list available SKUs, then `create-checkout --sku <id> --return-url /me` to get `checkoutUrl`. Give the link to the user and let them pay in the browser. The CLI adds `Idempotency-Key` and `Origin` automatically; the default origin is the current API site.
- **Do not automate payment or ask for card details.** The user confirms payment and quota arrival in the payment page or Studio.

## Style and genre overview

These are high-level directions only. **Always use the live IDs and descriptions from `manifest` / `presets`**; custom values can fall back to `"other"`.

- **Common genres:** urban noir, cyber romance, warm slice-of-life, suspense/thriller, eastern fantasy, mood piece, and `"other"`.
- **Common visual styles:** neon film, hand-drawn warm light, cold wide-angle, documentary handheld, minimal poster, and `"other"`.
- **Common aspect ratios and forms:** `9:16` (default vertical), `16:9`, `1:1`; watch-mode works support `mv` / `narration` / `hook`.

> Read `references/work-format.md` for data structures, the asset `role` table, sharing parameters, Mode B required fields, and delegation-token rules.

## Security and reliability rules

1. **Never blindly retry `pending_reconcile` jobs.** If an async generation job returns `status: "pending_reconcile"`, `wait-job` stops polling immediately and does not resubmit. **Do not** send the same generation request again. Report the `jobId` to the user and ask them to click "Check status" in Studio → Recent Jobs so credits are not charged twice.
2. **Respect the `revision` / `If-Match` optimistic lock.** After changing the draft body, production units, or linked assets, use the returned `revision`. The CLI writes both the `If-Match: "<revision>"` header and the `revision` field. On `409 REVISION_CONFLICT`, call `get-work` to fetch the latest revision, merge, and retry.
3. **Never leak credentials.** Read `MAKUCUT_TOKEN` only from the private saved connection, an explicitly supplied process environment fallback, or a token entered at the hidden `connect` prompt. Never print the plaintext token in chat, logs, JSON files, or commits.
4. **Never upload provider keys.** User provider keys stay in local environment variables or keyrotator. Do not call any legacy credential endpoint, do not ask the user to paste a key into chat, and do not write a key into a Makucut work, asset, prompt, or log. Platform keys are Makucut's responsibility and are never exposed to the Skill.
5. **Least privilege.** If the creator only needs Mode A (bring-your-own-generation upload), issue the delegation token with `workOps: ["read", "write"]`, `capabilities: []`, and `allowedModes: ["byok"]` (see `references/work-format.md` section 9). Platform billing endpoints then return `403 DELEGATION_FORBIDDEN`, which physically prevents accidental charges. This `"byok"` value only disables platform billing; it does **not** authorize Makucut to store a provider key.
6. **Do not over-promise.** Do not claim membership is on sale or includes specific limits. Membership does not include consumable credits; platform generation is billed against credit packs. If membership sales are enabled, describe it as a monthly auto-renewing subscription that can be canceled anytime, with access through the current billing period. Do not claim Makucut renders, hosts, or publishes the final video.

### Confirm that an edit saved

For automation, add `--output json` to the CLI command, read `operation` for
revision and entity IDs, and check `error.retryPolicy` before retrying. The
`state --work-id <id>` and `preview-manifest --work-id <id>` commands expose
playback readiness and the draft's media bindings. If the job needs
reconciliation, report its ID and wait for manual review.

### Song-first MV tables (candidate)

Run `node "${SKILL_DIR}/scripts/makucut.mjs" mv-presets` on the selected site. Require `mvTables.schemaVersion === 1`, `catalogVersion` and `cards`. If absent, stop this workflow. Never substitute a generation command. Use `mvTables.advanced` only to show matching choices. The server checks access on every request.

All commands below take `--work-id <wrk_...>`. Start with confirmed song timing. Use `export-table --scope outline`, then repeat for `units` and `shots`, refreshing after each save. Keep every existing ID and absolute millisecond cut. A missing row is an error. Deletions require explicit IDs.

- For an empty shot table and one selected unit, `complete-shots --unit-id <uni_...> --json-file rows.json` accepts an array such as `[{"order":0,"visualNotes":"静态：窗前的人物与窗框同在画面中"}]`. For existing cuts pass the full request object with `document` and optional `matching` instead. Review the candidate and resolve open issues. Completion never saves.
- `estimate-shots --unit-id <uni_...> --json-file estimate.json` takes expectedRevision, audioVersionHash and catalogVersion from the export, plus optional strategy and targetShotCount. It never creates shots.
- `preflight-table --json-file edited.json` takes the edited document or `{"document":...}`. Review diff, impact and issues. Every edit invalidates the previous digest.
- Only after approval use `apply-table --json-file approved.json --idempotency-key <stable-key>`. Supply the exact document, changeDigest, confirmed set to true and confirmedDeleteIds (empty if none). Reuse that key only for the identical body. On conflict stop and refresh. Save does not generate media. Complete imported shots can use a separately authorized frames-only operation without selecting a recipe.
