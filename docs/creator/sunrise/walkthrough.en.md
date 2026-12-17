# A first sunrise in three shots

[简体中文](walkthrough.zh-CN.md) · [English capabilities](../capabilities.en.md) · [中文能力表](../capabilities.zh-CN.md)

**You** “After the rain stops, a night-shift shop clerk sees the sunrise for the first time.”

**Agent** “What if we hear one last drop, then see the morning through the clerk’s eyes? Who is this for?”

**You** “People going home from a night shift. I want a quiet ending.”

This is an offline rehearsal. All dialogue, revisions, jobs, media and screen results are fictional. Only the file checks in section 7 run here. You need no account or installation. The **CLI** notes name commands an agent could use later. They do not prove access.

The row IDs below refer to the two capability tables merged in [#12](https://github.com/makucut/skills/pull/12) at `22ef911`, unchanged in checkout `aae48d0`. Check installed help first. If a step is missing, stop and report the gap.

## 1. Decide what happens · C03

**Agent** “An outline is the story in a few lines. The rain ends. A stripe of gold falls across the counter. The clerk turns and sees a sunrise for the first time. Shall we keep that ending?”

**You** “Yes. Let the sunrise stay on screen.”

**Agent** “One unit groups this moment. Each shot is one uninterrupted view. Do these three views tell it?”

| ID | Time | Revision 1 · what we see | Reference pictures |
| --- | --- | --- | --- |
| S1 | 0–3 s | Drops cling to the wet shop window after the rain. | One still |
| S2 | 3–7 s | The clerk turns toward the light. | Start and end |
| S3 | 7–12 s | Hold on the clerk’s first sunrise. | One still |

**You** “Yes. Keep all three.”

**CLI** A real agent could use `create-work`, `upsert-unit` and `upsert-shot` with the required inputs in C03. Record each returned ID and revision. **Screen** Compare the outline and shot order in Studio. **Human** Approve the ending and sequence. **Unverified** No draft was created. The two numbered revisions here are teaching snapshots, not a prediction of how many saves a real draft needs.

## 2. Check whose draft it is · C01, C02

**Agent** “Do you want to keep practicing offline?”

**You** “Yes. Use the sample.”

**CLI** For an authorized session, `manifest` describes interfaces. Check identity with `whoami` and read the chosen draft with `get-work` and `state`. **Screen** Match the account, title and work ID in Studio. **Human** Choose the right draft. We use fictional `work-demo`, revision 1. **Unverified** Account and access. If authorization is missing, follow stop A below.

## 3. Choose pictures and sound before spending · C04

**Agent** “I suggest four reference pictures, the hum of the shop, one last drip and the caption ‘My first sunrise.’ May I use your cleared files only?”

**You** “Yes. No voiceover or music.”

**Agent** “A local provider may charge even when platform credits are zero. Optional platform work needs a separate quote. Do you approve any spending?”

**You** “No. Stop if anything would cost money.”

**CLI** For real files, C04 documents `upload-shot` for references and `upload-audio` for voice or background music. A metered action needs `quote` and approval of its scope, mode and price first. **Screen** Review the four pictures, separate audio and caption timing in Studio. **Human** Confirm rights and costs separately. Here we only describe the files. **Unverified** Media, sound placement, prices and provider access. No upload, generation or paid fallback occurs.

## 4. Watch and change just the middle · C05, C06

**Agent** “Imagine playing the unit and the full draft in Studio’s H5 preview. Which moment would you change?”

**You** “Only S2. Instead of turning, the clerk slowly looks up toward the light.”

**Agent** “The body stays still. The eyes rise from the counter. Keep the same four seconds?”

**You** “Yes. Leave the window and sunrise alone.”

**CLI** Read with `get-work`. For a real edit, target the work, unit and S2’s actual shot ID in `patch-shot` with the current revision and JSON change. Read again. Compare `state` and `preview-manifest` with the saved draft. **Screen** Review S2’s start and end, then play the unit and whole draft again. **Human** Approve only the new action. **Unverified** A text edit does not establish that pictures changed or playback works. Check timing and media references for all three IDs before requesting any new media.

Compare [the first S2](before/S2.txt) with [the revised S2](after/S2.txt). In simulated revision 2, S1 and S3 keep their IDs, timing and text. Section 7 tests that claim for the text files.

## 5. Confirm the handoff · C07

**Agent** “The list reads wet window, slow upward glance, first sunrise. May I prepare revision 2 for the editor?”

**You** “Revision 2 only. Keep it private.”

**CLI** After approval, a real handoff could use `export-video-pack --work-id work-demo --revision 2`, then `wait-job` with the returned job ID. Download privately only after success. **Screen** Compare the approved Studio revision with the downloaded work and shot list. **Human** Reject an old S2 even if the filename says “final”. **Unverified** No export, archive, playback or sharing here.

Open the [simulated inventory](pack-inventory.txt). Check the work ID and revision, all shot IDs and times, S2’s two references, the sound track and the subtitle cue at 7–12 seconds. Compare each actual file to the manifest’s digest and to the approved version. A matching pack manifest alone could still describe an older draft. The lesson hashes cover only the six text files.

## 6. Three reasons to stop

| Situation | What the agent does | What you decide |
| --- | --- | --- |
| A · No authorization · C01 | Stop before accessing the draft. After access approval, sign in to Studio and open Account & Credits → Agent Delegation. Choose site, expiry, work scope and modes. Enter the token privately at the terminal prompt for `connect`. Check `whoami`. | Confirm the identity before continuing. Never paste secrets into chat. |
| B · Stale revision · C06 | On `409 REVISION_CONFLICT`, keep the proposed S2 text. Read the latest draft. Suppose a collaborator corrected the title. Keep that correction and merge only the S2 action. | If S2 also changed, choose the wording first. Use the newly read revision for the approved edit and record the returned revision. Do not force the sample number 2. |
| C · Pending reconciliation · C08 | For `pending_reconcile`, retain fictional ID `job_sunrise_07`. Stop. Check the existing job with `get-job`. | Check Recent Jobs in Studio together. Keep any local result. Zero resubmissions and no switch to paid work. |

## 7. Replay the file checks offline

From `docs/creator/sunrise/`, run the following in a terminal. A SHA-256 digest is a fingerprint of the file’s bytes. Compare the digest columns by shot ID, ignoring the directory names.

```sh
shasum -a 256 -c before.sha256
shasum -a 256 -c after.sha256
awk '{id=$2; sub(/^.*\//,"",id); if (NR==FNR) old[id]=$1; else print id, (old[id]==$1 ? "same" : "changed")}' before.sha256 after.sha256
sed 's|before/|after/|g' before.sha256 | shasum -a 256 -c -
```

Expect three `OK` lines for each list, then `S1.txt same`, `S2.txt changed`, `S3.txt same`. The last command deliberately checks revised files against the old list. Only `after/S2.txt` should say `FAILED`, with exit status 1. Reject that stale handoff. If either positive check fails or a neighbor changed, stop and compare the files before proceeding.
