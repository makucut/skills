# Makucut Creator Guidebook

Complete reference for onboarding, installation, environment variables, detailed workflow paths, billing/ASR FAQ, and troubleshooting. For day-to-day creation order and required gates, see [SKILL.md](../SKILL.md). For JSON schemas, upload limits, and sharing fields, see [work-format.md](work-format.md).

[自写模式卡 · Author your own settings](#personal-director-presets)

---

## 1. Product scope (pre-render boundary)

Makucut is a **pre-render creative tool**. It stores and previews the intermediate state before final video rendering:

| Makucut handles | Makucut does not handle |
| --- | --- |
| Ideas, Fountain outlines, production units, shot recipes | Final 1080p / 4K render |
| Character / scene / prop / sfx asset cards | Color grading, mixing, mastering, delivery encoding |
| First/last frames, low-bitrate preview clips | YouTube Shorts / TikTok publishing or distribution |
| Voice, BGM, SFX, subtitles, low-resolution animatic | Final-video hosting, public video CDN, playback delivery |
| H5 preview, review links, revision feedback | Platform-side custody of user provider keys |
| Video pack export (`video-pack.zip` + `render-manifest.json`) | Rendering the pack into a final video |

- **Two supported modes:**
  - **Local generation / BYOK (Mode A):** run an authorized Local Worker on your machine with your own local provider key, then upload text, media, and subtitle timelines to Makucut (0 platform credits for upload and draft preview). Never upload, paste, or store a provider key on Makucut's website or server.
  - **Platform generation (Mode B):** use Makucut's platform keys for quoted capabilities (`finalCredits`). Video generation is unavailable on both paths; you can still upload existing video clips and transcribe their audio.
  - **Legacy server-side BYOK (`billingMode: "byok"`):** deprecated and being removed in Phase 1. Do not use it for new work.
- **Membership note:** Free / Creator (US$9.90/month) / Studio (US$19.90/month) recurring Creem subscription; cancellation keeps access through the current billing period, with a 7-day grace after failed payment. Membership does **not** include consumable credits. Do not promise purchasable membership until enabled on the site.

---

## 2. Registration, delegation tokens, and least privilege

1. Register and sign in at `${MAKUCUT_BASE_URL}/studio/` (not root `/`, which is the public work portal).
2. Issue a delegation token (`mc_dlg_*`) in Studio → Account drawer → Agent Delegation (or via `POST /api/v1/creator/delegations` with a primary session).
3. **Least privilege:** for upload-only Mode A workflows, issue a token with `workOps: ["read", "write"]`, `capabilities: []`, and `allowedModes: ["byok"]` so platform billing endpoints return `403 DELEGATION_FORBIDDEN`.
4. Never ask users to paste tokens into chat, logs, works, assets, prompts, or commits.

---

## 3. Install, script path, and authentication

- **Install Creator Skill:** `npx skills add makucut/skills` (select `makucut-creator`; add `-g` for global). Fallback bundle: `GET ${MAKUCUT_BASE_URL}/api/v1/agent/skill.zip`.
- **Install Local Worker Skill:** `npx skills add makucut/skills` (select `makucut-local-worker`).
- **CLI convention:** requires zero-dependency Node 22+. Always reference `SKILL_DIR`:

```bash
export SKILL_DIR="<directory containing SKILL.md>"
node "${SKILL_DIR}/scripts/makucut.mjs" connect --base-url "https://makucut.com"
node "${SKILL_DIR}/scripts/makucut.mjs" connection-status --output json
```

- `connect` prompts once for `mc_dlg_*`, calls `whoami`, and writes `~/.config/makucut/creator.env` (`0600`). Re-run `connect` to replace an expired/revoked token.
- `--basic-auth username:password` is only for separately gated test gateways; the CLI sends Basic Auth in `Authorization` and the delegation token in `X-Makucut-Authorization`.
- `connection-status` reads top-level `connected` / `data.status`; `whoami` reads `authenticated`. Only `connected: true` / `authenticated: true` confirms authentication.
- **Revisions:** use `--select work.revision` for `create-work` / `get-work` / `patch-work`; use `--select revision` for unit/shot writes, media uploads, and script-to-subtitles.

---

## 4. Environment variables & precedence

CLI priority order: **CLI flags → saved `~/.config/makucut/creator.env` → process environment variables**.

| Variable | Purpose |
| --- | --- |
| `MAKUCUT_BASE_URL` | API base URL (e.g. `https://makucut.com`) |
| `MAKUCUT_TOKEN` | Delegation token (`mc_dlg_*`) |
| `MAKUCUT_TEST_*` | Test-site overrides; if a saved `creator.env` exists it takes precedence — pass `--config /dev/null` when testing with env vars |
| `DASHSCOPE_ENDPOINT` | DashScope endpoint for Local Worker |
| `DASHSCOPE_BASE_URL` | **Ignored** by Local Worker; switch to `DASHSCOPE_ENDPOINT` |

> **Important:** Local Worker does **not** automatically source `~/.zshrc`. Export required variables in the launch shell or configured env file. Do not instruct non-technical creators to hand-edit `.zshrc`.

---

## 5. Detailed workflow paths

### 5a. Local Worker text bridge (`needs_local_text`)

```bash
step=$(node "${SKILL_DIR}/scripts/makucut.mjs" split-shots --work-id "$WORK_ID" --revision "$REV" --execution-mode local-worker --output json)
jq -e '.data.status == "needs_local_text"' <<<"$step" >/dev/null
jq -n --argjson s "$step" '{promptTier:"basic",outputSchemaVersion:1,basicPrompt:$s.data.basicPrompt,workId:$s.workId,revision:$s.revision,subject:"split-shots"}' > basic-text-req.json
node "$LOCAL_WORKER_CLI" basic-text basic-text-req.json > basic-text-out.json
jq -e 'type == "object" and (.units | type == "array" and length > 0)' basic-text-out.json >/dev/null
node "${SKILL_DIR}/scripts/makucut.mjs" split-shots --work-id "$WORK_ID" --revision "$(jq -r .revision <<<"$step")" --local-result-file basic-text-out.json --output json
```

For queued Local Worker jobs without a daemon, enqueue with `--no-wait`, run `node "$LOCAL_WORKER_CLI" run --once --work-id "$WORK_ID" --job-id "$JOB_ID"`, then `wait-job` and `get-work`.

### 5b. V5 MV recording candidates (0 platform credits)

Require `mv-v5.1` with `recordings` (supports MP3/M4A/WAV/OGG/WebM, ≤ 20 MiB, ≤ 10 min):

```bash
cli="${SKILL_DIR}/scripts/makucut.mjs"
node "$cli" upload-recording --work-id "$W" --revision "$REV" --type song --file "$AUDIO" --idempotency-key "$UPLOAD_KEY"
node "$cli" list-recordings --work-id "$W"
node "$cli" preview-recording --work-id "$W" --candidate-id "$TAKE" --file-id "$FILE" --out ./listen.wav
# Only after explicit approval:
node "$cli" adopt-recording --work-id "$W" --revision "$REVIEWED_REV" --candidate-id "$TAKE" --file-id "$FILE" --idempotency-key "$ADOPT_KEY" --confirm
```

### 5c. Existing 9-unit work: edit unit 7 only

1. `export-table --work-id "$W" --scope units` (0 credits).
2. `preflight-table --work-id "$W" --json-file ./unit7-edited.json` (retain `changeDigest`).
3. `apply-table --work-id "$W" --json-file ./unit7-reviewed.json --idempotency-key "$TABLE_KEY"`.
4. Use `patch-unit --unit-id "$U7"` for single-unit edits, `estimate-shots` for read-only estimates, and `generate-shots` only after quoting `creative_script` / `shot_frame` and explicit confirmation. Do not call `split-units` for single-unit edits.

### 5d. Delete, reorder, export, review MP4, share, and transfer

- `delete-unit`, `reorder-units` (`{"unitIds":[...]}`), `delete-shot`, `reorder-shots` (`{"shotIds":[...]}`).
- `export-video-pack --work-id "$W" --revision "$REV"` → `video-pack.zip` + `render-manifest.json` (0 credits).
- `export-review-mp4 --pack <video-pack.zip> --out <review.mp4>` (0 credits, local `ffmpeg`).
- `submit-candidate --work-id "$W" --revision "$REV"` (immutable H5 preview snapshot; requires `canSubmitCandidate` and all shots complete).
- `update-sharing --work-id "$W" --visibility h5_only|public_materials|code_materials` (requires `--allow-download --consent-confirmed` for downloads; `--access-code` 4–32 chars for code mode).
- `transfer-work` (or `export-work` / `import-work` / `verify-work`) moves editable works across environments.

### 5e. Song-first MV tables & read-only card comparison

- Run `mv-presets` first and require `mvTables.schemaVersion === 1`, `catalogVersion`, and `cards`.
- Compare a card without writes: `compare-card --work-id "$W" --scope work|unit|shot --card-id "$CARD" --version "$VERSION" --select summary`.
- For empty shot tables, `complete-shots --unit-id "$U" --json-file rows.json` previews candidate rows; `preflight-table` → `apply-table` persists reviewed diffs.

#### Personal director presets

**从作品出发。** 先写一句需要稳定复现的效果，再定范围。全片共性写在作品，某段变化放单元，单镜例外留给镜头。一次性设置直接自定义即可。需要反复使用才保存个人卡。内置卡只示范写法，只有创作者选定且展开内容吻合时才引用。

| 现在确定了什么 | 该写什么 | 核对什么 |
| --- | --- | --- |
| 只定了色彩 | 例如“暗部偏蓝，肤色保持自然”，只填色彩 | 不带入场景、机位、光影或构图 |
| 画风、色彩、光影、构图均已定 | 四项分别写入导演组合 | 未定项不要擅自填关闭。只有两项就分开写 |
| 只定了音乐节奏 | 在对应的歌曲或纯音乐中自写节奏 | 保留乐器、旋律方向和已有歌词，不套整套编曲 |

**按效果验收。** 在支持的 MV 中，正文放入下方示例的 `config.value.text`，说明放 `description`。存入个人库后，作品还没有改变。预览时比较前后值，若额外维度被关闭或覆盖，停在预览。确认应用后回读同一修订的作品，选一镜继承、一镜有例外，核对 `reference-prompts` 与 `prepare-frames` 的对应首尾帧。修改卡库也不会自动更新旧作品。

**已有商业短片。** 保持作品类型不变。先用 `get-work` 读取作品修订和响应顶层的 `commercialDirection`。返回 null 表示尚未设置。若字段缺失，先核实站点支持情况，保留草稿。用下方 `apply-preset` 命令预览和应用个人视觉卡。单项卡直接应用，组合卡只取色彩时加 `--field color`，应用完整组合时省略它。核对 `before` 与 `mvChange.direction`，保存后回读同一字段，检查背景乐、单元和单镜例外。遇到 409 重新读稿并预览。别把 `directorStyle` 分类当作自写正文。

**Choose the scope first.** For a palette alone write only color. Keep lighting, camera and composition intact. For rhythm alone keep the current song or instrumental arrangement. Use a built-in only when deliberately selected and its expanded settings fit. Preview before writing. Stop if other values change unexpectedly. After applying, check an inheriting shot and an override against the same revision of the frame preview and official pack.

商业短片在目录支持 `unitVisual` 或 `shotParams` 时，单元用 `patch-unit` 提交 `{"mvVisual":{"color":{"mode":"custom","text":"暖灰"}}}`，指定镜头用 `patch-shot` 提交 `{"mvParams":{"color":{"mode":"inherit"}}}` 恢复继承。

例如同一单元只有一镜需要抽象画风，单元用 `mvVisual.look` 保持写实，该镜用 `patch-shot` 提交 `{"mvParams":{"look":{"mode":"custom","text":"抽象织物纹理"},"composition":{"mode":"custom","text":"主体在左侧三分线"}}}`。恢复画风只提交 `{"mvParams":{"look":{"mode":"inherit"}}}`，保留构图与景别。每次写入前取最新修订。MV 选卡改用单元表 `visual.look` 和分镜表 `params.look`、`params.composition`，保留时码与其他行，预检后确认。

视频运镜选目录内可用版本，用 `apply-preset --shot-id` 预览，确认时带回 `review.changeDigest`。用新修订核对 `reference-prompts` 的 `effectiveSettings` 和正文。

**Commercial shorts.** Keep the commercial work type. Read the current revision and top-level `commercialDirection` in the `get-work` response. Null means unset. A missing field requires a site capability check. Preview the visual preset using the commands below. Omit `--field` for a single preset or a full combination. Add `--field color` to extract just color from a combination. Compare `before` with `mvChange.direction`, then read back the saved direction, music and local exceptions. On 409 read and preview again. This path handles visual settings only.

1. For a one-off choice, use the supported custom values at the intended scope. A saved card is optional. Check the live catalog for each field, level, ID and version. A work-level director preset and a shot camera value are different.
2. To reuse a combination, open the MV direction panel in Studio. Select only the requested cards or enter custom values. Review the work changes with the creator before applying. Once the direction is saved, choose **保存为导演风格预设** (save as director style preset), check the included fields, name it and save. Reopen the personal library to verify it. If the library is unavailable, keep the choices in the work and report that no reusable card was created.
3. For CLI use, check the target account and work. Get personal cards with `list-presets` and system combinations from `mv-presets` → `systemPresets`. A catalog field ID belongs in a setting where supported. It is not a combination ID.

Keep the original brief and source/version separately. Use `description` for approved notes only. It is not injected into prompts. Never copy private bindings or a cover from another project. For one dimension create a card like this, replacing the example with the creator's wording.

```json
{"name":"Palette A","description":"Source and approved notes","cover":null,"config":{"kind":"color","value":{"mode":"custom","text":"ink blue"}}}
```

- Single visual kinds are `look`, `color`, `lighting`, `composition` and `camera`. For a video camera card use the target catalog ID and version. For MV still playback use one supported [English motion](external-creative-workflow.md#optional-camera-motion-for-mv-stills). For a director combination, use `{"kind":"director","values":{...}}` with look, color, lighting and composition. Each setting is a custom value, a compatible card, or an explicit off. Never fill gaps with off or a guessed style. If only some dimensions were supplied, save separate single cards. Omit unchosen shot framing and camera.
- For music use `{"kind":"song","values":{"title":"A","genre":"folk"}}` or `instrumental` without vocals. A sound card has `kind` of `sound.song` or `sound.instrumental`, a `field` such as rhythm, and a string `value`. Apply single sound fields to a matching music kind.
- Examples below assume a connected Creator CLI. Use real IDs. Review each write first. Use different stable keys per distinct write. After unknown outcomes, read back before retrying. Default output is shown. With `--output json`, read the `data` envelope.

```sh
mc() { node "$SKILL_DIR/scripts/makucut.mjs" "$@"; }
mc list-presets
mc create-preset --json-file preset.json --idempotency-key "$CREATE_KEY"
# To revise a personal card use its current revision and the four input fields only.
mc update-preset --preset-id "$P" --revision "$CARD_REV" --json-file revised.json --idempotency-key "$UPDATE_KEY"
```

Re-list to verify name, ID, revision and effectVersion. A name collision may add a suffix. Edits to library cards do not silently update works. To save a copy, create a new preset. To transfer between works, use only selected settings, never a copied work document.

```bash
mc get-work --work-id "$W"
# Borrow just color from a director combination. Keep these arguments unchanged after review.
args=(--library personal --preset-id "$P" --version "$EFFECT" --work-id "$W" --revision "$WORK_REV" --field color)
mc apply-preset "${args[@]}"
# After the creator approves the displayed changes
mc apply-preset "${args[@]}" --confirm --idempotency-key "$APPLY_KEY"
mc get-work --work-id "$W"
```

Use the personal `effectVersion` or system `version` for --version. Omit --field for a single card or a whole combination. The default preserves manual edits in combinations. Review --replace-manual separately before overwriting them or switching music kind. A selected field becomes a manual override. Keep the preview and source snapshot outside the work for traceability. For camera use --shot-id instead of --field. Review all impacts and supply --change-digest from review.changeDigest at confirmation. Read the updated work and check prompt text, neighboring shots and media. For MV cards use the units table (`visual.look`) or shots table (`params.look`, `params.composition`). Preserve timing and other rows, preflight and confirm. Commercial shorts use native PATCH commands after checking the visual catalog for unitVisual or shotParams. For example, patch-unit with {"mvVisual":{"color":{"mode":"custom","text":"amber"}}}, then patch-shot with {"mvParams":{"color":{"mode":"inherit"}}}. To override a realistic unit style (`mvVisual.look`) for one shot, set `mvParams.look` to a custom abstract style and `mvParams.composition` to a left-third layout. Restore only look with `inherit` to retain composition and framing. Read the latest revision before each edit. Use off to disable the dimension. Check effectiveSettings and the compiled prompt on the new revision. For commercial camera cards apply-preset previews a single versioned shot change and requires its digest. Never use an MV table for a commercial short. A preview describes settings, not final model text.

For an approved manual edit, `patch-work` accepts `{"mvChange":{"op":"direction","direction":...}}` or the corresponding music operation. Start from the complete current direction or music and preserve unaffected fields. Mark edited dimensions in manual. Use the current work revision and a stable --idempotency-key. MV changes get an automatic key if omitted. Never retry an uncertain write with a fresh key. Keep the previous settings for a reviewed restore with a fresh work revision. An unavailable source version requires review, not silent substitution.

### 5f. External generation → upload back to shots and audio tracks

When a generation step or node is unavailable, unsupported, or declined on-platform, guide the creator to generate the file with their own **authorized external tool** (local or BYOK outside Makucut) and upload it back to the exact existing target (0 platform credits). Do **not** promise arbitrary node injection or completing an in-flight generation job by uploading a file.

**Three distinct states (never conflate them):**
1. **Asset ingestion (素材入库):** file bytes stored as a candidate or asset (for example `upload-recording` or `upload-asset`). Does **not** switch the active master track or change storyboard order.
2. **Binding (绑定到目标):** attaching a file to a specific shot slot or active audio track (`upload-shot`, `upload-audio`, or `adopt-recording --confirm`). Changes the draft `revision` and what playback/export uses.
3. **Job completion (任务完成):** an asynchronous server/Worker job reaching `succeeded`. Uploading a local file never marks a queued, running, or `pending_reconcile` job as complete.

**Required pre-flight and confirmation gates:**
- Always run `get-work --work-id "$W"` first to read the real `unitId`, `shotId`, `revision`, and current content of the target slot.
- Check live site capability via `manifest` (and `mv-presets` / `list-recordings` when using MV recordings) — file format and size limits follow the site `manifest`.
- If the target slot or active track already has content, show the user what will be replaced and obtain explicit approval **before** running any write command.

**Target routing and copy-pasteable examples (set `cli` first; every command uses a single valid enum value):**

```bash
cli="${SKILL_DIR}/scripts/makucut.mjs"

# Shot still / start frame
node "$cli" upload-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --slot referenceFrame --file ./start.png

# Shot motion end frame (requires framePrompts.motionType="action" on the target shot)
node "$cli" upload-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --slot endFrame --file ./end.png

# Existing video clip (does not generate video or run ASR automatically)
node "$cli" upload-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --slot videoClip --file ./clip.mp4

# Direct write: master voice / MV song (--kind must not be mixed with --type or --disposition)
node "$cli" upload-audio --work-id "$W" --revision "$REV" --kind voice --file ./song.mp3

# Direct write: full-work background music
node "$cli" upload-audio --work-id "$W" --revision "$REV" --kind bgm --file ./bgm.mp3

# Candidate recording (safe ingest, no master switch; pass --type song for vocals)
node "$cli" upload-recording --work-id "$W" --revision "$REV" --type song --file ./take.wav --idempotency-key "$UPLOAD_KEY"

# For an instrumental candidate instead, pass --type instrumental:
node "$cli" upload-recording --work-id "$W" --revision "$REV" --type instrumental --file ./take-inst.wav --idempotency-key "$UPLOAD_INST_KEY"

# Only after preview-recording and explicit user approval (high-impact overwrite):
node "$cli" adopt-recording --work-id "$W" --candidate-id "$TAKE" --file-id "$FILE" --revision "$REVIEWED_REV" --idempotency-key "$ADOPT_KEY" --confirm
```

**Overwrite risk:** `adopt-recording --confirm` writes the master track. Changing a song sets `requiresTimingReview`; adopting `instrumental` clears and disables subtitles. Always run `preview-recording` first.

**Target-specific read-back fields (do not assume `trackVersion` exists on all targets):**
- After `upload-shot`: run `get-work --work-id "$W"` and verify the new `revision` plus the target shot's `referenceFrame.startFrame` (`referenceFrame`), `referenceFrame.endFrame` (`endFrame`, only when `motionType=action`), or `videoClip` field.
- After `upload-audio --kind voice` or `--kind bgm`: run `get-work --work-id "$W" --select work.audioMaster --output json` and verify the top-level `revision` plus `data.voice.file.fileId` or `data.bgm.file.fileId`.
- After `upload-recording`: run `list-recordings --work-id "$W"` and verify the new `revision` plus the candidate's `candidateId`, `fileId`, type, duration, and source.
- After `adopt-recording --confirm`: read back `master` via `list-recordings --work-id "$W"` and `get-work --work-id "$W"`, verifying `master.fileId`, `master.trackVersion`, `requiresTimingReview`, `audioMaster.voice.file.fileId`, and the new `revision`.

**Recovery:**
- On `409 REVISION_CONFLICT`: stop, call `get-work`, inspect concurrent edits, and merge with user confirmation before re-uploading (never change `--idempotency-key` to force a retry).
- On `413` or timeout / unclear receipt: stop, inspect `get-work` or `list-recordings` first, preserve the local file and any `traceId` / `jobId`, and never blindly re-upload or auto-compress.
- On `pending_reconcile`: stop and ask the user to check Studio → Recent Jobs.

---

## 6. Billing & ASR quota FAQ

- **Voice generation (`voice_line`):** quoted in credits (`finalCredits`). Show the quote and confirm before submitting.
- **Platform ASR (`generate-subtitles --source voice|video`):** **0 credits**, consumes cumulative **ASR quota** (`freeRemaining` / `paidRemaining` in `asr_quotas`; 10 free uses per account, +7 uses per US$1 of credit-pack purchases). Do not poll `asr-quota` proactively.
- **On `402 INSUFFICIENT_CREDITS` with `reason: "asr_quota_exhausted"`:** tell the user quota is exhausted, run `payments-catalog` / `create-checkout --sku <id> --return-url /me`, and hand over `checkoutUrl`. Never automate payment.
- **External SRT / `source: "script"`:** **0 credits**, **0 ASR quota**.
- **Media uploads, `download-media`, and draft preview:** **0 credits**.

---

## 7. Troubleshooting FAQ

| Symptom | Action |
| --- | --- |
| `401 Unauthorized` | Re-issue a `mc_dlg_*` delegation token in Studio → Agent Delegation and re-run `connect`. Do not guess tokens. |
| `needs_platform_confirmation` | Show the quoted `finalCredits` and exact parameter (`confirmPlatform: true` in JSON), then re-run only after explicit approval. |
| Local Worker missing `--test-gateway` | Re-run the `basic-text` command with `--test-gateway` pointing to the test gateway configuration. |
| `409 WORKFLOW_PREREQUISITE_REQUIRED` | Run `state --work-id <id>`, complete missing prerequisites (e.g. `configConfirmed: true` or audio + timed subtitles), refresh `revision`, and retry. |
| `409 REVISION_CONFLICT` | Run `get-work`, merge onto the latest `revision`, and retry. |
| `pending_reconcile` | Stop immediately. Do **not** resubmit. Report `jobId` so the user clicks "Check status" in Studio → Recent Jobs. |
| `413` on audio upload | Keep the draft, check `list-recordings` first, report `.error.httpStatus` and optional `traceId`. Do not auto-retry or compress without consent. |
| `DASHSCOPE_BASE_URL` ignored | Set `DASHSCOPE_ENDPOINT` in the launch shell (Local Worker does not read `.zshrc`). |

## Mixed MV playback

1. Read the latest work. Pick an unfrozen shot with a selected first frame and note its unit ID, shot ID, revision and exact length in milliseconds (`endMs - startMs`). Keep the image pair and camera settings for fallback. If `productionMode` is explicitly `still`, get agreement to change that shot to `video` with valid frame prompts first. Do not rewrite the shot table just to attach footage.
2. Prepare the finished shot externally. Use an inline-compatible MP4 (H.264, yuv420p, fast start) matching the work aspect ratio, at most 20 MiB. WebM is also accepted where the browser supports the codec. Trim to the cut, remove all audio and private metadata. The file must cover the whole shot. For a 5.20 s cut, an example local conversion is:
   ```sh
   ffmpeg -n -i source.mp4 -map 0:v:0 -t 5.20 -an -map_metadata -1 -c:v libx264 -pix_fmt yuv420p -movflags +faststart clip.mp4
   node "$cli" upload-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --slot videoClip --file ./clip.mp4
   node "$cli" get-work --work-id "$W"
   ```
3. Confirm the returned file ID in both `videoClip` and `mv.selected` for that shot, the measured duration, and unchanged first/last images. Refresh the revision before each subsequent upload. Stop and read back on any uncertain result. In Studio preview, check the cut into and out of the video, pause and scrub. A selected long-enough video plays from its start, muted, until the shot ends. The master, effects and subtitles keep their timeline. Other shots retain image motion and any eligible end-frame dissolve. Short or unselected clips fall back to images. An unreadable video should be replaced with a browser-compatible file.
4. Ask the author to explicitly include selected videos and desired end frames in Share work, then create the link or update the existing access settings. The whole approved file is accessible, including any original sound and unused footage. Muting is playback only. New or replaced video files require fresh inclusion. No need to revoke a link. Check the live H5 link. Only an authorized operator can activate a new wall snapshot. Existing snapshots do not change. Never publish or activate on the creator’s behalf without authorization.
