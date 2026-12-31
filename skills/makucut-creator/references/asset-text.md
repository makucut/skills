# 修改作品内素材卡

以下为合成示例。先读作品，核对目标卡及当前修订。description 用于跨镜连续性，可能进入多个镜头的组合词。prompt 用于素材制图，未必改变镜头正文。按创作意图选择字段。

```sh
node "$SKILL_DIR/scripts/makucut.mjs" get-work --work-id W
node "$SKILL_DIR/scripts/makucut.mjs" patch-asset --work-id W --asset-id A --revision 2 --json '{"description":"深蓝外套"}'
node "$SKILL_DIR/scripts/makucut.mjs" patch-asset --work-id W --asset-id A --revision 2 --json '{"description":"深蓝外套"}' --save
```

可用 --json-file 替代 --json。一次只传一个字段，空字符串表示清空，未传字段保持。预览 POST /api/v1/works/W/assets/A/preview-text 只读，沿用组合词会员权限。references 列直接绑定的单元和镜头，changes 按帧位或运动列出变化前后正文，unavailable 单列未能比较项。引用数量不代表变化数量。预览不可用时不要推断无影响。

明确保存时直接 PATCH /api/v1/works/W/assets/A，再 GET 作品核对。成功回读示例为
```json
{"workId":"W","assetId":"A","revision":3,"field":"description","value":"深蓝外套","verified":true}
```
遇到修订冲突、网络中断或回读不符，先重新读取，切勿盲重试。操作不会重新生成或替换图片。已有导出包不会更新，需要时按新修订重新导出。
