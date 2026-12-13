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
node skills/makucut-creator/scripts/makucut.mjs --help
./scripts/validate.sh
node --test skills/makucut-creator/tests/config.test.mjs
git diff --check
```

Expect a revision, matching command names, zero test failures and no whitespace
errors. Check links and compare both languages for the same decisions and stops.
Use synthetic data only. Label simulated evidence separately from live results.
For the clerk's first sunrise after the rain, try a still wet window (one
frame), the clerk turning toward the light (start and end frames), then a still
sunrise (one frame). Verify the story before evaluating actual media.
Change only shot two. Compare IDs and hashes of shots one and three, verify the
new second shot in the manifest and reject a stale pack. Record the tested SHA,
Node version, check results and gaps. No account, private checkout or paid call.
