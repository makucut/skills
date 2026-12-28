# Attach and verify shot sound effects

Use an authorized editable work and a rights-cleared local effect. These commands use no platform credits. Keep the master track, timing, frame prompts and camera unchanged. Never publish or unfreeze a work for this test.

## 1. Identify the target

Set W to the work ID. Read the work, identify the unit U and shot S by ID and save the original shot, assetIds, master file ID and revision. Stop on frozen targets or conflicting edits. Run the steps individually. Refresh REV from get-work before each write, comparing against the expected state. If a write times out, read back before retrying.

```bash
mc() { node "${SKILL_DIR}/scripts/makucut.mjs" "$@"; }
mc get-work --work-id "$W"
```

## 2. Create and upload

Reuse an existing ready SFX card if it already matches. Otherwise use a new card. Example for a six-second WAV (use the actual file duration in milliseconds). Each effect must be at most 30 seconds and 20 MiB. See [media formats](work-format.md).

```bash
mc create-asset --work-id "$W" --revision "$REV" --json '{"kind":"sfx","name":"Rain","sfxMeta":{"durationMs":6000,"triggerNote":"At shot entry","loop":false}}'
mc get-work --work-id "$W"
```

Set A to the returned asset ID and refresh REV. Use upload-asset for effects. Uploading a new master would change the work.

```bash
mc upload-asset --work-id "$W" --asset-id "$A" --revision "$REV" --role audio --file ./rain.wav
mc get-work --work-id "$W"
```

Check that A is ready with an audio file. Repeat for additional effects only when requested.

## 3. Schedule on one shot

Write the complete desired soundEffects array with patch-shot. Leave assetIds, camera, frames, visual prompts, timing and master untouched. Read the old list first and merge any cues to keep. Omit soundEffects for no change. Send [] to clear it. Without an explicit list, ready SFX in assetIds play from shot entry. An explicit list replaces that fallback. A file can play more than once.

Example for a shot lasting at least 6000 ms. Set A and B to real ready rain and thunder IDs. This example replaces the list on an empty shot. Adapt to the actual shot length. Refresh REV.

```bash
PATCH=$(node -e 'console.log(JSON.stringify({soundEffects:[
  {assetId:process.argv[1],startMs:0,durationMs:6000,volume:0.25,fadeInMs:500,fadeOutMs:800,loop:true},
  {assetId:process.argv[2],startMs:2200,durationMs:3000,volume:0.65,fadeInMs:100,fadeOutMs:1200,loop:false}
]}))' "$A" "$B") &&
mc patch-shot --work-id "$W" --unit-id "$U" --shot-id "$S" --revision "$REV" --json "$PATCH"
mc get-work --work-id "$W"
mc preview-manifest --work-id "$W"
```

- assetId is required. Times are integer milliseconds relative to **shot entry**. startMs defaults to 0. durationMs is positive and defaults to the remaining shot. Keep the whole cue inside the shot.
- volume is linear gain from 0 to 1 (default 0.35). fadeInMs and fadeOutMs default to 0. Their sum cannot exceed durationMs. loop defaults to the card setting or false. A one-shot ends at file end. Set its duration within the actual file length for matching fades. triggerNote is descriptive only.
- Check revision, unchanged frame and master IDs, adjacent shots, original visual references and the saved list. Match each preview soundEffects entry to the expected assetId and audio.status ready. Stop on an error, stale revision or unexpected review. Never regenerate pictures to repair audio.
- Listen in Studio. Check the entrance, overlapping effects, seek, pause, replay and mute. For an existing live watch link reload after saving. Only visible shots are included. The **entire referenced SFX file** can be retrieved by viewers. Use cleared standalone clips. A wall snapshot stays pinned until an authorized operator selects the new revision. Do not publish or activate a revision for a test.

## 4. Verify the handoff

Use the updated CLI and a fresh output path. Confirm export rights, selected media and timing first. Run these in order, stopping on any error. Local rendering needs FFmpeg and ffprobe.

```bash
mc export-video-pack --work-id "$W" --revision "$REV" --json '{"includeRawAudio":true,"includeSubtitles":true}' --out ./video-pack.zip
mc export-review-mp4 --pack ./video-pack.zip --out ./review.mp4
```

The first command waits and saves the ZIP. Without --out it returns the job. On timeout inspect the job before retrying. In render-manifest.json verify sourceRevision and audioMix.soundEffects. Each entry contains shotId, assetId, path, sha256 and playback parameters. Here startMs is on the **render timeline**, already including shot start. Use once. Preserve the separate master. Resolve the files relative to the ZIP root, verify hashes, loop or trim each cue, apply linear gain and fades, delay to startMs and mix alongside the master. A missing list means no scheduled effects. Check the result against Studio, especially cut boundaries. Report the ZIP and MP4 paths, tested revision, audible timing and any differences. The MP4 is a local review copy.

### Still-frame handoff for paired frames

For a video-mode shot without a usable clip, a full export can require explicit approval to use stills. With that approval, use the actual shot IDs in source order and current audioVersionHash from get-work. Example for one selected shot:

```bash
OPTIONS=$(node -e 'console.log(JSON.stringify({includeRawAudio:true,selection:{shotIds:[process.argv[1]],audioVersionHash:process.argv[2],media:"stills",acceptedStillIds:[],fps:24}}))' "$S" "$AUDIO_HASH") &&
mc export-video-pack --work-id "$W" --revision "$REV" --json "$OPTIONS" --out ./stills.zip
mc export-review-mp4 --pack ./stills.zip --out ./stills-review.mp4
```

Verify shots[].artifactPath and shots[].endFramePath against the selected media and the actual ZIP files. An end frame is optional. A selected end frame needing review must be reviewed by the author. The local MP4 dissolves between a still pair near two thirds of the shot. It uses the video when supplied. Browser camera motion and blur may differ. A selected pack retains source timeline positions. Use the selection manifest for external conforming of non-contiguous cuts. The author pack is separate from a public reference-materials archive and does not change which end frames are shared.
