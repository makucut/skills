# Makucut Studio Skills

Makucut（码酷卡）Studio 的 Agent Skills 集合。本仓库只包含公开的 Agent Skill 与配套脚本，不包含 Makucut 产品源码。当前包含：

| Skill | 用途 |
| --- | --- |
| [`makucut-creator`](skills/makucut-creator/SKILL.md) | 通过 Makucut Agent API 创建、上传、编辑和发布短视频作品；支持自带生成直传（0 平台积分）与平台统一生成两种模式。 |

## 安装

需要 Node.js 22+。在项目目录运行：

```bash
npx skills add makucut/makucut-studio
```

按提示选择 `makucut-creator` 和目标 Agent。常用的非交互写法：

```bash
# 安装到当前项目，指定 OpenCode
npx skills add makucut/makucut-studio --skill makucut-creator -a opencode -y

# 安装到用户目录，所有项目可用
npx skills add makucut/makucut-studio --skill makucut-creator -g -a opencode -y

# 只查看仓库里有哪些 skill
npx skills add makucut/makucut-studio --list
```

安装后技能位于对应 Agent 的技能目录，例如 `.agents/skills/makucut-creator` 或 `~/.config/opencode/skills/makucut-creator`。以 `SKILL.md` 实际所在目录作为 `SKILL_DIR`。

## 配置

```bash
export MAKUCUT_BASE_URL="https://makucut.com"
export MAKUCUT_TOKEN="mc_dlg_..."   # Studio → 账号与积分 → Agent 委托 中签发
```

`MAKUCUT_BASIC_AUTH` 仅用于启用了外层 Basic Auth 的开发站，格式为 `user:pass`。

> Skill 内置默认值是测试站；生产使用请显式设置 `MAKUCUT_BASE_URL`。

先验证连通性与协议版本：

```bash
node "$SKILL_DIR/scripts/makucut.mjs" manifest
node "$SKILL_DIR/scripts/makucut.mjs" whoami
```

## 安全约定

- 委托令牌只通过 `MAKUCUT_TOKEN` 环境变量读取，不要粘贴到对话、日志、提交或截图中。
- 只需要直传和草稿编辑时，按最小权限签发委托令牌：`workOps: ["read", "write"]`、`capabilities: []`、`allowedModes: ["byok"]`。
- 遇到 `pending_reconcile` 作业不要重试，把 `jobId` 交给用户在 Studio 中核对，避免重复扣费。
- 修改草稿时遵守 `revision` / `If-Match` 乐观锁；收到 `409 REVISION_CONFLICT` 先拉取最新版本。

## 仓库维护

本仓库的 skill 由 Makucut 主仓库的 `skills/makucut-creator/` 同步发布。更新上游后运行：

```bash
./scripts/sync-from-makucut.sh /path/to/makucut
./scripts/validate.sh
git add -A
git commit -m "chore: sync makucut-creator skill"
git push
```

`validate.sh` 运行 skill 的零依赖 Node 测试。
