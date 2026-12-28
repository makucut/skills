# Creative credits for an MV

Ask which names and roles may be public. Use the adopted work and production notes to confirm who directed, designed the look, produced music, generated images, edited, mixed sound and delivered the film. Include people, models, tools, Skills and production studios only where credited by the creator. Never copy example names as actual contributors. A live link can show these changes immediately, even for a partial share. Do not include private names, keys, logs or hidden scene details.

## Read and prepare

Run from the installed Skill directory with an authorized creator profile. Set WORK to the verified work ID. Use a fresh private directory. These examples use jq.

```sh
CLI=scripts/makucut.mjs
node "$CLI" whoami
node "$CLI" get-work --work-id "$WORK" > before.json
jq '.work | {id,title,revision,credits}' before.json
REV=$(jq -er '.work.revision' before.json)
jq '{credits:.work.credits}' before.json > original.json
```

For a first credit list, save an edited version of this fictional example as patch.json. Keep the outer credits key. Names and roles are single-line text up to 100 and 60 characters. Supply 1–64 entries in display order. Repeat a role for multiple contributors. Valid types are human, ai, tool, skill and platform. Optional production is up to 100 characters.

```json
{
  "credits": {
    "production": "Example Studio",
    "contributors": [
      {"role":"Director","name":"Example creator","type":"human"},
      {"role":"Storyboard","name":"Example model","type":"ai"},
      {"role":"Editing and delivery","name":"Makucut Studio","type":"platform"}
    ],
    "effort":{"tokens":12345,"basis":"measured","scope":"Storyboard text only, input and output, three passes"}
  }
}
```

Omit effort unless approved and supported. Use measured for a positive integer from usage records, estimated for a documented estimate. State coverage and exclusions in scope (1–160 characters). Count overlapping agent runs and cached input only once. Keep separate image, video, audio and monetary costs out of this token count. This is a creator report, never a platform invoice.

## Edit, append or clear

The entire credits object is replaced. For existing credits edit a copy of original.json, or append with this example after replacing the placeholders. This preserves existing production and effort.

```sh
jq '.credits.contributors += [{"role":"Sound design","name":"Example editor","type":"human"}]' original.json > patch.json
```

Omit credits from unrelated changes. Only use `{"credits":null}` to clear on explicit request. Review the exact diff before writing. On conflict read again, merge and confirm. Never blindly retry or restore another revision.

```sh
node "$CLI" patch-work --work-id "$WORK" --revision "$REV" --json-file patch.json
node "$CLI" get-work --work-id "$WORK" > after.json
jq -e --slurpfile p patch.json '.work.credits == $p[0].credits' after.json
```

Verify timing, frames, sound and pending reviews stayed unchanged. On an authorized live link open Credits, return to the film and check the end card and replay. Pinned catalog versions keep their original credits. Do not publish or change sharing to test.

## Hand off for editing

For an authorized export use export-video-pack with the latest revision and approved selection (see [pack workflow](shot-sfx.md)). Compare credits.json and render-manifest.json credits to the readback. Import credits.txt as editable end titles. The production pack includes work-level credits even for selected shots. The review MP4 does not burn titles or change duration. A work without credits omits the files.
