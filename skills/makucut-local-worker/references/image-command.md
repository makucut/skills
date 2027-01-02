## 本机生图命令 · command

需要 Worker 领单并自动交图时，复制现有 local-worker.json，保留站点和工作目录等设置，在副本顶层合并以下字段。不同工具可以各存一份，用 --config 选择。仅使用本机可信程序。配置和命令不写入作品。

```json
{
  "provider": "command",
  "command": ["python3", "/absolute/path/adapter.py"],
  "allowedJobTypes": ["shot_first_frame", "shot_last_frame"]
}
```

可选 maxReferences 为当前配置的非负整数上限，0 表示不接受参考图，省略由适配器核对。仅显式选择 command 才会调用。也支持普通队列的 shot_last_frame 和 asset_image，按需写入 allowedJobTypes。首帧带图或尾帧带草图时，按作品和任务编号定向领取。尾帧加 `--frame end`，输入 frame 为 endFrame，最后一张为尾帧草图。无草图尾帧走普通队列。

```sh
makucut-local-worker local-models --config "$CFG"
makucut-local-worker doctor --config "$CFG"
# 已核准费用且允许回填该帧后才运行
makucut-local-worker run --config "$CFG" --once --work-id "$WORK" --job-id "$JOB"
```

自检确认已配置和可领取类型，不执行脚本或核实渠道余额。适配器自己管理渠道凭据，启动时不传 MAKUCUT_ 系列变量。不要把令牌写在参数里。

### 交接约定

Worker 在独立临时目录执行本机参数数组，末尾追加 jobs.json 和 results.json。沿用 Creator 的数组格式和 key 对应规则。Worker 每次一项，key 是任务 ID。脚本无需再请求平台，也不用持有 Worker Token。

1. 读取 jobs.json。使用 prompt 原文和 references 数组原序，path 相对当前目录。每项含 order、refTag、fileId、mimeType、sha256 及来源信息。composition_sketch 只约束构图与姿态。frame 取 startFrame、endFrame 或 assetImage。尺寸见 aspectRatio、width、height。按 key 关联渠道任务，渠道自行处理调用、等待、费用、限制和下载。
2. 将一张 PNG 或 JPEG 写在当前目录，遵守 mimeTypes 和 maxOutputBytes。写出 results.json 后正常退出。只回传同一 key 的单个结果，不传远程 URL、绝对路径、子目录或链接。超限不能删图、改词或换模型。可返回 rejected 及 field（prompt 或 references）、actual、limit，Worker 将显示数字并停止。
3. Worker 校验并自动回填，可能替换已有画面。若要先选图，沿用 Creator 的 prepare-frames、check-frames 和确认后 upload-shot。工作目录执行后清理，渠道回执和需要保留的原件另存本机。上传中断且已有 Worker 回执时用同一配置 resume-result 补传。执行结果未知时先查原任务，不重抽。

适配器示意，generate_and_wait 由本机工具提供，需在返回前完成下载。

```python
import json, sys
from pathlib import Path

src, dst = map(Path, sys.argv[-2:])
[job] = json.loads(src.read_text(encoding="utf-8"))
images = [Path(ref["path"]) for ref in job["references"]]
generate_and_wait(job["key"], job["prompt"], images, job["aspectRatio"], "result.png")
dst.write_text(json.dumps([{"key": job["key"], "status": "success", "file": "result.png"}]), encoding="utf-8")
```

## Studio

Merge these fields into an existing local image configuration on a compatible site and Worker. Use a public alias, never a secret, command or path as a label.

```json
{
  "adapterId": "image-a",
  "adapterLabel": "Image A",
  "allowedJobTypes": ["asset_image", "shot_first_frame", "shot_last_frame"]
}
```

Use one explicit provider per named configuration. Register with `inventory --upload` using that configuration and its own credentials file. The account inventory expires after 15 minutes without a refresh. A running named Worker renews it. A registered Worker may be offline.

With a member session, read `GET /api/v1/me/local-worker/inventory` → `snapshot.inventory.adapters`. For an approved job use the existing authenticated `POST /api/v1/works/{workId}/local-worker-jobs` with an Idempotency-Key. Keep the same key and request when checking an uncertain submission. The adapter ID is a top-level field, not a model name or a command.

```json
{"type":"shot_last_frame","adapterId":"image-a","payload":{"unitId":"uni_example0001","shotId":"sht_example0001"}}
```

Check the actual work and shot IDs before submitting. Do not submit this example as a diagnostic. A missing inventory (404), local_adapter_unavailable, local_adapter_ambiguous or local_adapter_unsupported requires checking the account, unique ID and capabilities, then refreshing. Never omit an invalid selection to force a fallback. For requiresDirectedClaim use the matching configuration with the approved work and job IDs and `run --once`. For a sketched shot_last_frame append `--frame end`. Verify endFrame and the final composition sketch in the ordered references. Stop if the site, worker or local adapter cannot handle the complete input.
