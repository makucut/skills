# Makucut `work.json` 数据格式、分享与接口速查

本文是给外部 Agent 在「自带生成（模式 A）」与「平台生成（模式 B）」中读写 Makucut 作品的精简字段参考。动态枚举与最新端点请始终以 `GET /api/v1/agent/manifest`（`node "${SKILL_DIR}/scripts/makucut.mjs" manifest`）返回为准。

---

## 1. 作品顶层结构（`schemaVersion: 1`）

| 字段 | 类型 / 取值 | 说明 |
| --- | --- | --- |
| `schemaVersion` | `1` | 固定为 `1` |
| `id` | `wrk_<8-32 chars>` | 作品 ID（服务端生成） |
| `revision` | 正整数 | 乐观锁版本号，每次写操作递增 |
| `title` | `string` (1–120 字) | **创建必填**：作品标题 |
| `mode` | `"watch"` | 当前开放观看型作品（`"interactive"` 暂未上线，调用会返回 `501`） |
| `subType` | `"mv" \| "narration" \| "hook" \| null` | 观看型子类；缺省可用 `"narration"` |
| `workflowOrder` | `"audio_first" \| "video_first"` | 制作顺序：先音后画（默认）或先画后音 |
| `genre` | `string` | **创建必填（无服务端默认）**：题材 ID，未知或自定义可直接传 `"other"` |
| `directorStyle` | `string` | **创建必填（无服务端默认）**：风格 ID，未知或自定义可直接传 `"other"` |
| `aspectRatio` | `"9:16" \| "16:9" \| "1:1"` | 画幅，默认 `"9:16"` |
| `outline` | `{ hook, progression, ending, notes }` | 作品大纲四段文本 |
| `audioMaster` | `AudioMaster` | 主配音、全剧 BGM 与字幕总控 |
| `assets` | `AssetCard[]` | 作品素材卡集合 |
| `units` | `ProductionUnit[]` | 制作单元与分镜序列 |

### 安全兜底策略（`"other"` Fallback）

`create-work` 要求显式传入 `title`、`genre` 与 `directorStyle`。当外部 Agent 传入未列入平台预设列表的 `genre`、`directorStyle` 或 `unit.recipe.presetId` 时，服务端不会因枚举不匹配返回 `400`，而是自动归一到安全兜底值 `"other"`（并在允许的备注字段中保留自定义说明）。

---

## 2. `audioMaster`（配音 / BGM / 字幕）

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
    "scriptText": "第一句台词\n第二句台词",
    "cues": [
      {
        "id": "cue_01JFK9A0B1C2D3E4",
        "startMs": 0,
        "endMs": 3000,
        "text": "第一句台词",
        "unitId": "uni_01JFK9A0B1C2D3E4"
      }
    ]
  }
}
```

关键约束：
- **关闭 BGM（`noBgm`）**：将 `audioMaster.bgm.enabled` 设为 `false`。
- **关闭字幕（`noSubtitles`）**：将 `audioMaster.subtitles.enabled` 设为 `false`。
- **BGM 淡入淡出与音量**：`fadeInMs` / `fadeOutMs` 为非负整数毫秒，`volume` 为 `0`–`100` 整数。
- **字幕时间轴 `cues[]`**：
  - `id` 需符合 `cue_<8-32 chars>`；
  - `startMs >= 0` 且 `endMs > startMs`；
  - `text` 长度 1–200 字符；
  - 列表必须按 `startMs` 升序排列且不可重叠（后一条 `startMs >= 前一条 endMs`）。

---

### 2a. 字幕写入与对齐

- **自带准确时间戳**。清单 `features.externalSubtitleCuesSupported` 为真时，用 `patch-work` 更新 `audioMaster.subtitles`，可同时提交 `enabled`、`scriptText` 和 `cues`。传入 `cues` 替换整部时间轴，按前述 Cue 规则校验，最多 5000 条。此操作 0 平台积分，单位为毫秒。
- **自行按镜头排字幕**。已有文稿时用 `generate-subtitles` 的 `source: "script"`，有分镜时按镜头分配时间，0 平台积分。同步响应为 `{ subtitles, revision }`，可回读后调整 Cue 并写回。
- **从口播稿一次生成配音和字幕**。用 `generate-audio`，传 `kind: "voice"`、`includeSubtitles: true`、`scriptText`。音轨和 Cue 在同一修订版本写入。可省略 `voicePresetId` 使用默认音色，或传入所用地域支持时间戳的 CosyVoice 音色 ID。
- **已有录音转字幕**。上传独立配音，再用 `generate-subtitles` 的 `source: "voice"`。已有原稿时可用 `preserveScriptText: true` 保留它，有时间的 Cue 仍来自录音识别。没有原稿会写入识别文字。
- **配音生成**使用 `voice_line` 报价（平台积分或百炼 BYOK，1 积分/条）；**ASR 转字幕**不扣积分，但消耗账户 ASR 次数（见 2b）。两者都返回 `202 { job, replayed }`，用 `wait-job` 等成功，再用 `get-work --select work.audioMaster` 读取。生成的 MP3 可用作品授权访问 `GET /api/v1/works/:workId/media/<voice.file.fileId>.mp3`。
- SRT 可转换为 Cue 导入或用于独立渲染。合并多段语音时，应先把每段时间戳换算到总时间轴，处理相邻重叠。

```json
{
  "audioMaster": {
    "subtitles": {
      "enabled": true,
      "scriptText": "钥匙在柜上。",
      "cues": [{ "id": "cue_import0001", "startMs": 100, "endMs": 1600, "text": "钥匙在柜上。" }]
    }
  }
}
```

### 2b. ASR 次数、`402` 与积分包购买

转字幕（`generate-subtitles` 的 `source: "voice"` / `"video"`）调用第三方云端 ASR，**不扣平台积分，但消耗账户累计 ASR 次数**：

- 每个账号免费 10 次；之后按实际支付的美元金额折算，每 US$1 的积分包购买增加 7 次。
- 次数累计、不按日重置；先消耗免费次数，再消耗购买次数。BYOK 与平台模式都会消耗该次数；委托令牌仍需 `voice_line` 能力。
- **不要轮询或主动展示剩余次数**。Studio 网页不会主动显示，Agent 也不应在正常流程中查询或在交付总结中汇报。只有用户主动询问剩余次数或排查 `402` 时才查询。

查询命令：

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota
```

对应 `GET /api/v1/billing/asr-quota`，响应示例：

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

次数耗尽时，`POST /api/v1/works/:workId/subtitles/generate` 返回 `402 INSUFFICIENT_CREDITS`，错误上下文包含 `reason`、`feature`、`freeRemaining`、`paidRemaining`、`catalogEndpoint` 与 `checkoutEndpoint`：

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

此时应告知用户「ASR 转字幕次数已到限额，购买积分包后可恢复额度。」并可直接使用错误上下文里的 `catalogEndpoint` 与 `checkoutEndpoint`；不要自动重试同一请求。需要购买时：

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" payments-catalog
node "${SKILL_DIR}/scripts/makucut.mjs" create-checkout --sku <id> --return-url /me
```

- `payments-catalog` → `GET /api/v1/payments/catalog`，返回 `{ enabled, skus }`；每个 SKU 含 `id`、`label`、`credits`、`amountCents`、`currency`。
- `create-checkout` → `POST /api/v1/payments/checkout`，请求体 `{ "sku": "<id>", "returnUrl": "/me" }`，请求头自动携带 `Idempotency-Key` 与 `Origin`（默认当前 API 站点 origin，可用 `--origin <url>` 覆盖）；返回 `{ orderId, checkoutUrl }`。
- 把 `checkoutUrl` 交给用户在浏览器自行完成支付。**不得自动化支付，也不得索要或代填银行卡信息。**

## 3. `assets[]`（素材卡）

`assets[]` **仅允许 4 种 `kind`**：
- `character`（角色）
- `scene`（场景）
- `prop`（道具）
- `sfx`（音效）

> **重要**：**绝对禁止**创建 `kind: "bgm"` 的素材卡。背景音乐统一通过 `audioMaster.bgm`（全剧）或 `unit.bgmOverride`（单元覆盖）管理。

不同 `kind` 上传文件时允许的 `role`（CLI 可用 `--role` 或 `--view`；若省略 `--role`，CLI 会自动按 `asset.kind` 推断默认角色）：

| `asset.kind` | 允许的 `role` | CLI 默认推断 `role` | 文件类型 |
| --- | --- | --- | --- |
| `character` | `front`、`side`、`back` | `front` | 图片（PNG / JPEG / WebP） |
| `scene` | `primary`、`extra` | `primary` | 图片（PNG / JPEG / WebP） |
| `prop` | `primary` | `primary` | 图片（PNG / JPEG / WebP） |
| `sfx` | `audio` | `audio` | 音频（单条音效 ≤ 30 秒） |

---

## 4. `units[]`（制作单元）与 `shots[]`（分镜）

### 制作单元（`ProductionUnit`）

- `id`：`uni_*`
- `title`：单元标题（1–120 字）
- `outline`：本段大纲
- `script`：本段台词 / 口播文案
- `recipe`：`{ presetId: string | null, customNote: string }`（单层画面配方；自定义配方使用 `presetId: null`，未知 ID 也按自定义处理）
- `bgmOverride`：`{ mode: "inherit" | "custom" | "mute", file: MediaFileRef | null, fadeInMs, fadeOutMs, volume }`
- `nodeType`：当前固定 `"watch"`，`flow: { nodeType: "watch", nextUnitId: string | null }`

### 分镜（`Shot`）

- `id`：`sht_*`
- `title`：分镜标题（≤ 120 字）
- `startMs` / `endMs`：非负整数毫秒，且严格满足 `endMs > startMs`
- `visualNotes`：画面说明
- `params`：
  ```json
  {
    "action": "主体动作",
    "framing": "景别",
    "camera": "镜头运动",
    "color": "色调",
    "lighting": "光线",
    "overrides": [{ "key": "custom_key", "value": "custom_value" }]
  }
  ```
- `assetIds`：引用的素材卡 ID 数组（`ast_*`）
- `prompt`：分镜画面描述（自带生成模式可留空或填自有描述）
- `referenceFrame`：`{ startFrame: MediaFileRef | null, endFrame: MediaFileRef | null }`
- `videoClip`：`MediaFileRef | null`

---

## 5. 媒体上传接口与体积上限（全部 0 积分）

所有媒体上传使用 `multipart/form-data`。建议由 CLI 携带当前版本号；若同时提交 `If-Match` 和表单 `revision`，两者须相同。CLI 在 `upload-shot`、`upload-asset`、`upload-audio` 中支持省略 `--revision`——未传时会自动先 `GET /api/v1/works/:workId` 取当前最新 `revision` 再上传。服务端会校验文件魔数（magic bytes）、MIME 类型与体积上限：

| 类别 | 支持格式 | 单文件上限 | 端点与关键表单字段 |
| --- | --- | --- | --- |
| 分镜参考帧 | PNG / JPEG / WebP | **≤ 10 MiB** | `POST /api/v1/works/:workId/units/:unitId/shots/:shotId/upload`（`file`、`slot=referenceFrame` 可选） |
| 分镜短视频 | MP4 / WebM | **≤ 20 MiB** | `POST /api/v1/works/:workId/units/:unitId/shots/:shotId/upload`（`file`、`slot=videoClip` 可选） |
| 素材卡图片 | PNG / JPEG / WebP | **≤ 10 MiB** | `POST /api/v1/works/:workId/assets/:assetId/upload`（`file`、`role`、`replaceFileId` 可选） |
| 素材卡音效 | MP3 / WAV / M4A / OGG / WebM | **≤ 20 MiB**（≤ 30s） | `POST /api/v1/works/:workId/assets/:assetId/upload`（`file`、`role=audio`） |
| 全剧配音 / BGM | MP3 / WAV / M4A / OGG / WebM | **≤ 20 MiB** | `POST /api/v1/works/:workId/audio/upload`（`file`、`kind=voice\|bgm`） |

上传分镜参考帧或短视频片段后，服务端会自动对齐该分镜的 `renderedInputHash`（清除 `stale` 待更新状态），并递增作品 `revision`。

---

## 6. 并发控制与幂等头

- **乐观锁**：每次修改草稿正文或素材均沿用服务器返回的修订号。CLI 对有版本约束的请求同时写入 `If-Match` 和正文或表单的 `revision`。遇到 `409 REVISION_CONFLICT` 时读取错误上下文中的 `currentRevision` 或执行 `get-work` 后合并重试。
- **幂等键**：计费与异步生成端点（`generate-*`、`split-units`、`refine-outline`、`submit-candidate`、`export-video-pack`、`create-checkout`）均需携带唯一 `Idempotency-Key`（CLI 自动生成 UUID）。
- **任务终态与对账**：异步任务轮询 `GET /api/v1/jobs/:jobId`，终态为 `succeeded` / `failed` / `cancelled`；遇到 `pending_reconcile` 必须立即停止等待并提示用户人工核对，严禁自动重提。

---

## 7. 导出制作包、申请上墙与分享设置（0 积分）

### `export-video-pack`（`POST /api/v1/works/:workId/export/video-pack`）
- 可选字段：`includeRawAudio`（boolean）、`includeSubtitles`（boolean）。
- 返回异步 `job`（`202`），`wait-job` 完成后可通过 `GET /api/v1/works/:workId/export/video-pack/:jobId/download` 下载 `video-pack.zip`。

### `submit-candidate`（`POST /api/v1/works/:workId/candidates`）
- 可选字段：`notes`（string，版本或上墙推荐语）。
- 需委托令牌具备 `canSubmitCandidate: true`。返回 `release.releaseId`、`release.previewUrl` 与 `deduplicated`。
- `previewUrl` / `playUrl` 的主机名由服务端环境变量 `MAKUCUT_PUBLIC_ORIGIN` 决定（未配置时默认 `https://makucut.com`）。

### `update-sharing`（`PATCH /api/v1/works/:workId/sharing`）

请求体精确结构（`UpdateSharingRequestSchema`）：

| 字段 | 类型 / 取值 | 必填规则 |
| --- | --- | --- |
| `visibility` | `"h5_only" \| "public_materials" \| "code_materials"` | **必填**（不可填 `"public"`） |
| `allowDownloadAndCopy` | `boolean` | **必填**（使用 CLI `--visibility` 快捷参数时默认 `false`） |
| `consentConfirmed` | `boolean` | 当 `allowDownloadAndCopy: true` 时**必须显式为 `true`** |
| `accessCode` | `string`（4–32 位无空格） | 当 `visibility: "code_materials"` 时**必填** |

CLI 快捷示例：
```bash
# 仅开放 H5 观看页
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility h5_only

# 公开创作物料并允许下载/Fork
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility public_materials --allow-download --consent-confirmed

# 口令保护物料
node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility code_materials --access-code 8842
```

---

## 8. 模式 B（平台生成接口）必需字段速查

| CLI 命令 | 端点 | 必填字段 | 常用可选字段 |
| --- | --- | --- | --- |
| `quote` | `POST /api/v1/billing/quote` | `capability`、`count`（1–100） | `mode`（`"platform" \| "byok"`）、`workId`；视频报价另带 `tier`（默认 `"basic"`）、`resolution`（`480p/720p/1080p`）、`durationSeconds`（2–12，默认 6） |
| `generate-ideas` | `POST /api/v1/ideas/generate` | `prompt`、`genre`（可传 `"other"`） | `mode`（`"watch"`）、`subType` |
| `refine-outline` | `POST /api/v1/works/:workId/outline/refine` | `instruction` | `billingMode`、`quote` |
| `split-units` | `POST /api/v1/works/:workId/split-units` | 无（空对象 `{}` 即可） | `targetUnitCount`（1–20）、`replaceExisting` |
| `generate-subtitles` | `POST /api/v1/works/:workId/subtitles/generate` | `source`（`"outline" \| "script" \| "voice"`） | `language`（默认 `"zh"`）、`preserveScriptText`（录音识别时保留原稿） |
| `generate-assets` | `POST /api/v1/works/:workId/assets/generate-batch` | 无（空对象 `{}` 默认 `scope: "missing"`） | `scope`（`"missing" \| "all"`）、`assetIds` |
| `generate-shots` | `POST /api/v1/works/:workId/units/:unitId/shots/generate` | `mode`（平台模式使用 `"storyboard_only"` 或 `"frames_only"`，分两步调用） | `scope`（`"missing" \| "stale_and_missing" \| "all"`）、`shotIds`、`instruction` |
| `generate-audio` | `POST /api/v1/works/:workId/audio/generate` | `kind`（`"voice" \| "bgm"`） | `prompt`、`durationMs`、`voicePresetId`，同步产出时间轴时传 `includeSubtitles: true` 与 `scriptText` |
| `asr-quota` | `GET /api/v1/billing/asr-quota` | 无 | 仅在用户主动询问或排查 `402` 时调用 |
| `payments-catalog` | `GET /api/v1/payments/catalog` | 无 | 返回 `{ enabled, skus }` |
| `create-checkout` | `POST /api/v1/payments/checkout` | `sku`、`returnUrl`（同源绝对路径，CLI 默认 `/me`） | `origin`（请求头，默认当前 API 站点 origin） |

其中 `capability` 枚举：`creative_ideas | creative_script | asset_image | shot_frame | voice_line | music | sfx_audio | video_clip`。

> **平台模式分镜分两步**：平台计费先执行 `generate-shots --json '{"mode":"storyboard_only","scope":"missing"}'`（1 积分），完成后再执行 `{"mode":"frames_only","scope":"missing"}` 为首帧生成参考图。平台模式传入 `storyboard_and_frames` 会返回 `400`（`PLATFORM_SHOTS_COMBINED_NOT_SUPPORTED`）；该合并模式仅 BYOK 可用。

---

## 9. 无头签发委托令牌（`POST /api/v1/creator/delegations`）

在 Studio 账号抽屉 →「Agent 委托」中可图形化签发令牌；在本地开发或已持有主账号会话时，也可直接调用 `POST /api/v1/creator/delegations`（注意：委托令牌本身禁止嵌套签发新委托）。

仅开放模式 A（读写 + 0 积分上传，彻底禁用平台扣费算力）的精确权限配置：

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

- `capabilities: []` 且不包含 `"platform"` 模式时，任何平台计费生成端点都会直接返回 `403 DELEGATION_FORBIDDEN`，实现物理防误扣费。
