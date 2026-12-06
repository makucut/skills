---
name: makucut-creator
description: Create, upload, edit, and publish audiovisual works on Makucut (码酷卡) headlessly via the Agent API. Use when the user asks to create a Makucut MV/narration/hook video work, upload local storyboards/images/audio/clips to Makucut Studio (0 credits), or generate ideas, outlines, units, assets, shots, subtitles, and audio via Makucut's platform API.
---

# Makucut（码酷卡）创作者接入技能

Makucut 为已有自动化流程的 API 客户提供统一的作品、素材、任务和预览接口。按制作环节自由组合两种用法。

- **已有供应商 API**：用自己的模型、语音或视频 API 生成，把文本、媒体和已有字幕时间轴直传 Makucut。Makucut 的直传和草稿预览为 0 平台积分，上游使用费由各自的供应商收取。
- **希望只接一套 API**：用 Makucut 的统一接口调用已开放的写作、生图、配音、配乐、字幕和视频能力。使用同一套作品 ID、任务轮询和素材读取。平台模式按报价扣积分，配置了受支持的自有供应商密钥时也可使用 BYOK。按动态清单和报价确认可用能力。

## 获取 Skill、脚本路径与环境变量认证

- **推荐安装**（可更新）：`npx skills add jacobcy/makucut-studio`，选择 `makucut-creator`；加 `-g` 可安装到用户目录。安装后以实际技能目录作为 `SKILL_DIR`。
- **在线安装包（备用）**：`GET ${MAKUCUT_BASE_URL}/api/v1/agent/skill.zip`（或直接读取 `${MAKUCUT_BASE_URL}/api/v1/agent/skill/SKILL.md`）
- **脚本路径约定**：令 `SKILL_DIR` 为当前 `SKILL.md` 所在的技能根目录（切勿假设当前工作目录 `cwd` 就是技能目录）。所有命令均通过零依赖 Node 22+ 脚本执行：

```bash
export SKILL_DIR="<本 SKILL.md 所在目录>"
node "${SKILL_DIR}/scripts/makucut.mjs" <command> [options]
```

- **环境变量配置**（创作者无需克隆源码，委托令牌在 Studio 账号抽屉 → Agent 委托 中签发，或由拥有主账号会话的脚本通过 `POST /api/v1/creator/delegations` 签发）：

```bash
export MAKUCUT_BASE_URL="https://internal-test.invalid"
export MAKUCUT_TOKEN="mc_dlg_..."               # 此环境签发的委托令牌
export MAKUCUT_BASIC_AUTH="user:pass"           # 仅配置在启用外层 Basic Auth 的开发站命令环境
```

- 工作服务器使用该环境的 `MAKUCUT_BASE_URL` 和 `MAKUCUT_TOKEN`。切换前执行 `unset MAKUCUT_BASIC_AUTH`，以免把开发站账号密码带入工作服务器请求。
- `MAKUCUT_BASIC_AUTH` 填原始 `username:password`。CLI 会编码它并单独发送，委托令牌仍走 Bearer。

> **读取修订号**：`create-work`、`get-work`、`patch-work` 的原始输出用 `--select work.revision`。制作单元写入、分镜写入、媒体上传和脚本文字生成字幕用 `--select revision`。要同时取 ID 和版本号时读取完整 JSON。

## 第 0 步：必须先拉取动态协议清单（Dynamic Manifest）

每次开始创作或上传前，**先执行**：

```bash
node "${SKILL_DIR}/scripts/makucut.mjs" manifest
```

`GET /api/v1/agent/manifest` 无需委托令牌。开发站仍要先通过外层 Basic Auth。清单无缓存，返回当前服务端的：
- `contractVersion` 与 `schemaVersion`
- 全量可用端点、计费标记、上传字段与文件体积上限
- 当前生效的题材（`genres`）、导演风格（`directorStyles`）、单元配方（`unitRecipes`）与画幅列表
- 安全兜底值 `safeDefaults`（如 `genre: "other"`、`directorStyle: "other"`、`subType: "narration"`、`aspectRatio: "9:16"`）

> **宽容兼容原则**：不要硬编码过期的枚举值；优先以 `manifest`（或 `presets`）返回的实时列表为准。自定义题材或导演风格会归到 `"other"`。自定义画面配方用 `presetId: null` 并填写 `customNote`。

### 账户查询与积分包购买命令

- `node "${SKILL_DIR}/scripts/makucut.mjs" whoami` — 验证委托令牌与当前账号。
- `node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota` — 查询转字幕剩余次数。**仅在用户主动询问或排查 `402` 时调用**，不要轮询或主动展示。
- `node "${SKILL_DIR}/scripts/makucut.mjs" payments-catalog` — 查看当前站点可购买的积分包 SKU（公开接口，返回 `enabled` 与 `skus`）。
- `node "${SKILL_DIR}/scripts/makucut.mjs" create-checkout --sku <id> [--return-url /me] [--origin <url>]` — 创建支付链接，返回 `orderId` 与 `checkoutUrl`。只把链接交给用户，由用户自行在浏览器完成支付；**不代填银行卡信息、不自动化支付**。

## 无头优先架构（Headless-First）

- **无头交付**：CLI 读写用户的 Studio 草稿。草稿以服务端回读为准，预览由 Studio 呈现。
- **打开即见、自动同步**：
  - 返回演播台编辑入口时，指向 **`${MAKUCUT_BASE_URL}/studio/`**（而非根路径 `/`；根路径 `/` 为作品门户首页）。
  - 返回公开 H5 观看链接时，使用 `submit-candidate` 返回的 `release.previewUrl` 或 `update-sharing` 返回的 `sharing.playUrl` / `sharing.materialsUrl`（注意：其域名由服务端环境变量 `MAKUCUT_PUBLIC_ORIGIN` 决定，本地或测试环境若未配置会默认指向 `https://makucut.com`，交付前请核对域名是否与当前环境一致）。
  - 如果用户恰好开着 Makucut Studio 网页，总览页与预览页会自动刷新同步最新改动。

## 按环节选择接口

同一作品可以混用两种方式。例如，用自己的视频 API 生成片段并直传，再让 Makucut 从录音识别字幕。已有准确的字幕时间码时直接写入。只有文稿时，`source: "script"` 按现有分镜分配字幕，0 平台积分，可按需要修正时间码。

### 模式 A：自带生成直传（0 积分）

适用于：用户希望使用本地大模型、ComfyUI、本地 TTS、剪辑素材或外部生图/生视频工具，把 Makucut 当作免费在线演播台、分镜工作站与 H5 承载端。

上传到工作台按以下步骤推进。每次写入后取返回的新修订号，再执行下一步。
1. `node "${SKILL_DIR}/scripts/makucut.mjs" manifest` — 确认协议版本、体积上限与分类
2. `node "${SKILL_DIR}/scripts/makucut.mjs" whoami` — 验证委托令牌权限与当前账号
3. `node "${SKILL_DIR}/scripts/makucut.mjs" create-work --json '{"title":"作品名","genre":"other","directorStyle":"other","subType":"narration","aspectRatio":"9:16"}'` — 创建作品并记下 `work.id` 与 `work.revision`（**注意：`title`、`genre`、`directorStyle` 均为必填且无服务端默认，不确定时传 `"other"`**）
4. `node "${SKILL_DIR}/scripts/makucut.mjs" patch-work --work-id <wrk_...> --revision <rev> --json '{"outline":{"hook":"...","progression":"...","ending":"...","notes":""},"audioMaster":{"bgm":{"enabled":true},"subtitles":{"enabled":true,"scriptText":"第一句\n第二句"}}}'` — 写入大纲、BGM 开关/音量与字幕稿（或设为 `enabled: false` 关闭字幕/BGM）
5. `node "${SKILL_DIR}/scripts/makucut.mjs" upsert-unit --work-id <wrk_...> --revision <rev> --json '{"title":"第一幕","outline":"...","script":"..."}'` 与 `set-recipe --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"presetId":null,"customNote":"..."}'` — 新增或更新制作单元及画面配方
6. `node "${SKILL_DIR}/scripts/makucut.mjs" create-asset --work-id <wrk_...> --revision <rev> --json '{"kind":"character","name":"主角","description":"..."}'` + `upload-asset --work-id <wrk_...> --asset-id <ast_...> --revision <rev> --role front --file <path>` — 创建并上传角色/场景/道具/音效素材（**禁止创建 `kind: "bgm"` 素材卡**；不同 `kind` 允许的 `--role` 见 `references/work-format.md` 第 3 节：`character` 为 `front|side|back`，`scene` 为 `primary|extra`，`prop` 为 `primary`，`sfx` 为 `audio`；若省略 `--role` 或 `--revision`，CLI 会自动拉取作品推断默认 `role` 与当前 `revision`）
7. `node "${SKILL_DIR}/scripts/makucut.mjs" upsert-shot --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"title":"镜 1","startMs":0,"endMs":3000,"visualNotes":"..."}'` + `upload-shot --work-id <wrk_...> --unit-id <uni_...> --shot-id <sht_...> --revision <rev> --slot videoClip --file <path>` — 创建分镜并直传本地参考帧（PNG/JPEG/WebP ≤ 10 MiB）或短视频片段（MP4/WebM ≤ 20 MiB；上传图片时改用 `--slot referenceFrame`）
8. `node "${SKILL_DIR}/scripts/makucut.mjs" upload-audio --work-id <wrk_...> --revision <rev> --kind voice|bgm --file <path>` — 上传本地配音或全剧 BGM（≤ 20 MiB；省略 `--revision` 时自动兜底）
9. 如果自己的 API 返回了字幕时间戳，按 [Cue 格式](references/work-format.md#2a-字幕写入与对齐) 用 `patch-work` 写入 `audioMaster.subtitles.cues`，沿用上传返回的新版本号。
10. 运行 `node "${SKILL_DIR}/scripts/makucut.mjs" get-work --work-id <wrk_...>` 回读，核对草稿、制作单元、分镜和配音文件，返回作品名及 Studio 入口。以回读成功和草稿可预览作为本次上传的交付条件。

Studio 播放使用独立的主配音/BGM，上传分镜的视频内嵌声音默认静音。需要听到对白时另传主配音。[音轨和字幕约定](references/work-format.md#2a-字幕写入与对齐)

### 导出、提交和分享

按用户明确要求执行下列操作。

- `node "${SKILL_DIR}/scripts/makucut.mjs" export-video-pack --work-id <wrk_...> --revision <rev>` — （可选，0 积分）导出含 `render-manifest.json` 的增量制作包 `video-pack.zip`
- `node "${SKILL_DIR}/scripts/makucut.mjs" submit-candidate --work-id <wrk_...> --revision <rev>` — 冻结不可变 H5 播放包并申请上墙（需令牌含 `canSubmitCandidate` 权限）
- `node "${SKILL_DIR}/scripts/makucut.mjs" update-sharing --work-id <wrk_...> --visibility h5_only` — 生成/更新公开分享链接（`visibility` 枚举为 `h5_only | public_materials | code_materials`；开启下载/Fork 需同时传 `--allow-download --consent-confirmed`；口令模式需传 `--access-code <4-32位无空格>`）

### 模式 B：调用 Makucut 平台 API（消耗积分 / BYOK）

口播和录音按各自的入口提交，使用 `voice_line` 报价。成功后用 `get-work --work-id <id> --select work.audioMaster` 回读音频引用和字幕 Cue。转字幕不扣平台积分，但会消耗账户 ASR 次数；配额与 `402` 处理见下文「ASR 转字幕次数与 402 契约」。

- **口播稿 → 配音和真实字幕时间**：清单 `features.timedVoiceSynthesisSupported` 为真时，执行 `generate-audio --work-id <id> --revision <rev> --json '{"kind":"voice","includeSubtitles":true,"scriptText":"钥匙放在玄关柜上。灯先别关。"}'`。用返回的 `job.id` 调 `wait-job`，再回读音轨和字幕。
- **已有录音 → 识别文字和真实字幕时间**：上传成 `voice` 音轨后，执行 `generate-subtitles --work-id <id> --revision <rev> --json '{"source":"voice","language":"zh"}'`，再 `wait-job`。已有原稿并希望保留时加 `"preserveScriptText":true`，字幕文字与时间来自实际录音的识别结果。
- **已有分镜视频 → 识别对白字幕**。先用 `upload-shot --slot videoClip` 上传 MP4 或 WebM（≤20 MiB），再用上传返回的新修订号执行 `generate-subtitles --work-id <id> --revision <rev> --json '{"source":"video","video":{"unitId":"uni_...","shotId":"sht_..."}}'` 并运行 `wait-job`。回读作品取得已经对齐到全片的 Cue。只更新该镜头的字幕，原稿和其他范围的字幕保留。如果已经用自有 API 拿到时间戳，可直接写回 Cue，免平台积分。

适用于：不想自配多模态供应商与提示词，希望直接获得通过服务端校验的结构化作品产物。调用前可先用 `quote` 查询预估积分，以下列出每个接口的**必需字段**（完整说明见 `references/work-format.md` 第 8 节）：

1. `node "${SKILL_DIR}/scripts/makucut.mjs" quote --json '{"capability":"creative_script","count":1,"mode":"platform"}'` — 查询预估积分与余额
2. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-ideas --json '{"prompt":"雨夜修表铺里的倒走怀表","genre":"other"}'` — 生成 5 张结构化灵感卡（**必填：`prompt`、`genre`**）
3. `node "${SKILL_DIR}/scripts/makucut.mjs" refine-outline --work-id <wrk_...> --revision <rev> --json '{"instruction":"压缩开场节奏，强化悬念反转"}'` — 精修大纲（**必填：`instruction`**）
4. `node "${SKILL_DIR}/scripts/makucut.mjs" split-units --work-id <wrk_...> --revision <rev> --json '{"targetUnitCount":4,"replaceExisting":false}'` — 拆分制作单元并生成占位素材卡
5. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-subtitles --work-id <wrk_...> --revision <rev> --json '{"source":"outline","language":"zh"}'` — 大纲、脚本或配音生成字幕。已有对白文本并按镜头排字幕用 `source: "script"`。按实际配音识别用 `source: "voice"`，提交异步任务后用 `wait-job` 取结果。
6. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-assets --work-id <wrk_...> --revision <rev> --json '{"scope":"missing"}'` — 异步批量生成素材图，返回 `job.id`
7. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-shots --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"mode":"storyboard_only","scope":"missing","instruction":"可选：重拆或重绘优化意见"}'` — 平台模式下**先拆分镜**（`mode: "storyboard_only"`，1 积分），返回 `job.id` 后用 `wait-job` 等待完成。
8. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-shots --work-id <wrk_...> --unit-id <uni_...> --revision <rev> --json '{"mode":"frames_only","scope":"missing"}'` — 再为缺失首帧生成参考图（`mode: "frames_only"`，按张计费）。**平台模式不支持 `storyboard_and_frames`，会返回 `400`；该合并模式仅 BYOK 可用。**
9. `node "${SKILL_DIR}/scripts/makucut.mjs" generate-audio --work-id <wrk_...> --revision <rev> --json '{"kind":"voice","prompt":"可选配音或配乐风格说明"}'` — 异步生成配音或 BGM（**必填：`kind` = `voice | bgm`**）
10. `node "${SKILL_DIR}/scripts/makucut.mjs" wait-job --job-id <job_...>` — 轮询异步作业直到终态（失败、超时或 `pending_reconcile` 退出码为 `2`）

### ASR 转字幕次数与 402 契约

转字幕（`generate-subtitles` 的 `source: "voice"` 或 `"video"`）**不扣平台积分，但消耗账户累计 ASR 次数**：每个账号免费 10 次，之后每购买 US$1 的积分包增加 7 次；次数累计不按日重置，先消耗免费次数，再消耗购买次数。

- **不要轮询，也不要主动展示剩余次数**。正常创作流程中不要调用 `asr-quota`，更不要把它当作健康检查或在交付总结里附上剩余次数。
- 仅当 `generate-subtitles` 返回 `402 INSUFFICIENT_CREDITS`，且错误上下文 `reason` 为 `asr_quota_exhausted` 时，告知用户「ASR 转字幕次数已到限额，购买积分包后可恢复额度。」服务端会同时返回 `feature: "asr"`、`freeRemaining`、`paidRemaining`、`catalogEndpoint` 与 `checkoutEndpoint`，可直接用于购买流程。
- 只有用户主动询问剩余次数或要求诊断时，才执行 `node "${SKILL_DIR}/scripts/makucut.mjs" asr-quota`。
- 用户决定购买时，先运行 `payments-catalog` 查看可用 SKU，再运行 `create-checkout --sku <id> --return-url /me` 获取 `checkoutUrl`，把链接交给用户在浏览器完成支付。CLI 会自动携带 `Idempotency-Key` 与 `Origin`；默认 `Origin` 为当前 API 站点。
- **不自动化支付、不索要或代填银行卡信息**。支付完成与次数到账由用户在支付页或 Studio 中确认。

## 风格与题材方向速览

以下仅为高层方向概览，**实际可用 ID 与说明请始终以 `manifest` / `presets` 动态返回为准**，自定义题材统一可回退 `"other"`：

- **常见题材方向**：都市暗夜、赛博浪漫、暖调日常、悬疑惊悚、东方奇幻、情绪随笔，以及其他（`"other"`）。
- **常见视觉风格方向**：霓虹胶片、手绘暖光、冷峻广角、纪实手持、极简画报，以及其他（`"other"`）。
- **常见画幅与形态**：`9:16`（竖屏默认）、`16:9`、`1:1`；观看型作品支持 `mv` / `narration` / `hook`。

> 详细的数据结构、素材 `role` 表、分享参数、Mode B 必填字段与委托签发规范请阅读 `references/work-format.md`。

## 安全与可靠性红线

1. **严禁对 `pending_reconcile` 作业盲目重试**：异步生成任务一旦返回 `status: "pending_reconcile"`，`wait-job` 会立即停止轮询且不会重提。此时**禁止**再次发起同一生成请求，必须把 `jobId` 报告给用户，由用户在 Studio「近期任务」中点击「核对状态」，防止重复扣费。
2. **遵守乐观锁 `revision` / `If-Match`**：修改草稿正文、制作单元或关联素材后，使用返回的新 `revision`。CLI 会自动同时写入 `If-Match: "<revision>"` 请求头与 `revision` 字段；若收到 `409 REVISION_CONFLICT`，先执行 `get-work` 拉取最新修订并合并后再重试。
3. **保护凭据绝不泄露**：`MAKUCUT_TOKEN` 仅通过环境变量读取，禁止在对话回复、日志、JSON 文件或提交记录中打印明文令牌。
4. **最小权限原则**：如果仅需模式 A（自带生成上传），签发委托令牌时只开 `workOps: ["read", "write"]`、并将 `capabilities` 设为 `[]`、`allowedModes` 设为 `["byok"]`（详见 `references/work-format.md` 第 9 节），调平台扣费端点会直接 `403 DELEGATION_FORBIDDEN`，从物理上杜绝误扣费风险。
