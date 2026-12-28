# External director → editable MV tables v1

Accept the selected brief from any directing Skill or a human author. Map it to the existing format without adding a default aesthetic. For a new MV, follow [work setup](work-format.md) first. This edit path assumes an authorized MV draft with a master track, confirmed timing, a unit and shots. For empty shot tables see [the guidebook](guidebook.md). Keep exports private and never pass credentials to a director. No generation is required for this edit.

## 1. Capture a baseline

Set CLI to the installed scripts/makucut.mjs and W to the chosen draft ID. Use an already connected, authorized CLI. Stop on any command error. Check the site and owner before continuing.

```sh
: "${CLI:?set the CLI path}" "${W:?choose the draft}"
node "$CLI" mv-presets --locale zh-CN
node "$CLI" get-work --work-id "$W"
```

Require mvTables.schemaVersion 1, catalogVersion and available cards. Check the timeline and asset IDs against the work. Export complete documents, not the response wrapper.

```sh
for scope in outline units shots; do
  node "$CLI" export-table --work-id "$W" --scope "$scope" --select document > "base-$scope.json" || exit 1
  cp "base-$scope.json" "$scope.json" || exit 1
done
```

Require the same workId, expectedRevision, audioVersionHash and catalogVersion across exports. If incomplete or inconsistent, stop and resolve the draft first.

If the owner already supplied one complete current shots export, copy it to shots.json for a shots-only preflight. You cannot infer cross-layer consistency from that file. Empty assetIds are valid for unbound shots. Leave them empty and do not claim asset retention without a bound example.

## 2. Fill the [handoff template](external-creative-template.md)

Keep the export unchanged. Map only approved changes in a copy. For example, to edit one action prompt, find one action shot by stable ID and change only data.shots[i].framePrompts.action in shots.json. Keep every row, order, unitId, absolute times, assetIds and version fields. Keep deleteIds empty. Do not replace missing choices with guesses. Never use the example IDs on a site.

For alternatives, make a separate copy per candidate. Preflight each changed document against that same baseline. Return unchanged layers without submitting them.

```sh
node "$CLI" preflight-table --work-id "$W" --json-file shots.json > review.json || exit 1
cat review.json
```

For example, a change to the second shot can return a single diff path `/data/shots/1/framePrompts/action`, only its unit and shot IDs, empty mediaIds and reviewStages containing `storyboard`. This flags a review, not a request to generate video. A direction such as “pause one beat” is stored as text and does not enforce playback timing.

**Human stop.** Compare diff paths and values with the original, identify rows by ID, review impact.unitIds, shotIds, mediaIds and reviewStages. Require canApply true, no issues and a changeDigest. Stop for extra edits, removals, unexpected invalidation, cost, version mismatch or missing data. NO_CHANGES needs no write. Preserve pending review flags. Report the exact proposed text and ask for approval.

## 3. Save only the approved candidate

Only after explicit approval for this draft and diff, prepare confirmed.json using the exact preflight input and returned digest. Do not edit either. Set K to a unique 8–128 character request key using letters, digits, underscores or hyphens.

```sh
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const read = name => JSON.parse(readFileSync(name, 'utf8'));
const document = read('shots.json');
const {canApply, issues, changeDigest} = read('review.json');
if (!canApply || issues.length || !changeDigest || document.data.deleteIds.length) throw Error('Stop and review');
writeFileSync('confirmed.json', JSON.stringify({document, changeDigest, confirmed:true, confirmedDeleteIds:[]}), {flag:'wx'});
JS
```

```sh
: "${K:?set the approved request key}"
node "$CLI" apply-table --work-id "$W" --json-file confirmed.json --idempotency-key "$K"
```

If the outcome is unclear, inspect the saved revision and re-export before any retry. Never switch keys to repeat an uncertain request. On conflict, re-export, reapply only the intended edits and review again.

```sh
node "$CLI" export-table --work-id "$W" --scope shots --select document > readback.json
```

Check receipt revision and idMap, then compare the **whole** returned document with the approved input allowing only that revision and mapped IDs. Verify shot text including all three frame fields, modes, cards, assets, timing and untouched rows. Check the editable shot in Studio separately. A first-frame prompt alone cannot prove motion survived. Stop on any loss. For another edit start from fresh exports in a new directory.

For approved multi-layer work, repeat the same review cycle for outline → units → shots, one layer at a time. Re-export the next layer after each save, use real IDs from idMap and obtain a new digest and approval. Never transplant documents between works. Track unmapped text separately.

## Optional camera motion for MV stills

Use the existing shot table. No extra file is loaded by the player. To pan right, set only the target row's `params.camera` to this value, keeping all sibling fields and rows.

```json
{"mode":"custom","text":"pan_right"}
```

| Exact text | Camera |
|---|---|
| `static` | Hold the composition |
| `zoom_in` | Move closer |
| `zoom_out` | Pull back |
| `pan_left` | Look left (image moves right) |
| `pan_right` | Look right (image moves left) |

Omit camera on a new shot if unset. On existing shots keep any unchanged camera, including a card or legacy description. For a new custom choice, text is required. Use a single lowercase English value, without spaces. Keep creative prose in visualNotes. An action marked singleFrame requires zoom_in. Camera motion is separate from framePrompts.motionType.

Preflight the complete document. For example, `pan_rigth` on the second row should produce `canApply: false` and a motion issue at `/data/shots/1/params/camera/text`. Stop on any issue. Inspect media and review impact before approval. After saving, re-export and verify the exact camera. Do not edit live works for a playback test.

On supported Studio and WATCH builds a still moves over its shot duration. A four-second pan reaches its midpoint at two seconds. Video takes priority in WATCH. Reduced motion keeps the picture still. Old sites may accept arbitrary text or play a different effect. Confirm site support before relying on the result. This does not render motion into an export.
