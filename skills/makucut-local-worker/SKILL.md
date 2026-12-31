---
name: makucut-local-worker
description: Use for Makucut Local Worker setup, diagnostics, local execution and recovery.
---

# Makucut Local Worker

负责按已确认的输入执行任务。作品编辑交给 Creator，模型和渠道由创作者选择。密钥只留在本机。先分清本次是检查环境、执行任务，还是核对已有结果。

## 开机前

- 用 `doctor` 核对站点、账号资格、配置和临时目录，`inventory` 查看本机提供方与静态能力，`local-models` 核对平台注册的有效模型。检测到密钥不能证明鉴权、余额或实发可用。
- 按任务核对模型、费用来源、数量和授权。用官方包时逐项对照正文、帧位、原图顺序和用途。带草图的尾帧要单独核对该渠道的多图能力。不能确认时说明缺口，不丢图、不换模型、不转付费。
- 只做自检时到此停止。模拟验证使用隔离样稿和模拟提供方，避免领取真实任务。

## 执行与回执

- `run --once` 会领取真实任务。确认队列与授权范围一致才启动，限定执行数量，不为显示在线而常驻。
- `status` 读取本机事件。首次运行前显示不可用时，先查是否启动过。完成后核对任务号、模型、输出位置和上传回执。区分本地已生成、平台已收到、创作者已采用。
- 断线或超时先查原任务和本机记录，已有输出时优先核实回传。结果未知不重复生成。报错附脱敏状态码和失败步骤，勿附令牌、密钥或客户文件。

For setup, calibration and recovery, use the active site's [English guide](https://makucut.com/guide#local-worker) or [中文 Guidebook](https://makucut.com/zh/guide#local-worker). 测试站沿用当前域名。离线或需要完整命令时查[本地手册](GUIDE.md)。
