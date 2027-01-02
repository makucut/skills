---
name: makucut-local-worker
description: Configure, verify, and operate a Makucut Local Worker using shell-independent credentials, provider calibration, and zero-cost diagnostics. Use when the user asks about Local Worker setup, local models, provider keys, local generation, doctor/inventory/status, or differences between Local Worker and the Makucut Creator CLI.
---

# Makucut Local Worker

For setup, a targeted first frame and interrupted uploads, use the [product guide](https://makucut.com/guide#local-worker) or [中文使用指南](https://makucut.com/zh/guide#local-worker) on the active site. Checking a connection does not authorize a job.

Local Worker executes supported Makucut jobs on the user's machine. It claims jobs
from `https://makucut.com`, calls the configured local provider, and uploads the
result back to Makucut. Supported intermediate jobs include `asset_image`,
`shot_first_frame`, `shot_last_frame`, `voice`, `subtitles`, and `music`, subject
to the worker config and installed provider adapters.

Local Worker does not decide how a work is edited. Use `makucut-creator` for the
Creator CLI and Agent API operations such as creating works, editing units and
shots, uploading local media, and exporting a video pack.

## 日常自检 · Before running

从当前站点的[中文指南](https://makucut.com/zh/guide#local-worker)或 [English guide](https://makucut.com/guide#local-worker) 查看首次安装、令牌和配置。测试站沿用当前域名。完整变量、源码运行和供应商校准见[本地技术参考](references/setup.md)。

核对 local-worker.json 的 baseUrl 与目标站点一致。Worker Token 与 Creator 委托令牌分开。密钥留在本机，分享诊断前删除密钥和令牌标识。

```sh
makucut-local-worker doctor
makucut-local-worker inventory
makucut-local-worker local-models
makucut-local-worker status
```

- `doctor` 核对配置、资格与凭据是否存在。检查 ok、eligible 和可领取类型。通过自检不代表余额充足或供应商鉴权成功。
- `inventory` 查看本地能力。仅需同步时执行 `makucut-local-worker inventory --upload`。用 `local-models` 对照站点登记的可用模型。
- `status` 读取本机事件，第一次运行前可能显示不可用。检查连接到此停止。不要为显示在线而启动真实队列。

## 本机生图命令 · 自配适配器

需要自配模型并自动回填时，使用支持 command 的新版 Worker。在现有配置副本中设置 `"provider":"command","command":["python3","/绝对路径/adapter.py"],"allowedJobTypes":["shot_first_frame"]`，按渠道选填 maxReferences。自检和运行都加 `--config "$CFG"`。doctor 不会试跑模型。旧版本不识别 command 时先核对安装路径。

脚本从最后两个参数读取 jobs.json、写回 results.json。按 key、prompt 原文和 references 原序取图，输出同一 key 的一张本地图片。实际调用和模型限制由本机适配器负责。Worker 成功会自动回填，可能替换已有成帧。需先挑选时用 Creator 出包和手工交图。详见[本机适配器协议](references/image-command.md)。

## 浏览器选择 · Studio adapter

先确认当前站点与 Worker 版本支持具名适配器。在已有配置中指定明确的 provider、唯一的 `adapterId` 和可选公开名 `adapterLabel`。每个适配器用独立 Worker Token。模型、命令和密钥留在本机。只登记时用 `makucut-local-worker inventory --upload --config "$CFG" --credentials-file "$ENV_FILE"`，回页面刷新并选择。沿用上次选择仍需核对。登记不代表在线。

找不到或收到 `local_adapter_unavailable` 时核对站点、账号、配置和凭据，重新登记并刷新。ID 冲突改唯一 ID，类型不符检查 allowedJobTypes。遇 `ADAPTER_*` 按错误提示修复，勿换渠道或重复建单。只有获准执行队列后才用同参数将 `inventory --upload` 换成 `run`，会自动登记并可能领取其他任务、产生费用。带参考的首帧按下节定向领取，附同一配置和凭据参数。

Use a unique adapterId and dedicated token per configuration. Refresh Studio after registration. A saved choice does not authorize a run. Stop on missing or incompatible adapters. See the [handoff example](references/image-command.md#studio).

## 指定首尾帧任务 · Run one approved frame job

先核实作品和任务编号、任务类型、模型、数量、费用来源与授权。画面任务对照官方预览和包内帧位、原图编号、用途和顺序。带参考图的首帧与尾帧能力分别核验。检查站点和本机版本。若 CLI 不识别 `--frame end`、站点拒绝尾帧草图或适配器无法接收全部参考图，停止并更新对应版本或配置。不要静默丢图、切换渠道或转付费。

**运行会领取真实任务，可能收费。** 下面第一条仅用于 shot_first_frame，替换为已确认的两个编号。只写 `run --once` 可能领到其他任务。

```sh
makucut-local-worker run --once --work-id wrk_example0001 --job-id wjb_example0001
makucut-local-worker status
```

带草图尾帧核对 `shot_last_frame` 和 `requiresDirectedClaim=true`。沿用所选适配器的配置和凭据，确认 allowedJobTypes 包含尾帧。角色和场景等参考图之后只附尾帧草图。Token Plan 同样按本机模型能力核对，超限先停。成功后回读 referenceFrame.endFrame，首帧和两份草图保持不变。无草图尾帧仍走普通队列。

```sh
makucut-local-worker run --once --work-id wrk_example0001 --job-id wjb_example0002 --frame end --config "$CONFIG" --credentials-file "$CREDS"
```

指定素材图片时，先明确供应商，再提供素材 ID 和修订。不可把首帧示例用于尾帧或其他任务。

```sh
makucut-local-worker run --once --work-id "$WORK" --job-id "$JOB" --asset-id "$ASSET" --revision "$REV"
```

## 结果与恢复 · Receipts and recovery

- 图片或音乐已生成且持有本机保存的回执时，核对原站点、任务和目标后，用 `makucut-local-worker resume-result "$JOB"` 补传。查找 `job_completed` 并回读，补传不会重新生成。
- 回读原任务，核实编号、模型、输出和上传结果。分别报告本地生成、平台收到和作者采用。手工成图可交给 Creator 统一回填，无需执行 Worker。
- 未领取时检查站点、授权、allowedJobTypes、模型能力及原任务状态。遇到 401 先区分站点令牌和供应商凭据。不要把密钥写进报告。
- 超时、断线或上传失败，先查原任务和本机记录。有结果先核实回传，结果未知不重发。仅测试时使用隔离模拟任务，禁止调用真实供应商。

## Known issues to report

- `doctor` may print a Worker Token ID. Treat that as a redaction issue.
- `inventory` and `doctor` do not verify provider key validity or balance.
- `DASHSCOPE_BASE_URL` is not a worker variable; use `DASHSCOPE_ENDPOINT`.
- A text model override can leak into the voice model display.
- `local-worker.env` stores raw dotenv values and does not expand shell commands.
