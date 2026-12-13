# Makucut Skills contributor and guidance standard

This public repository helps agents guide first-time creators. Start with the
[English guide](README.md) or [中文说明](README-cn.md). Makucut prepares a
reviewable WATCH short and a production pack for an external editor. Do not
promise a finished movie, hosting or distribution.

## What counts as evidence

Baseline: public Creator snapshot `99d5848`, Node.js 22+. Check the installed
version before advising a user. The table names selected commands, not complete
invocations. Read [CLI usage](skills/makucut-creator/scripts/makucut.mjs) and
[work format](skills/makucut-creator/references/work-format.md) for inputs.
Use the following labels in both languages.

- **CLI implemented** means the command has a handler and appears in local help.
  Offline tests cover selected behavior with synthetic data. Neither proves live access.
- **Screen** means a documented Studio action. **Human** means stop for a choice
  or consent. Never infer consent from a default setting.
- **Unverified** includes account eligibility, live generation, playback, exact
  shot isolation and downloaded pack integrity until separately observed.
  If help differs, stop that step, report the version and use only a documented
  alternative. Do not invent commands, flags, buttons or successful results.
- **Unavailable** includes platform video generation and professional engine mode.
  Existing clip upload is distinct. Do not promise membership sales or Worker access.

## Maintainer baseline (2026-12-13)

Public main `99d5848` and guidance revision `b4ba7ff` share Creator tree
`39b0dfe5419cfdebfcde5cdc13c818376aba17b4` (10 files). The source tree checked
on this date matched. The original sync commit does not identify the source
revision. Record source and destination SHAs in the internal release record.
Compare the Creator subtree at each pinned commit before changing the checker.
A match establishes file parity only. If source evidence is missing, mark it
unknown. Never infer the installed or hosted version from a repository SHA.

The public snapshot predates the local README corrections. Its browser-free
claim excludes initial delegation and reconciliation. Its planned Worker label
does not describe the CLI eligibility check. Creator SKILL.md still lists
platform video generation. Correct that claim upstream before the next sync.
Use these bilingual review rules even when older text conflicts:

| Review point | English | 中文 |
| --- | --- | --- |
| Access | First delegate in Studio. Connect privately, verify identity and ask before spending. | 首次在 Studio 签发委托，终端私下连接并核对身份，付费前须确认。 |
| Active membership | Advanced matching and eligible Worker jobs with local keys require no credit purchase. Check actual access. Provider charges may apply. Membership includes no consumable credits. | 有效会员可用高级自动匹配及获准的 Worker 自带密钥任务，无需购买积分。核实权限，供应商可能收费，会员不含消耗积分。 |
| Expired membership | Use basic or custom prompts on the page manually or with an authorized agent. No advanced matching or automatic Worker key use. Escalate in-flight expiry. | 过期后可手动或授权 Agent 操作页面，使用基础或自定义提示词。禁用高级匹配和 Worker 自动用密钥。在途过期待裁决。 |
| Video | Platform video generation is closed. Clip upload, transcription and frame generation are separate operations. | 平台视频生成暂未开放。上传已有片段、转字幕与生成参考帧是独立操作。 |
| Recovery | Stop after local failure. On 409 read and merge before writing. For pending_reconcile retain the job ID, stop and check Studio with the user. | 本机失败即停。409 先拉新合并。待对账时保留作业编号，停止重试，请用户回 Studio 核对。 |

These are guidance rules. The CLI does not prove enforcement. In workflow
mode selection, `auto` can select the platform when Worker eligibility is absent.
For local-only generation require `--execution-mode local-worker` on supported
workflows and no conflicting platform override. Check active membership,
positive Worker concurrency and the site switch. Stop if any check fails.
Advanced matching does not establish availability of `platform_engine`.

## Guide one decision at a time

Explain what the creator will see next and why. Offer a concrete default in
plain language. Confirm the story and audience before writing, the visual plan
before generating media, and the revision before handing it off.

| Goal and terms | CLI implemented | Screen, human decision and expected evidence |
| --- | --- | --- |
| Set up | `connect`, `manifest`, `whoami` | After access approval, the user signs in to Studio with X, opens Account & Credits → Agent Delegation, selects expiry, works and modes, then enters the token privately in the terminal. Public discovery does not prove identity. Stop on missing or mismatched identity. |
| Resume a draft | `list-works`, `get-work`, `state` | Confirm the work ID and title. Read the current revision (edit version) and blockers. Never create a replacement on a failed read. |
| Choose a direction | `generate-ideas`, `create-work`, `generate-outline`, `patch-work` | Offer story options, let the user choose, and retain the work ID. Fountain is a plain-text screenplay outline. Check the ending before splitting it. |
| Plan the shots | `split-shots`, `upsert-unit`, `set-recipe`, `upsert-shot` | A unit groups a story beat. A shot is one continuous view. A recipe describes its look. Read back order, timing and action. |
| Prepare media | `build-assets`, `upload-asset`, `render-shot-frames`, `upload-shot` | Assets are reusable people, places and props. Confirm rights before upload. Review still references before requesting more media. |
| Add sound and words | `generate-audio`, `generate-music`, `upload-audio`, `generate-subtitles` | Confirm voice and background music (BGM). Check cue times and separate voice track. Do not rely on embedded clip audio. |
| Review | `state`, `preview-manifest` | Open Studio's H5 browser preview. Watch the unit and whole draft. A manifest is a list of playback inputs, not proof of playback. Ask which shot to change. |
| Change one shot | `get-work`, `patch-shot`, `get-work` | Use the chosen unit ID, shot ID and current revision. Compare neighbors and replay. Do not promise isolated regeneration without verifying its scope. |
| Hand off | `export-video-pack` or `deliver-work` | Pick one export. Check success before download. Compare the revised draft, shot list, media, audio and subtitles with the pack and manifest hashes. Draft transfer is different. Candidate submission and public sharing each require separate consent. |

## Stop conditions

- For metered work use `quote` and obtain approval for the scope and cost first.
  If cost or execution mode is unclear, stop. Local providers may charge even
  when platform credits are zero. Never request secrets in chat or logs.
- On local failure or timeout, inspect before resuming. Never silently switch
  to platform spending. For `needs_local_text`, explain the required local input.
- On `409 REVISION_CONFLICT`, read again, preserve concurrent edits and confirm
  conflicting changes before a new write. Capture each returned revision.
- Use `get-job` or `wait-job` for an existing job. On `pending_reconcile`, stop,
  retain the job ID and ask the user to check Studio. Never resubmit blindly.

## Ownership and acceptance

The product repository owns [Creator](skills/makucut-creator/SKILL.md), including
its CLI, references and tests. Maintainers sync the entire directory using
`scripts/sync-from-makucut.sh` (rsync deletes unmatched files), compare source
and public revisions, inspect the diff and validate before release. Report drift
with both revisions when known. Never patch the mirror or sync for a docs PR.
Maintain the collaborator guide here. Keep public examples outside the mirror.

From a clean public checkout on `main`, run these offline checks before a PR:

```sh
git rev-parse HEAD
node scripts/check-creator-baseline.mjs
node skills/makucut-creator/scripts/makucut.mjs --help
./scripts/validate.sh
node --test skills/makucut-creator/tests/config.test.mjs
git diff --check
```

Expect 52 unique advertised commands matching dispatch, 3 shared README
commands, 31 Creator and 6 format example names, and 29 guidance names.
The check covers explicit CLI invocations and the guidance table and stops.
Review flags, input semantics and bilingual policy wording separately.
Expect zero test failures and no whitespace errors. Check links and compare both languages for the same decisions and stops.
Use synthetic data only. Label simulated evidence separately from live results.
For the clerk's first sunrise after the rain, try a still wet window (one
frame), the clerk turning toward the light (start and end frames), then a still
sunrise (one frame). Verify the story before evaluating actual media.
Change only shot two. Compare IDs and hashes of shots one and three, verify the
new second shot in the manifest and reject a stale pack. Record the tested SHA,
Node version, check results and gaps. No account, private checkout or paid call.
