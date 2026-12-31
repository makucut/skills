---
name: makucut-creator
description: Use Makucut Studio or its Agent API to manage works, presets, assets, storyboards, prompts, uploads and production packs.
---

# Makucut Creator

按创作者已选的方案管理素材、提示词和版本。可以用任意创作工具。导入时保留原词、歌词和素材绑定，未获邀请不另加导演意见。盲选时把候选和采用稿分开，只将选定内容写入作品。

## 接手与修改

1. 先核站点、账号和目标。用 `get-work` 读取作品类型、修订、单元、镜头和已有例外。首次接入或能力不明时查 `manifest` 和本机帮助。缺信息先标明，别用默认值补写。
2. 自写画风、色彩、光影和构图，声音也按作者意图填写。内置卡只作范例。一次使用直接自定义，复用再存个人卡。全片写共性，单元写变化，单镜保留例外。
3. 商业短片保留原类型。响应顶层 `commercialDirection` 为 null 表示未设置，缺字段先核版本。用 `apply-preset` 预览。组合卡只取色彩加 `--field color`，单项卡直接用。确认其余维度未变后按授权保存，再回读继承镜与例外镜。
4. 只改动作时，分别核对首帧、动作、尾帧，保留机位、服装和参考图。遇到修订冲突重新读稿和预览。写入结果未知先查记录，禁止重放。

## 从素材到交图

- MV 先确认采用音轨，按实际演唱校时后排镜。平台对齐消耗 ASR 配额，本地 SRT 先校验再保存。商业短片可单独设置背景乐，改视觉时保留音轨和字幕。
- 角色三视图是一张正面、侧面、背面合图，整张验收、上传一次。创意库引用供人查阅，不自动送模。首尾草图独立，只约束姿态与构图，不替换采用画面。
- 用 `prepare-frames` 取得官方正文和按序原图，`check-frames` 核对修订、镜头、帧位、素材版本和编号。需要改词就回作品修改后重新导出。缺图或超限先停下说明。
- 手工交图与适配器统一用 `upload-shot --pack … --key … --revision …`，手工加 `--file`。回读目标帧位，报告已上传、已采用和待确认项。已有图片可普通导入，不能据此认定使用过官方包。

Keep credentials private. Confirm route, model, quantity and cost before generation. Get explicit approval before spending or publishing. Report what was verified and what remains open.

## 按需查阅

安装、连接、费用和排障优先看当前站点的[中文 Guidebook](https://makucut.com/zh/guide) 或 [English guide](https://makucut.com/guide)。测试站沿用当前域名。需要精确参数时再查本地[操作说明](GUIDE.md)、[模式卡](references/guidebook.md#personal-director-presets)、[导演稿导入](references/external-creative-workflow.md)、[作品格式](references/work-format.md)或[生产包](references/frame-production.md)。
