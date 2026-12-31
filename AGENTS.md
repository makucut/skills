# Makucut Skills contributor and guidance standard

This public repository helps agents guide first-time creators. Start with the
[English guide](README.md) or [中文说明](README-cn.md). Makucut prepares a
reviewable WATCH short and a production pack for an external editor. Do not
promise a finished movie, hosting or distribution.

## What counts as evidence

Baseline: Creator sync `be846c7`, Node.js 22+. Check the installed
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
- **Unavailable** includes platform and Local Worker video generation and professional engine mode.
  Existing clip upload is distinct. Do not promise membership sales or Worker access.

## Maintainer baseline (2026-12-31)

Creator sync `be846c7` replaces tree `1b4ab2557e1334e3673f0ce622d460bdc1aca410`
with `1432e47bcaed0705a000c4bcf35cfe8f415d9e60`.
All 36 files match the reviewed release snapshot. Keep the source composition
and destination commit paired in the internal release record. Compare both trees
before updating the checker. A match proves file parity only. Check installed help first.
The six MV table commands are client capabilities only. Stop unless the selected
site returns schema version 1, catalogVersion and cards through `mv-presets`.
Review each preflight diff and obtain approval before applying the exact
document and digest. Saving a table does not generate media.

| Review point | English | 中文 |
| --- | --- | --- |
| Access | First delegate in Studio. Connect privately, verify identity and ask before spending. | 首次在 Studio 签发委托，终端私下连接并核对身份，付费前须确认。 |
| Active membership | Advanced matching and eligible Worker jobs with local keys require no credit purchase. Check actual access. Provider charges may apply. Membership includes no consumable credits. | 有效会员可用高级自动匹配及获准的 Worker 自带密钥任务，无需购买积分。核实权限，供应商可能收费，会员不含消耗积分。 |
| Expired membership | Use basic or custom prompts on the page manually or with an authorized agent. No advanced matching or automatic Worker key use. Inspect in-flight work before continuing. | 过期后可手动或授权 Agent 操作页面，使用基础或自定义提示词。禁用高级匹配和 Worker 自动用密钥。先核实在途作业状态。 |
| Video | Neither path generates video. Existing clips can be uploaded and their audio transcribed with explicit platform approval. | 平台及本机 Worker 均不生成视频。已有视频可上传，经用户明确同意后可走平台转写。 |
| Platform frames | Confirm one unit and frame role with a signed selection quote. Stop if unsupported or only an estimate is available. Never switch modes automatically. | 平台镜帧按单元、首帧或尾帧分别确认选镜签名报价。站点不支持或仅有估价时停止，不自动切换执行方式。 |
| SRT comparison | Use `compare-srt` for read-only per-line timing diff on any MV timing status, including confirmed works. Direct overwrite of confirmed timing remains blocked. | 使用 `compare-srt` 对任意校时状态（含已确认版本）的 MV 做只读逐句时间差比对。已确认校时仍禁止直接覆盖。 |
| Recovery | Stop on failure or pause. On 409 preserve local results and merge. For pending_reconcile retain the job ID and check Studio with the user. | 失败或暂停即停。409 保留本机结果，拉新合并。待对账时保留作业编号，请用户回 Studio 核对。 |

Check advanced matching and Worker access separately. Missing eligibility
evidence cannot authorize either. For local generation check active non-free
membership (Creator or Studio), positive concurrency, site enablement,
explicit `localWorkerAccess.eligible=true` and a valid delegation. If access is
missing or denied, offer manual text or an existing file. Do not start a model.
Advanced matching does not establish availability of `platform_engine`.

For supported workflows, `auto` never selects platform billing. It can request
manual text or stop. Require `--execution-mode local-worker` for Worker-only use.
On `needs_local_text` use the authorized Worker. On `needs_manual_text` ask for
user text. Keep the original revision when applying local results.

For existing clip transcription, the video source example also requires
`--execution-mode platform` and `"confirmPlatform":true` in the JSON payload
after consent. Platform transcription consumes quota but zero platform credits.
Do not look up remaining quota during normal creation. Use the revision returned
by upload and read back the selected shot. For metered work obtain quote approval.
Stop on `needs_platform_confirmation`. Do not assume lower-level commands
implement the workflow gate. Inspect paused jobs and saved results before any
further action. Unknown status never justifies a new submission.

## MV audio decisions

Ask whether the creator has a recording, wants a new sung track or needs
background music. Verify the installed help includes both `mv_song_v1` and
the raw `generate-audio` song confirmation rule. Older workflows may produce
BGM or omit the low-level gate. Stop new song generation on a mismatch.

- Confirm rights and upload an existing song with `upload-audio --kind voice`.
  For background music use the BGM slot. Worker music targets BGM only.
- For a new song save lyrics separately from `musicStylePrompt`. Prefer
  `generate-music --execution-mode platform` with JSON `"kind":"song"`.
  Omitting kind defaults to BGM. Quote the specific job, show the cost and
  wait for explicit human approval before setting JSON `"confirmPlatform":true`.
  Both this song path and raw `generate-audio` song mode check the boolean.
  Neither verifies human consent. Apply the same cost policy to paid BGM.
- Stop on `needs_platform_confirmation` even with exit code 0. After a timeout
  check the original job or Studio. Never submit again to discover its status.
- Read back the revision, then align lyric cues in milliseconds. Save ordered
  `treatment.sections` before units. Use `--slot endFrame` only for action shots.
  See the [MV example](skills/makucut-creator/references/work-format.md#mv-song-and-visual-plan).

## Guide one decision at a time

Explain what the creator will see next and why. Explain the available choices in
plain language. Leave creative preferences to the author. Confirm the story and audience before writing, the visual plan
before generating media, and the revision before handing it off.

| Goal and terms | CLI implemented | Screen, human decision and expected evidence |
| --- | --- | --- |
| Reuse a style | `list-presets`, `create-preset`, `update-preset`, `apply-preset` | Prefer author-defined values. Built-ins only illustrate possibilities. Keep original notes separate. Review the intended scope and manual overrides. Verify the saved card and re-read the target after approval. |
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
node skills/makucut-creator/scripts/makucut.mjs --help
./scripts/validate.sh
git diff --check
```

`./scripts/validate.sh` is the shared offline gate used by `.github/workflows/creator.yml`
(`MAKUCUT_LIVE_TESTS=0`). It runs `scripts/check-creator-baseline.mjs`,
`scripts/test-creator-baseline.mjs`, and all `skills/makucut-creator/tests/*.test.mjs`.

Expect 80 unique advertised commands matching dispatch, 3 shared README
commands, 6 Creator and 10 format example names, and 33 guidance names.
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
