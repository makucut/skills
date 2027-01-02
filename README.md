# Makucut Skills

[![Website](https://img.shields.io/badge/website-makucut.com-blue)](https://makucut.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-22%2B-blue.svg)](https://nodejs.org)
[![Agent Skills](https://img.shields.io/badge/agent%20skills-npx%20skills%20add%20makucut%2Fskills-2ea44f)](https://skills.sh)
[![README in Chinese](https://img.shields.io/badge/README-%E4%B8%AD%E6%96%87-blue)](README-cn.md)

[Makucut](https://makucut.com) is a **pre-render creative tool** for creators and developers. It takes an idea to a reviewable intermediate state: idea → Fountain outline → production units → shot recipes → first/last frames → voice, BGM, subtitles → H5 preview/review → video pack.

Final 1080p/4K rendering, color grading, mixing, mastering, and publishing to YouTube Shorts / TikTok happen **outside Makucut**. Makucut is not a final-video host, video CDN, or publishing platform. What it sells is the confirmation and adjustment work before rendering, so creators waste fewer render cycles.

- **Studio** — a visual workspace for non-technical creators at [makucut.com/studio](https://makucut.com/studio/).
- **Agent / API** — after Studio authorization, use the CLI and Agent API to edit drafts. Return to Studio for playback and unresolved charges. See the [guidance standard](AGENTS.md).
- **Format** — watch-mode linear short videos: music videos, character narration, and hook videos.

[Schedule shot sound effects and export paired frames](skills/makucut-creator/references/shot-sfx.md)

[Creative credits and scoped token counts](skills/makucut-creator/references/creative-credits.md)

[MV caption typography, effects and export](skills/makucut-creator/references/subtitle-style.md)

## What Makucut is and is not

| Makucut handles | Makucut does not handle |
| --- | --- |
| Ideas, Fountain outlines, production units, shot recipes | Final 1080p / 4K render |
| Character / scene / prop assets | Color grading, mixing, mastering, delivery encoding |
| First and last frames, low-bitrate preview clips | YouTube Shorts / TikTok publishing or distribution |
| Voice, BGM, SFX, subtitles, low-resolution animatic | Final-video hosting, public video CDN, playback delivery at scale |
| H5 preview, review links, revision feedback | Platform-side custody of user provider keys |
| Video pack export (`video-pack.zip` + `render-manifest.json`) | Rendering the pack into a final video for the user |

## What Makucut does

| Stage | What you can do |
| --- | --- |
| Ideas | Turn one prompt into 5 idea cards with different angles, then pick one for a draft |
| Outline | Generate a Fountain script outline with formatted preview and source editing |
| Settings | Choose music video / character narration, genre, director style, and 9:16, 16:9, or 1:1 |
| Production units | Split the work by narrative or timeline, bind a single-layer director recipe, and add, remove, or reorder units |
| Shots | Describe action, framing, camera, color, lighting, reference frames, and preview clips; rewrite and regenerate one shot at a time |
| Assets | Character turnarounds with fixed voices, multi-angle scenes, props, and sound effects; reuse confirmed cards across works with My Assets |
| Audio | Voiceover, BGM, fades, per-unit BGM overrides, and timed sound effects |
| Subtitles | Transcribe voice or video, assign lines by shot, and keep a full-work absolute timeline |
| Preview | In-browser vertical H5 preview and review for one unit or the whole work |
| Delivery | Export a video production pack with `work.json`, shot list, reference media, audio, subtitles, and manifest hashes, ready for an external renderer |
| Review | Publish a draft once all shots are complete; optionally request wall review for the published draft. Wall works are public, cannot be password-protected, and do not occupy share slots; final publishing stays on the creator's own channels |

## Two ways to create

| Mode | Best for | Platform credits | Keys |
| --- | --- | --- | --- |
| Platform generation | Available text, music and image models | Metered work requires quote approval | Platform-owned |
| Local generation / BYOK | Creators who already have models, ComfyUI, local TTS, or an editing pipeline and want Makucut as a pre-render and review workspace | 0 platform credits for direct upload and draft preview; provider costs are yours | User-owned, stored only on the user's machine (environment variable or keyrotator Keychain) |

Wall works are public-library entries, not password-protected links. Creators can withdraw them; a creator's wall section is hidden when they have no wall works.

Video generation is unavailable on both the platform and Local Worker. You can upload existing clips. Platform transcription of voice or video uses transcription quota and zero platform credits. Explain the quota use and ask for approval before submitting.

Active members with the relevant permissions can use advanced matching and the [Local Worker](skills/makucut-local-worker/SKILL.md) with their own keys without buying credits. Check both permissions separately. Providers may charge. After expiry, use basic or custom prompts in Studio manually or with an authorized agent. Stop advanced matching and automatic Worker key use. New Worker jobs require an active Creator or Studio plan, positive Worker concurrency, site enablement and explicit Worker access. If access is missing or denied, offer manual text or an existing file.

In Creator workflows, `auto` never switches to platform billing. If local execution fails or pauses, stop and inspect the original job. For metered work, confirm the quote with the user. Only after approval select `--execution-mode platform` and include `"confirmPlatform":true` in the JSON payload, including for platform voice or video transcription. Stop at `needs_platform_confirmation` until approved.

## What this repository contains

This repository contains public Agent Skills and their supporting scripts. It does **not** contain Makucut product source code.

Use your favorite directing Skill or write your own storyboard. Makucut supports any creative style. Ask your agent to map the brief to the [handoff template](skills/makucut-creator/references/external-creative-template.md), run preflight and import the approved changes into Studio for editing and review.

Write your own visual and sound settings. Built-ins are optional examples. [Personal presets](skills/makucut-creator/references/guidebook.md#personal-director-presets) can hold one dimension. Use `apply-preset --field color` to borrow only the palette from a combination. Preview before confirming.

- [`makucut-creator`](skills/makucut-creator/SKILL.md) handles mapping, validation, saving, readback and media handoff. It works on its own.
- [`makucut-director`](skills/makucut-director/SKILL.md) offers optional official guidance on authoring settings, storyboarding and camera motion. Skip it when using your own director.
- [`makucut-lyricist`](skills/makucut-lyricist/SKILL.md) co-writes original Mandarin lyrics in text. Pick lines across drafts and refine the chorus without an account or audio generation.
- `makucut-collaborator` explains repository boundaries, private-repository onboarding, test access, task claims, and API comments.

[Film team exercise (Chinese)](docs/examples/film-team.md) · Plan a silent 30-second short, then review the storyboard independently.

Makucut is still under active development. External collaborators may use task API comments for progress on claimed work. Bugs, documentation gaps, improvement proposals, and formal outcomes belong in the owning project's GitHub Issues. Send feedback about this Skill to `makucut/skills` Issues. Each project's `README.md` is the detailed source for its architecture, tests, and release process.

## Install

To try a complete film crew, start with the [Agent Mesh film template](https://github.com/makucut/agent-mesh/blob/main/docs/film.md). For a team that maintains its own skill library, follow the [Agent Health two-repository guide](https://github.com/makucut/agent-health/blob/main/docs/team-setup.md). Keep private methods and project material in repositories you control. Installing these public skills alone does not require a team workspace.

Requires Node.js 22+. Run this in your project:

```bash
npx skills add makucut/skills
```

For Claude Code 2.1.275 and later, install the plugin directly from the marketplace:

```text
/plugin install makucut --marketplace makucut/skills
```

Select `makucut-creator`, `makucut-director`, `makucut-collaborator`, or another required Skill and the target agent. Non-interactive examples:

```bash
# Install Creator for the current project and OpenCode
npx skills add makucut/skills --skill makucut-creator -a opencode -y

# Install the collaborator guide for the current project
npx skills add makucut/skills --skill makucut-collaborator -a opencode -y

# Install Creator globally for all projects
npx skills add makucut/skills --skill makucut-creator -g -a opencode -y

# List the skills in this repository
npx skills add makucut/skills --list
```

Skills are installed into your agent's skill directory, for example `.agents/skills/<skill-name>` or `~/.config/opencode/skills/<skill-name>`. Use the actual `SKILL.md` directory as `SKILL_DIR`.

### Frame handoff

Use [the frame guide](skills/makucut-creator/references/frame-production.md) to prepare the platform prompt and ordered references. A creator can submit a selected image directly. An optional trusted local adapter uses the same upload path. Offline checks do not generate images. Explicit execution can incur external costs.

## Version status

| Version | Status | Commands |
| --- | --- | ---: |
| Creator sync `bb1fd42` | Published install baseline | 80 |
| Creator sync `6849d2d` | Previous baseline | 79 |
| Creator sync `e178822` | Earlier baseline | 72 |

Use the quick start below with the published baseline. Before advising a user, run the installed `node "$SKILL_DIR/scripts/makucut.mjs" --help` and compare it with this table. A larger advertised command list is not permission to execute an unreviewed workflow.

## Creator quick start

First complete steps 1–3 under “Access, keys, and costs” below. Enter the delegation token only at the hidden terminal prompt.

```bash
node "$SKILL_DIR/scripts/makucut.mjs" connect --base-url "https://makucut.com"
node "$SKILL_DIR/scripts/makucut.mjs" manifest
node "$SKILL_DIR/scripts/makucut.mjs" whoami
```

`MAKUCUT_BASIC_AUTH` is only for development sites behind outer Basic Auth; use the raw `user:pass` format.

> The example connects to production. For an approved test site, use its administrator-provided address with `connect --base-url` and a separate private `--config` file outside the repo. Use that same file for every test command. Saved connections take precedence over `MAKUCUT_BASE_URL`.

## Choosing music for an MV

Tell your agent which of these you want before it makes a request.

| Your goal | What the agent should do |
| --- | --- |
| “Use my recording.” | Confirm you have permission to use it. Upload with `upload-audio --kind voice`. This is the main song slot. Uploading costs zero credits and generates nothing. |
| “Add background music.” | Use `--kind bgm` with `upload-audio` for a file. For new music, `generate-music` defaults to background music (BGM). Local Worker music also targets BGM. |
| “Sing my lyrics.” | Save the lyrics separately from the style (`musicStylePrompt`). After approval, use `generate-music --execution-mode platform` with JSON `"kind":"song"`. |

**Check the installed version first.** Run `node "$SKILL_DIR/scripts/makucut.mjs" --help` and look for both `mv_song_v1` and the line about raw `generate-audio` song confirmation. If either is missing, stop new song generation. Older versions may produce BGM or skip a confirmation check. You can still upload an existing song if supported.

**Before spending**, ask for a `quote`, review the work, track type and cost, then explicitly approve that request. A quote alone grants no permission. Only after approval may the agent set JSON `"confirmPlatform":true` for a platform song. Both song commands check this flag. The CLI cannot verify your consent. Paid BGM also needs approval.

If you see `needs_platform_confirmation`, nothing was submitted even if the command exited successfully. After a timeout, check the original job or Studio before doing anything else. Do not resubmit. See the [timed lyrics and frame example](skills/makucut-creator/references/work-format.md#mv-song-and-visual-plan).

## Frame generation and version compatibility

Platform `render-shot-frames` and `generate-shots` with `"mode":"frames_only"` require a signed quote for the selected shots. Check the installed CLI and the selected site's response. The command names alone do not establish support.

- **New CLI, older service** — If the site rejects the selection or returns only a cost estimate, the CLI stops before generation. Never bypass the signature or use an estimate to submit a job.
- **Older CLI, new service** — Upgrade Creator to a version that supports signed selection quotes before requesting platform frames.
- **Both support selection quotes** — Review the pending shot IDs, image count and cost for one unit and one frame role (start or end). Ask for explicit approval. If the selection or revision changes, request a fresh quote and approval. Keep the signature private.

For an eligible Local Worker, the user can explicitly choose `render-shot-frames --execution-mode local-worker` with one unit and one shot ID in the JSON `shotIds` array. Confirm any provider charges first. Never switch modes automatically or use an empty selection.

## Access, keys, and costs

Makucut does not expose a standalone public API key. Agents use a **delegation token** (`mc_dlg_...`) issued by Studio:

1. The international site is currently invite-only. Email `support@makucut.com` with your use case and contact details, or start at [makucut.com](https://makucut.com).
2. After approval, sign in with X at [makucut.com/studio](https://makucut.com/studio/).
3. Open **Account & Credits → Agent Delegation**, create a token, and scope it by expiry, works, and allowed modes.
4. Run `connect` in a terminal and paste the token at its hidden prompt. It is saved to `~/.config/makucut/creator.env` with mode `0600`; never share it, paste it into chat, or commit it.

**Provider keys:** The supported flow never sends your provider key to Makucut. Do not upload, paste, or send a provider key to Makucut or this Skill. For BYOK, keep the key in your local environment or keyrotator Keychain, generate on your own machine, and upload only the intermediate assets. Studio no longer exposes BYOK key entry. Legacy backend endpoints for server-side key custody may still exist in the private codebase and are being deleted; the product has not opened publicly, so there is no real user key data to migrate.

**Costs:** platform-hosted generation consumes credit packs, which are one-time purchases priced near provider cost as a utility. Makucut membership is Free / Creator / Studio; paid membership is a **monthly recurring subscription** (Creator US$9.90/month, Studio US$19.90/month) that auto-renews until canceled, with access through the current billing period and a 7-day grace after a failed payment. `membership_passes` exist only for manual/comp grants. Membership does **not** include consumable credits; platform generation is still billed against credit packs. Membership is **not on sale yet**, and workflow limits are proposed. Do not assume purchasable membership, specific limits, or unlimited generation.

## Security

- Read `MAKUCUT_TOKEN` only from the private saved connection, an explicitly supplied environment fallback, or the hidden `connect` prompt. Never print it in chat, logs, commits, or screenshots.
- Never upload provider keys. Use local environment variables or keyrotator for BYOK, and let a Local Worker or local Agent call the provider directly.
- Limit upload and editing to the required work and permissions. Worker execution requires a local-worker delegation. Legacy byok is a compatibility alias. Platform-only delegation cannot authorize local execution.
- Never retry a `pending_reconcile` job. Give the `jobId` to the user and ask them to check its status in Studio so credits are not charged twice.
- On `409 REVISION_CONFLICT`, keep the local result, fetch the current revision and merge before writing. Confirm conflicting changes with the user.
- Treat the exported video pack as a handoff: Makucut does not render, host, or publish the final video.

## Repository maintenance

`makucut-creator` is published from Makucut's private product repository under `skills/makucut-creator/`. After an upstream update:

```bash
./scripts/sync-from-makucut.sh /path/to/makucut
./scripts/validate.sh
git add -A
git commit -m "chore: sync makucut-creator skill"
git push
```

`makucut-director` and `makucut-collaborator` are maintained directly in this repository. `validate.sh` runs `scripts/check-creator-baseline.mjs`, `scripts/test-creator-baseline.mjs`, and all `skills/makucut-creator/tests/*.test.mjs` offline (the same gate used by `.github/workflows/creator.yml`).

## License

The Skill documentation and supporting scripts in this repository are licensed under the [MIT License](LICENSE).

MIT covers this repository only. It does not grant access to the Makucut name, logo, trademarks, platform APIs, model quotas, or production services. Using the Makucut API still requires an account, a valid delegation token, and compliance with the service terms.
