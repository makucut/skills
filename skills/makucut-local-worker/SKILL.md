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

## 指定首帧任务 · Run one approved first-frame job

先核实作品和任务编号、任务类型、模型、数量、费用来源与授权。画面任务对照官方预览和包内帧位、原图编号、用途和顺序。带参考图的首帧与尾帧能力分别核验。当前受限路径（含 Token Plan 带草图尾帧）先停下，告知缺少的能力。不要静默丢图、切换渠道或转付费。

**运行会领取真实任务，可能收费。** 下例仅用于 shot_first_frame，替换为已确认的两个编号。只写 `run --once` 可能领到其他任务。

```sh
makucut-local-worker run --once --work-id wrk_example0001 --job-id wjb_example0001
makucut-local-worker status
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
