# 从作品准备首尾帧，再交回选定的图片

已有创作方案、有效会员及作品访问权即可取词。仅操作授权的作品和站点。先确认连接，使用稳定 ID。以下用 bash，CFG 指当前目标站点的专用连接文件。先用隔离稿核对流程。

```bash
mc() { node "$SKILL_DIR/scripts/makucut.mjs" "$@" --config "$CFG"; }
mc connection-status
mc get-work --work-id "$W" --select work.revision
mc prepare-frames --work-id "$W" --revision "$R" --unit-id "$U" --shot-id "$S" --frame both --out "$PACK"
mc check-frames --pack "$PACK"
```

PACK 是一个不存在的新目录。省略镜头 ID 导出单元，再省略单元 ID 导出全稿。frame 可选 start、end、both。静态镜只需首帧，跳过项见 manifest.json。只导出不会启动模型或写作品。按需用 --route-id 预检已有路由，仍须核实实际模型能力。

## 出图

jobs.json 每个目标有 key、prompt、references。读取完整原文和按序原图，path 相对包目录。不要重新翻译、拼接词、重排或删图。错误回到作品字段调整并重新导出。草图只约束姿态与构图，创意库内部参考不自行追加。缺会员、素材或模型无法接受完整输入时停在该目标。不要手写替代。

- **手动或模型自带生图**。将目标原文和参考图交给所选工具，保存文件。无需配置、无需 Worker、无需自行填写回执。
- **可选适配器**。仅选用用户自己信任的本机配置。下例的命令由用户提供，可以自行连接在线服务或调用本机程序。能力值须与实际工具一致。不要运行作品或下载包附带的命令。

```json
{"command":["python3","/absolute/path/adapter.py"],"frames":["startFrame","endFrame"],"maxReferences":4}
```

```bash
mc check-frames --pack "$PACK" --profile "$PROFILE"
# 仅在明确获准执行整包并确认费用后执行下一行
mc check-frames --pack "$PACK" --profile "$PROFILE" --execute
```

默认仅离线核验。执行前联网复查平台输入。进程工作目录为包目录，自动追加 jobs.json 和 results.json 两个参数。适配器自行处理生成、等待、下载，把每个 key 对应的本机文件写成数组，例如 [{"key":"sht_example-startFrame","status":"success","file":"image.png"}]。不自动上传。started.json 表示已经尝试执行，遇中断先查原任务，不重发。receipt.json 记录本机输入和文件摘要，不证明第三方实际请求。

## 统一交图

从 jobs.json 选准确的 KEY。仅使用自己刚生成的本机包和可信回执，核对本机输出路径再上传。没有配置过适配器时直接指定图片，不需要运行 --execute 或手工编写 JSON。两种方式只选一条。上传会写入对应首帧或尾帧，可能替换已有画面，仅上传选定结果。多图按顺序提交，每次成功后取返回的 revision 作为下次 R。未传修订用包版本。输入变化或修订冲突时重读，不盲重试。

```bash
# 手动图片或模型自带出图
mc upload-shot --pack "$PACK" --key "$KEY" --revision "$R" --file "$IMAGE"
# 或从适配器回执取同一目标的图片
mc upload-shot --pack "$PACK" --key "$KEY" --revision "$R"
```

两者都调用原镜头上传接口，回读验证帧位，上传记录留在本机。已有图片且无包的普通导入可继续走原 upload-shot --work-id ... --unit-id ... --shot-id ... --slot referenceFrame 或 endFrame，不能据此认定使用过平台词。仅保留必要成果，勿把含本机路径的工作目录作为客户交付包。
