---
name: makucut-creator
description: Author and reuse creator-defined visual and music settings (自写模式卡). Bring a storyboard from any directing Skill or a human author into Makucut Studio through the Agent API. Map, validate, save and verify editable work without choosing its style. Use when the user asks to create a Makucut MV, narration, or hook; upload local storyboards, images, audio, or clips (0 credits); generate ideas, outlines, units, assets, shots, subtitles, and audio through the platform API; or export a video pack for external final rendering.
---

# Makucut Creator Skill

## 模式卡原则 · Author your own settings

**优先按作品自写，内置卡只作范例。** 创作者或其选定的 Skill 决定画面和声音。只写已定维度，保留其他设置与局部例外。一次使用可直接自定义，需要复用再存个人卡。查目录不等于选卡。先预览，再按授权应用并回读。

Start from the creator’s brief for visuals and sound. Built-ins are optional examples. Preserve unspecified choices and local overrides. Save a personal card only for reuse. Preview, apply with approval and verify.

[自写、应用和核对 · Agent reference](references/guidebook.md#personal-director-presets)

给用户说明时，链接当前站点的[中文产品指南](https://makucut.com/zh/guide#presets)或 [English product guide](https://makucut.com/guide#presets)。使用测试站时沿用当前站点地址。

## 从导演稿到可核对的作品 · Everyday workflow

1. 先用 `get-work` 核对作品类型、修订和目标单元。允许人工稿和第三方导演稿。只有作者要求官方建议时才使用 Director。文字盲评先比较内容与理由，揭晓后由作者选用、综合或保留原稿。评分不会授权改稿。
2. MV 先确认主轨与歌词时间，再排视觉大纲和镜头。创意视频可以先定画面再选背景乐。区分纯音乐、歌词和旁白。试听候选后明确采用，保存字幕后刷新核对时间。
3. 创意库注明参考版本、借鉴与排除项，只升级选中的引用。内部参考不自动送模。要让模型看到的角色、场景和道具需明确绑定。角色三视图按下文验收。
4. MV 官方目录用 `mv-presets`，创意视频用 `mv-presets --pipeline-id visual_led_v1`，个人库用 `list-presets`。按来源、ID 和生效版本定位。MV 和商业短片沿用各自作品类型。商业稿用 `get-work` 响应顶层 `commercialDirection` 核对原值，null 表示未设置，缺字段先检查站点支持。不要创建占位 MV。
5. `apply-preset` 先预览。组合只借色彩加 `--field color`，单项卡直接用。核对 `before` 和 `mvChange`，确认后用同一修订和幂等键保存，回读一镜继承、一镜例外。只改动作时保留首尾状态、服装、色彩和机位。未指定字段保留原值。冲突时重新读取并预览。

## 单镜改词与回读

商业短片先查 `visual_led_v1` 的 `modeCards.supportedVisualOps`。支持 `unitVisual` / `shotParams` 时用 `patch-unit` 的 `mvVisual` 或 `patch-shot` 的 `mvParams`，只提交改动项。单元画风用 `mvVisual.look`，单镜画风和构图用 `mvParams.look`、`mvParams.composition`，`framing` 只管景别。逐项按单镜 → 单元 → 作品取值。选卡传 `card`、ID 和版本，自写用 `custom`，恢复上级用 `inherit`，停用用 `off`。视频运镜用 `apply-preset --shot-id` 先预览再按摘要确认。商业稿不用 MV 整表。MV 选卡用单元表的 `visual` 或分镜表的 `params`，先预检差异再确认。回读 `effectiveSettings` 和提示词核对生效来源。

先用 `get-work` 取修订和原镜。按作品、单元、镜头 ID 用 `patch-shot` 写当前修订。只改焦段时商业短片用 `mvParams.framing` 自填，MV 在 `params.framing` 原文里替换焦段，保留景别。没有独立焦距字段。别把焦段填进运镜 `camera`。MV 单镜写入会转为自定义。

双端动作镜只改停顿时，复制完整 `framePrompts`，只改其中的 `action` 再整组提交。单改旧 `params.action` 不会更新结构化动作。`params` 按键合并，数组整项替换。写前写后按各自修订核对 `reference-prompts --stage` 的正文和有序引用。MV 用 `firstFrame / lastFrame / motion`，商业短片用 `frame_start / frame_end / motion`。静帧只核首帧。修订冲突先重读。

## 首尾帧生产与交图

按[生产操作说明](references/frame-production.md)用 `prepare-frames` 取平台正文与按序原图。自带生图或人工交图无需适配器，配置执行可选。两者统一用 `upload-shot --pack ... --key ...` 回填选定图片，手交加 `--file`。不得本地重写生产词或自行丢图。

在 Studio 按帧位上传、替换或移除构图草图。回读 `compositionSketches`，只换首帧时核对尾帧和已采用的 `referenceFrame` 不变。草图仅约束姿态和构图。首尾帧参考图上限按所选渠道与模型核对。带草图尾帧需支持定向领取的站点和 Worker，确认任务为 shot_last_frame 后用同一适配器加 `--frame end`，成功后回读 `referenceFrame.endFrame` 并核对首帧和草图未变。需要自配生图命令并自动回填时见 [Local Worker](../makucut-local-worker/SKILL.md)，Creator 的 --profile 执行仅保留本地结果。用 `check-frames --pack "$PACK"` 检查修订、帧位、文件摘要、编号和用途。输入变化重新导出。渠道不支持全部参考时先停止说明。

手动交图用 `upload-shot --pack "$PACK" --key "$KEY" --revision "$REV" --file "$IMAGE"`，适配器结果省略文件参数。回读目标帧位，分别报告已上传、已采用和实际执行凭据。外部手交不能证明模型实际使用了包内输入。最终交剪辑前核对已选版本、音轨、字幕与时间线。

首尾帧包只交图。MV 素材图可预览 `asset`，运动视频可预览 `motion`，均无同等生产包。交素材用 `upload-asset`，交镜头视频用 `upload-shot --slot videoClip`，按 ID 回读核对。详见当前站点[单镜示例与草图接口](https://makucut.com/zh/guide#frames)或 [English guide](https://makucut.com/guide#frames)。

## 角色三视图 · Character turnaround

每个角色交付一张横版合图。画面从左到右并排展示同一人的正面主定妆、90° 侧面、背面，三面全身等比例，造型一致。生成、审图、抽次和验收均按整张合图计算。先看原图再入库，旧界面仅将整图上传一次到 `front` 主图位。不得按三个槽位拆图、补单面或重复上传。存量分图留作历史参考，未授权不覆盖或删除。详见[素材用途与验收](references/work-format.md#character-turnaround)。

Makucut is a **pre-render creative tool** (final 1080p/4K rendering and publishing happen outside Makucut).

Use the creator’s chosen directing Skill or their own brief. Any visual style is welcome. Map the selected wording to the [MV handoff format](references/external-creative-template.md). Do not load a director, append house prompts, fill optional style choices or rewrite lyrics unless asked. Keep existing choices on edits. Flag missing required inputs and anything the format cannot represent.

> **Full docs:** Onboarding, registration, install, env vars (`MAKUCUT_TEST_*` vs `creator.env`, `DASHSCOPE_ENDPOINT`, `.zshrc`), detailed workflows (Mode A/B, local bridge, 9-unit edit, MV tables, recordings), billing FAQ, and troubleshooting live in **[references/guidebook.md](references/guidebook.md)**. Schemas, upload limits, `mv.direction`/`mv.music` mapping, and SRT rules live in **[references/work-format.md](references/work-format.md)**.

For [MV subtitle typography, position and timed effects](references/subtitle-style.md), use patch-work with subtitleStyle. Keep visibility, text and timing independent. Verify Studio, H5 and export separately.

For public [creative credits and scoped token reports](references/creative-credits.md), confirm attribution before writing. Use get-work and patch-work with credits. Never infer names or token totals.

For shot sound effects, follow [Schedule, verify and export SFX](references/shot-sfx.md). Preserve existing asset references. Report attachment and audible playback separately.

## 1. Workflow prerequisites and costs

Confirm **free vs paid** and **local vs platform** before any metered step. Never infer prices from cards, memberships, or prior jobs.

- **MV:** use the approved master track (`upload-audio --kind voice` or an adopted recording), then confirm timing before placing shots. Preserve supplied lyrics and prompts. For a new work see [required fields](references/work-format.md). Use approved timing if already available.
- **Timing step (plain-language gate):** before entering timing, explain in plain language that timing aligns each lyric/line to when it is actually sung or spoken. Do **not** guide creators to type timestamps manually; offer only two options:
  1. **Platform ASR auto-align** (`generate-subtitles --source voice`): **0 credits**, consumes cumulative **ASR quota** (`freeRemaining` / `paidRemaining` in `asr_quotas`).
  2. **Local DashScope ASR → upload SRT** (0 credits, 0 ASR quota): `preflight-srt` → `save-srt --save-draft` (see [references/work-format.md](references/work-format.md#2a-subtitles-and-alignment)).

## 2. Style, custom dimensions, and Studio `{}` JSON editing

- Run `node "${SKILL_DIR}/scripts/makucut.mjs" manifest` first (`GET /api/v1/agent/manifest`) and use `mv-presets` for supported fields and versions, without adopting a style. Unknown `genre` / `directorStyle` normalize to `"other"`.
- `create-work` requires `title`, `genre` and `directorStyle`. If no classification fits, use the agreed `other` classification and preserve the supplied wording. Required metadata does not authorize inventing a look. [Use or save a personal preset](references/guidebook.md#personal-director-presets).
- **Custom dimensions:** creators may customize look, composition, lighting, color, genre, and music freely via `mv.direction` / `mv.music` (see [references/work-format.md](references/work-format.md#style-single-source-of-truth-mvdirection--mvmusic)).
- **Direct JSON editing:** Studio also supports clicking `{}` to edit the work JSON directly.

## 3. Core CLI commands

Always call via `SKILL_DIR` (Node 22+, zero dependencies):

```bash
export SKILL_DIR="<directory containing this SKILL.md>"
node "${SKILL_DIR}/scripts/makucut.mjs" manifest
node "${SKILL_DIR}/scripts/makucut.mjs" whoami
```

| Command | Purpose |
| --- | --- |
| `connect` / `connection-status` | Save/verify `mc_dlg_*` privately in `~/.config/makucut/creator.env` |
| `list-presets` / `create-preset` / `update-preset` | Inspect or save a [personal card](references/guidebook.md#personal-director-presets). Use a single dimension when only one was specified. |
| `apply-preset` | Preview a work change, borrow one dimension with `--field color`, or target a camera at one shot. Confirm only after review. |
| `mv-presets` / `compare-card` | Browse MV cards & run read-only impact comparison (0 credits) |
| `create-work` / `get-work` / `patch-work` | Create/read/edit draft (`title`, `genre`, `directorStyle` required; set `"configConfirmed": true` before outline/units) |
| `generate-ideas` / `generate-outline` | Generate ideas or refine outline |
| `split-shots` / `render-shot-frames` | Split storyboard or render first/end frames |
| `build-assets` / `upload-asset` / `upload-shot` | Create/upload character, scene, prop, sfx, or shot media (0 credits; never create `kind: "bgm"` assets) |
| `upload-audio` / `upload-recording` / `adopt-recording` | Upload MV song (`--kind voice`) or V5 recording candidates (0 credits) |
| `generate-subtitles` | `source: "script"` (0 credits) or `source: "voice"|"video"` (0 credits + ASR quota) |
| `compare-srt` / `preflight-srt` / `save-srt` / `export-srt` | External UTF-8 SRT timing preview/save/export (0 credits) |
| `generate-music` / `generate-audio` | BGM or confirmed platform song/voice (`voice_line` / `music` quote required) |
| `download-media` | Download work audio/media through the authenticated proxy (0 credits) |
| `export-table` / `preflight-table` / `apply-table` | Whole-table edits for outline, units, and shots (0 credits) |
| `export-video-pack` / `export-review-mp4` | Export `video-pack.zip` or local 720p review MP4 (0 credits) |
| `submit-candidate` / `update-sharing` | Build H5 preview snapshot & configure share link (`--visibility h5_only\|public_materials\|code_materials`) |
| `quote` / `wait-job` / `state` / `preview-manifest` | Fetch `finalCredits` quote, poll jobs, check readiness |

## 4. Execution mode & billing rules

- Pass `--execution-mode auto` by default. New local execution requires active membership, positive Worker concurrency, and `localWorkerAccess.eligible=true`.
- **Platform generation requires explicit approval:** quote the exact scope (`node "${SKILL_DIR}/scripts/makucut.mjs" quote --json '...'`), show `finalCredits`, and only after approval pass `--execution-mode platform` with `"confirmPlatform": true`.
- **Platform two-step shots:** split with `mode: "storyboard_only"` first, then `mode: "frames_only"` (`storyboard_and_frames` is unsupported in platform mode).
- **ASR quota (`402`):** do not poll `asr-quota` proactively. Only when `generate-subtitles` returns `402` with `reason: "asr_quota_exhausted"`, inform the user and offer `payments-catalog` / `create-checkout --sku <id> --return-url /me`. Never automate payment.
- **Studio entry point:** always link `${MAKUCUT_BASE_URL}/studio/` (not root `/`).

## 5. Safety rules

1. **Never blindly retry `pending_reconcile` jobs.** Stop, report `jobId`, and ask the user to click "Check status" in Studio → Recent Jobs.
2. **Respect `revision` / `If-Match`.** On `409 REVISION_CONFLICT`, call `get-work`, merge, and retry.
3. **Never leak credentials or ask for provider keys.** Tokens stay in `~/.config/makucut/creator.env`; user provider keys stay local.
4. **Confirm every write:** read back with `get-work` / `state` / `preview-manifest` before declaring delivery.
5. **MV shots:** keep each shot `<= 10000` ms (`10s`); if `storyboardReviewRequired` is set, review shots and clear via `patch-work --json '{"clearStaleStages":["storyboard"]}'`.
6. **Do not over-promise:** never claim membership is on sale or includes consumable credits, and never claim Makucut renders or hosts the final video.

- **Mix video shots and moving stills:** [Upload, check duration, preview and include selected clips in H5](references/guidebook.md#mixed-mv-playback). Keep first frames, prepare silent footage and ask the author before sharing.
- **Missing node / external generation upload:** when a capability or slot is not generated on-platform, guide the user to generate the file with their own authorized external tool and upload it to the exact existing target (`upload-shot`, `upload-audio`, or `upload-recording` → explicit `adopt-recording --confirm`). Fetch real IDs and `revision` first, get consent before overwriting existing media, read back target-specific fields after upload, and never promise arbitrary node binding or auto-completing generation jobs. See **[references/guidebook.md](references/guidebook.md#5f-external-generation--upload-back-to-shots-and-audio-tracks)**.

For step-by-step Mode A, Mode B, Local Worker `needs_local_text` bridge, 9-unit edit, MV tables, recording candidates, and troubleshooting, read **[references/guidebook.md](references/guidebook.md)**.

For an external director Skill or a hand-written MV storyboard, use the [external creative workflow](references/external-creative-workflow.md) and its [handoff template](references/external-creative-template.md). Keep the selected wording. For a new custom MV shot camera use only `static`, `zoom_in`, `zoom_out`, `pan_left` or `pan_right`. Stop after preflight for human review.

## MV posters and image stories

Use only creator-approved public copy and images. Check installed `set-poster --help` and the target site's OpenAPI first. These writes update live sharing without changing the selected shot media or generating media. Confirm the work ID and read the new revision after **each** write. Treat these commands as separate examples.

```sh
node "${SKILL_DIR}/scripts/makucut.mjs" set-poster --work-id "$W" --aspect 9:16 --file ./portrait.jpg --revision "$REV"
node "${SKILL_DIR}/scripts/makucut.mjs" set-poster --work-id "$W" --aspect 16:9 --shot-id "$S" --frame startFrame --revision "$REV"
node "${SKILL_DIR}/scripts/makucut.mjs" set-poster --work-id "$W" --aspect 9:16 --clear upload --revision "$REV"
node "${SKILL_DIR}/scripts/makucut.mjs" patch-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --json '{"publicDescription":"夜雨落在窗外，他在灯下写信。"}'
```

Each aspect keeps its upload and shot binding independently. Still uploads (PNG, JPEG or WebP, ≤10 MiB, ≤4096 px per side) are centered and cropped to 1080×1920 or 1920×1080 WebP. Upload takes priority. Use `--clear upload` to reveal the bound frame or `--clear shot` to remove the binding. A bound startFrame or endFrame keeps its original proportions. Crop to the slot at presentation. Re-select after frame replacement. Hidden or unapproved frames are excluded from sharing. Check work.posters, then the public preview. The default coverUrl uses the work orientation, then the other poster, then the first visible start frame. The render manifest lists available posterPaths. A wall snapshot requires separate owner action to update.

For image stories, set publicDescription (plain text ≤1000 characters, empty string clears) per shot. Never copy private notes or prompts automatically. GET /api/v1/works/{workId}/public returns work.coverUrl, optional work.posterUrls by aspect and manifestUrl. Use ?watch=live for current share. Resolve units[].shots[].display.startFramePath relative to the manifest URL, including for video shots. Render display.text when present. Null or missing means unavailable. Ignore videoPath, endFramePath and audio in image-only readers. Legacy manifests without display may use mediaPath only for mediaType=image. Never guess a URL.

## Public work introduction

Read the latest work, check the author's approval for public copy and verify the target OpenAPI supports publicSummary. Use plain text up to 300 characters (UTF-16 units). This is a work-level introduction, separate from each shot's publicDescription. Never infer it from private notes.

```sh
node "${SKILL_DIR}/scripts/makucut.mjs" patch-work --work-id "$W" --revision "$REV" --json '{"publicSummary":"一封从巴山寄到江南的信，写了满纸的雨。"}'
```

Read back the work and the live share (?watch=live). Omit the field to keep it or send null to clear it. A public refresh with equivalent access keeps the existing wall snapshot, including its original introduction and landscape poster. Only an administrator can promote a new snapshot. Preserve all intended frame and clip permissions when refreshing. Revoking, adding a passcode or withdrawing media permissions can hide an old release. Never change permissions or activate a release to test a description.

## 作品内共享素材卡文字

用 `get-work` 核对作品修订与素材 ID。用 `patch-asset` 预览单字段修改，明确保存时加 `--save` 并核对回读。共享描述可能进入多镜，制图词可保留单张图的要求。内容取舍由创作者决定。[调用示例与影响范围](references/asset-text.md)
