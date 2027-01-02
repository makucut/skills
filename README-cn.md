# Makucut Skills

[![Website](https://img.shields.io/badge/website-makucut.com-blue)](https://makucut.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-22%2B-blue.svg)](https://nodejs.org)
[![Agent Skills](https://img.shields.io/badge/agent%20skills-npx%20skills%20add%20makucut%2Fskills-2ea44f)](https://skills.sh)
[![English](https://img.shields.io/badge/README-English-blue)](README.md)

[Makucut（码酷卡）](https://makucut.com) 是面向创作者与开发者的**成片前创意工具**。它把一句想法推进为可确认、可调整、可交接的中间态：灵感 → Fountain 剧本大纲 → 制作单元 → 分镜配方 → 首尾帧 → 配音、BGM、字幕 → H5 预演/评审 → 视频制作包。

最终 1080P / 4K 渲染、调色、混音、压制与 YouTube Shorts / TikTok 发布都在 **Makucut 之外**完成。Makucut 不是最终成片托管平台、视频 CDN 或发布平台。它卖的是成片前的确认与调整，让创作者少返工、少浪费渲染费用。

- **Studio**：面向零基础创作者的可视化工作站，入口 [makucut.com/studio](https://makucut.com/studio/)。
- **Agent / API**：首次在 Studio 授权后，可通过 CLI 和 Agent API 编辑草稿。播放预演、核对待确认费用时回到 Studio。详见 [Agent 指引规范](AGENTS.md)。
- **作品形态**：当前只做 `WATCH` 线性短视频，包括音乐 MV、角色讲述与钩子短片。

[逐镜编排音效、打包首尾帧与本地渲染审片](skills/makucut-creator/references/shot-sfx.md)

[制作署名与分范围 Token 统计](skills/makucut-creator/references/creative-credits.md)

[字幕字体、排版与进出场效果](skills/makucut-creator/references/subtitle-style.md)

## Makucut 做什么、不做什么

| Makucut 负责 | Makucut 不负责 |
| --- | --- |
| 灵感、Fountain 大纲、制作单元、分镜配方 | 最终 1080P / 4K 成片渲染 |
| 角色 / 场景 / 道具素材 | 调色、混音、压制、封装交付 master |
| 首帧、尾帧、低码率预览片段 | YouTube Shorts / TikTok 发布与分发 |
| 配音、BGM、音效、字幕、低分辨率 animatic | 最终成片托管、公开视频 CDN、规模化播放分发 |
| H5 预演、评审链接、修改反馈 | 服务端托管用户 provider Key |
| 视频制作包导出（`video-pack.zip` + `render-manifest.json`） | 替用户把制作包渲染成最终成片 |

## Makucut 的功能

| 环节 | 能做什么 |
| --- | --- |
| 灵感 | 一句想法生成 5 张不同方向的灵感卡，挑选一张进入草稿 |
| 大纲 | 生成 Fountain 剧本大纲，支持排版预览与源文编辑 |
| 设定 | 选择音乐 MV / 角色讲述、题材、导演风格、9:16、16:9 或 1:1 |
| 制作单元 | 按叙事或时间轴拆分单元，绑定单层导演配方，支持增删与排序 |
| 分镜 | 画面动作、景别、运镜、光色、参考帧与预览片段；支持单镜改词重抽 |
| 素材 | 角色三视图与固定音色、场景多机位、道具、音效；跨作品「我的素材」 |
| 声音 | 配音、BGM、淡入淡出、单单元 BGM 覆盖与定点音效 |
| 字幕 | 配音或视频转字幕、按分镜分配、全片绝对时间轴 |
| 预演 | 浏览器内 H5 竖屏预演与评审，支持单单元与全片 |
| 交付 | 导出视频制作包：`work.json`、分镜表、参考素材、音轨、字幕与清单哈希，交给外部渲染 |
| 评审 | 完成所有分镜后发布草稿；可为已发布草稿申请上墙评审。上墙作品公开、不能加密码、不占分享位；最终发布仍在创作者自己的渠道完成 |

## 两种创作方式

| 模式 | 适合谁 | 平台积分 | Key 归属 |
| --- | --- | --- | --- |
| 平台生成 | 可用的文本、音乐和图片模型 | 计费操作须先确认报价 | 平台自有密钥 |
| 本地生成 / BYOK | 已有模型、ComfyUI、本地 TTS 或剪辑流程，把 Makucut 当作成片前的创作与评审工作台 | 直传与草稿预览 0 平台积分；上游费用自理 | 用户自有 Key，只存在用户本机（环境变量或 keyrotator Keychain） |

上墙作品进入公开作品库，不是带密码的链接；创作者可以主动撤掉，没有上墙作品时个人主页的上墙作品栏自动隐藏。

平台和本机 Worker 均不开放视频生成。可以上传已有片段。平台转写语音或视频会消耗转写额度，平台积分消耗为零。提交前须说明额度消耗并征得用户同意。

有效会员可按权限使用高级自动匹配和 [Local Worker](skills/makucut-local-worker/SKILL.md) 自带密钥执行，无需购买积分。两项权限分别核实，供应商可能收费。会员过期后可手动或授权 Agent 在 Studio 使用基础或自定义提示词，停用高级匹配及 Worker 自动用密钥。新建本机任务须有有效的 Creator 或 Studio 会员、正数 Worker 并发额度、站点启用及明确的 Worker 权限。权限缺失或被拒绝时，改由用户输入文本或上传已有文件。

Creator 工作流的 `auto` 不会自动切换到平台扣费。本机失败或暂停时停止并核对原作业。计费操作先请用户确认报价。仅在获准后选择 `--execution-mode platform`，并在 JSON 中加入 `"confirmPlatform":true`，平台语音或视频转写也需明确确认。遇到 `needs_platform_confirmation` 先停下等待确认。

## 这个仓库是什么

本仓库包含公开的 Agent Skill 与配套脚本，不包含 Makucut 产品源码。

选你喜欢的导演 Skill，或直接写下自己的分镜。Makucut 不限定创作风格。让 Agent 按[交接模板](skills/makucut-creator/references/external-creative-template.md)整理导演稿，预检并确认后导入工作台，继续编辑和审片。

推荐按作品自写画面和声音，内置卡仅作范例。[个人模式卡](skills/makucut-creator/references/guidebook.md#personal-director-presets)可以只保存一个维度。复用组合卡时，用 `apply-preset --field color` 只借色彩，先看预览再确认。

- [`makucut-creator`](skills/makucut-creator/SKILL.md) 负责格式映射、校验、写入、回读和素材交付。可单独使用。
- [`makucut-director`](skills/makucut-director/SKILL.md) 是可选的官方创意指南，按需自写模式卡、设计分镜与运镜。使用其他导演 Skill 时无需安装。
- [`makucut-lyricist`](skills/makucut-lyricist/SKILL.md) 用于中文歌词共创，支持跨版挑句、拼接副歌和局部改韵。仅处理文字，无需账号或音频生成。
- `makucut-collaborator` 帮助外部协作者了解仓库、私有仓申请、测试站、任务认领和 API 评论边界。

[十岗创作团队练习](docs/examples/film-team.md) · 从三人分镜评审开始，按需加入表演、声音和视觉岗位。

Makucut 仍在开发中。外部协作者可以在任务 API 中评论已认领任务的协作进展，而 bug、文档遗漏、改进建议和正式结论应提交到对应项目的 GitHub Issue。Skill 本身的反馈请提交到 `makucut/skills` Issue。各项目更详细的架构、测试和发布说明以项目内的 `README.md` 为准。

## 安装

想试用十岗创作团队，可从 [Agent Mesh 电影模板](https://github.com/makucut/agent-mesh/blob/main/docs/film.md) 开始。需要长期维护自己的技能库时，按 [Agent Health 双私仓指南](https://github.com/makucut/agent-health/blob/main/docs/team-setup.md) 管理角色和来源。内部方法与项目资料留在自己控制的私仓。单独使用公开创作技能无需建立团队工作区。

需要 Node.js 22+。在项目目录运行：

```bash
npx skills add makucut/skills
```

Claude Code 2.1.275 及以上可直接从 marketplace 安装插件：

```text
/plugin install makucut --marketplace makucut/skills
```

按提示选择 `makucut-creator`、`makucut-director`、`makucut-collaborator` 或需要的其他 Skill，并选择目标 Agent。常用的非交互写法：

```bash
# 安装 Creator 到当前项目，指定 OpenCode
npx skills add makucut/skills --skill makucut-creator -a opencode -y

# 安装协作者指南到当前项目
npx skills add makucut/skills --skill makucut-collaborator -a opencode -y

# 将 Creator 安装到用户目录，所有项目可用
npx skills add makucut/skills --skill makucut-creator -g -a opencode -y

# 只查看仓库里有哪些 skill
npx skills add makucut/skills --list
```

安装后技能位于对应 Agent 的技能目录，例如 `.agents/skills/<skill-name>` 或 `~/.config/opencode/skills/<skill-name>`。以 `SKILL.md` 实际所在目录作为 `SKILL_DIR`。

### 首尾帧交图

按[操作说明](skills/makucut-creator/references/frame-production.md)取平台组合词与有序原图。自带生图能力的模型或创作者可以直接交图，本机适配器可选，统一沿用镜头上传。离线核验不生成图片，显式执行可能产生外部费用。

## 版本状态

| 版本 | 状态 | 命令数 |
| --- | --- | ---: |
| Creator sync `bb1fd42` | 已发布安装基线 | 80 |
| Creator sync `6849d2d` | 上一版基线 | 79 |
| Creator sync `e178822` | 更早基线 | 72 |

下方快速开始只适用于已发布基线。指导用户前，先运行已安装的 `node "$SKILL_DIR/scripts/makucut.mjs" --help`，并与上表比对。更大的公开命令列表不代表可以执行未经复核的工作流。

## Creator 快速开始

请先完成下方「访问权限、Key 与费用」第 1–3 步。仅在终端隐藏输入提示处填入委托令牌。

```bash
node "$SKILL_DIR/scripts/makucut.mjs" connect --base-url "https://makucut.com"
node "$SKILL_DIR/scripts/makucut.mjs" manifest
node "$SKILL_DIR/scripts/makucut.mjs" whoami
```

`MAKUCUT_BASIC_AUTH` 仅用于启用了外层 Basic Auth 的开发站，格式为 `user:pass`。

> 示例连接生产站。使用获准的测试站时，以管理员私下提供的地址运行 `connect --base-url`，用 `--config` 指定仓库外独立的私有配置文件。后续测试命令均指定同一文件。已保存的连接优先于 `MAKUCUT_BASE_URL`。

## 给 MV 选音乐

先告诉 Agent 你想要哪一种，再让它操作。

| 你的需求 | Agent 应该怎么做 |
| --- | --- |
| “用我录好的歌。” | 确认你有使用权，用 `upload-audio --kind voice` 上传到主歌曲轨。上传消耗零积分，不生成新歌。 |
| “加一段背景音乐。” | 已有文件用 `upload-audio` 配合 `--kind bgm`。新生成时，`generate-music` 默认生成背景音乐（BGM）。本机 Worker 的音乐任务也只做 BGM。 |
| “把我的歌词唱出来。” | 分开保存歌词和曲风（`musicStylePrompt`）。获得授权后，用 `generate-music --execution-mode platform` 并在 JSON 中指定 `"kind":"song"`。 |

**先检查安装版本。** 运行 `node "$SKILL_DIR/scripts/makucut.mjs" --help`，检查是否同时出现 `mv_song_v1` 和底层 `generate-audio` 的歌曲确认说明。缺少任一项就停止生成新歌。旧版可能生成 BGM 或跳过确认检查。如版本支持，仍可上传已有歌曲。

**付费前**，请 Agent 用 `quote` 报价，核对作品、曲目类型和费用，再明确同意这一次请求。报价本身不代表授权。只有同意后，Agent 才能为平台歌曲在 JSON 中设置 `"confirmPlatform":true`。两个歌曲生成入口都会检查这个字段。CLI 无法核实你本人是否同意。付费生成 BGM 也要先确认。

看到 `needs_platform_confirmation` 时，即使命令正常退出，也没有提交生成。超时后先查原作业或回 Studio 核对，切勿重复提交。参见[歌词时间轴与首尾帧示例](skills/makucut-creator/references/work-format.md#mv-song-and-visual-plan)。

## 镜帧生成与版本兼容性

平台上的 `render-shot-frames` 和使用 `"mode":"frames_only"` 的 `generate-shots` 都需要针对所选镜头的签名报价。请核对安装的 CLI 和所选站点的实际响应。仅凭命令名称无法确认支持情况。

- **新版 CLI 搭配旧服务** — 如果站点拒绝选镜请求或只返回估价，CLI 会在生成前停止。禁止绕过签名或拿估价提交任务。
- **旧版 CLI 搭配新服务** — 先将 Creator 升级到支持选镜签名报价的版本，再请求平台生成镜帧。
- **双方均支持选镜报价** — 每次只选一个单元的首帧或尾帧，核对待生成的镜头 ID、图片数量和费用，请用户明确同意。选镜或修订号变化后，须重新报价并确认。签名须保密。

符合本机 Worker 使用条件时，用户可以明确选择 `render-shot-frames --execution-mode local-worker`，指定一个单元，并在 JSON 的 `shotIds` 数组中只填一个镜头 ID。先确认供应商可能收取的费用。禁止自动切换执行方式或传入空选列表。

## 访问权限、Key 与费用

Makucut 没有单独的公开 API Key。Agent 使用 Studio 签发的**委托令牌**（`mc_dlg_...`）：

1. 当前国际站为白名单内测。申请访问请发邮件到 `support@makucut.com`，说明用途、称呼和联系方式；也可以先访问 [makucut.com](https://makucut.com) 了解产品。
2. 审核通过后，用 X 登录 [makucut.com/studio](https://makucut.com/studio/)。
3. 打开「账号与积分」→「Agent 委托」，创建委托令牌，设置有效期、作品范围和可用模式。
4. 在终端运行 `connect`，在隐藏输入处粘贴令牌。它会保存到 `~/.config/makucut/creator.env`（权限 0600）；不要发给别人、写进对话或提交到仓库。

**Provider Key**：推荐流程不会把用户 provider Key 发给 Makucut。不要把 Key 上传、粘贴或发送给 Makucut 或本 Skill。BYOK 用户应把 Key 放在本机环境变量或 keyrotator Keychain，在本地生成，只上传中间资产。Studio 已移除 BYOK 录入入口；私有代码库中可能仍有旧版服务端托管接口，正在删除。产品尚未正式开放，不存在需要迁移的真实用户 Key 数据。

**费用**：平台托管生成消耗积分包；积分包是一次性购买，按接近 provider 成本的 utility 价格计费。Makucut 会员分 Free / Creator / Studio；付费会员是 **Creator US$9.90/月、Studio US$19.90/月的自动续费订阅**，可随时取消，取消后可使用至当前计费周期结束；扣款失败有 7 天宽限期。`membership_passes` 仅用于人工/赠送。会员**不包含可消耗积分**，平台生成仍按积分包扣费；会员尚未开卖，额度为建议值，不要假设已可购买、包含具体额度或可无限生成。

## 安全约定

- 委托令牌只通过私有连接文件、显式传入的环境变量兼容通道或 `connect` 隐藏输入读取，不要粘贴到对话、日志、提交或截图中。
- 不要上传 provider Key。BYOK 使用本机环境变量或 keyrotator，由 Local Worker / 本地 Agent 直接调用供应商。
- 直传和编辑只授予必要作品范围和权限。本机执行须有 local-worker 委托，旧版 byok 仅作兼容。只有平台授权时不能执行本机任务。
- 遇到 `pending_reconcile` 作业不要重试，把 `jobId` 交给用户在 Studio 中核对，避免重复扣费。
- 遇到 `409 REVISION_CONFLICT` 保留本机结果，拉取最新 revision 并合并，先与用户确认冲突再写入。
- 把导出的视频制作包当作交接物：Makucut 不负责渲染、托管或发布最终成片。

## 仓库维护

`makucut-creator` 由 Makucut 主仓库的 `skills/makucut-creator/` 同步发布。更新上游后运行：

```bash
./scripts/sync-from-makucut.sh /path/to/makucut
./scripts/validate.sh
git add -A
git commit -m "chore: sync makucut-creator skill"
git push
```

`makucut-director` 和 `makucut-collaborator` 直接在本仓库维护。`validate.sh` 离线运行 `scripts/check-creator-baseline.mjs`、`scripts/test-creator-baseline.mjs` 及全部 `skills/makucut-creator/tests/*.test.mjs`（与 `.github/workflows/creator.yml` 同一门禁）。

## License

本仓库的 Skill 文档与配套脚本采用 [MIT License](LICENSE)。

MIT 只覆盖本仓库内容，不授予 Makucut 名称、Logo、商标、平台 API、模型额度或生产服务的访问权。使用 Makucut API 仍需遵守服务条款，并持有有效账号与委托令牌。
