# Makucut Skills

[![Website](https://img.shields.io/badge/website-makucut.com-blue)](https://makucut.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-22%2B-blue.svg)](https://nodejs.org)
[![Agent Skills](https://img.shields.io/badge/agent%20skills-npx%20skills%20add%20makucut%2Fskills-2ea44f)](https://skills.sh)
[![README in Chinese](https://img.shields.io/badge/README-%E4%B8%AD%E6%96%87-blue)](README-cn.md)

[Makucut](https://makucut.com) is a short-form video creation tool for creators and developers. It turns a single idea into a playable vertical video: idea → script outline → production units → shots → assets, voice, subtitles, music → H5 preview → publish or export.

- **Studio** — a visual workspace for non-technical creators at [makucut.com/studio](https://makucut.com/studio/).
- **Agent / API** — headless creation for technical users through `work.json`, a zero-dependency CLI, this Skill, and `/api/v1/*`, without opening a browser.
- **Format** — watch-mode linear short videos: music videos, character narration, and hook videos.

## What Makucut does

| Stage | What you can do |
| --- | --- |
| Ideas | Turn one prompt into 5 idea cards with different angles, then pick one for a draft |
| Outline | Generate a Fountain script outline with formatted preview and source editing |
| Settings | Choose music video / character narration, genre, director style, and 9:16, 16:9, or 1:1 |
| Production units | Split the work by narrative or timeline, bind a single-layer director recipe, and add, remove, or reorder units |
| Shots | Describe action, framing, camera, color, lighting, reference frames, and video clips; rewrite and regenerate one shot at a time |
| Assets | Character turnarounds with fixed voices, multi-angle scenes, props, and sound effects; reuse confirmed cards across works with My Assets |
| Audio | Voiceover, BGM, fades, per-unit BGM overrides, and timed sound effects |
| Subtitles | Transcribe voice or video, assign lines by shot, and keep a full-work absolute timeline |
| Preview | In-browser vertical H5 preview for one unit or the whole work |
| Delivery | Export a video production pack with `work.json`, shot list, reference media, audio, subtitles, and manifest hashes |
| Publish | Submit a wall candidate; after review, receive a public playback page and materials links |

## Two ways to create

| Mode | Best for | Platform credits |
| --- | --- | --- |
| Platform generation | Creators who do not want to wire up multiple model providers and prompts; Makucut runs writing, image, voice, music, subtitle, and video generation | Deducted per quote |
| Bring your own generation / BYOK | Creators who already have models, ComfyUI, local TTS, or an editing pipeline and want Makucut as an online studio | 0 platform credits for direct upload and draft preview; provider costs are yours |

## What this repository contains

This repository contains only the public Agent Skill and its supporting scripts. It does **not** contain Makucut product source code. Install `makucut-creator` to let an AI agent create works, upload assets, generate shots, voice, and subtitles through the Makucut Agent API, and submit release candidates.

## Install

Requires Node.js 22+. Run this in your project:

```bash
npx skills add makucut/skills
```

Select `makucut-creator` and the target agent. Non-interactive examples:

```bash
# Install for the current project and OpenCode
npx skills add makucut/skills --skill makucut-creator -a opencode -y

# Install globally for all projects
npx skills add makucut/skills --skill makucut-creator -g -a opencode -y

# List the skills in this repository
npx skills add makucut/skills --list
```

The skill is installed into your agent's skill directory, for example `.agents/skills/makucut-creator` or `~/.config/opencode/skills/makucut-creator`. Use the actual `SKILL.md` directory as `SKILL_DIR`.

## Quick start

```bash
export MAKUCUT_BASE_URL="https://makucut.com"
export MAKUCUT_TOKEN="mc_dlg_..."   # Studio → Account & Credits → Agent Delegation

node "$SKILL_DIR/scripts/makucut.mjs" manifest
node "$SKILL_DIR/scripts/makucut.mjs" whoami
```

`MAKUCUT_BASIC_AUTH` is only for development sites behind outer Basic Auth; use the raw `user:pass` format.

> The skill's built-in default points to the test site. For production, set `MAKUCUT_BASE_URL=https://makucut.com` explicitly.

## Access and keys

Makucut does not expose a standalone public API key. Agents use a **delegation token** (`mc_dlg_...`) issued by Studio:

1. The international site is currently invite-only. Email `support@makucut.com` with your use case and contact details, or start at [makucut.com](https://makucut.com).
2. After approval, sign in with X at [makucut.com/studio](https://makucut.com/studio/).
3. Open **Account & Credits → Agent Delegation**, create a token, and scope it by expiry, works, and allowed modes.
4. Put the token only in `MAKUCUT_TOKEN`. Never share it, paste it into chat, or commit it.

**Costs:** platform-hosted generation consumes credits. Without credits, the bring-your-own-generation path still works at 0 platform credits; you pay your own model or provider. BYOK provider keys are configured on the Makucut website and stored server-side; the skill never sees them. Credit purchases and activation currently follow the site.

## Security

- Read `MAKUCUT_TOKEN` only from the environment. Never print it in chat, logs, commits, or screenshots.
- For upload-only workflows, issue the narrowest token: `workOps: ["read", "write"]`, `capabilities: []`, and `allowedModes: ["byok"]`.
- Never retry a `pending_reconcile` job. Give the `jobId` to the user and ask them to check its status in Studio so credits are not charged twice.
- Use the `revision` / `If-Match` optimistic lock. On `409 REVISION_CONFLICT`, fetch the latest work, merge, and retry.

## Repository maintenance

The skill source lives in Makucut's private product repository under `skills/makucut-creator/` and is published here. After an upstream update:

```bash
./scripts/sync-from-makucut.sh /path/to/makucut
./scripts/validate.sh
git add -A
git commit -m "chore: sync makucut-creator skill"
git push
```

`validate.sh` runs the skill's zero-dependency Node tests.

## License

The Skill documentation and supporting scripts in this repository are licensed under the [MIT License](LICENSE).

MIT covers this repository only. It does not grant access to the Makucut name, logo, trademarks, platform APIs, model quotas, or production services. Using the Makucut API still requires an account, a valid delegation token, and compliance with the service terms.
