# Director handoff template

Use the same blank handoff for any director. The author may supply plain text. Creator handles the mapping. Share only authorized material. Never send credentials.

| Input | Fill from the selected brief |
|---|---|
| Author or Skill and version, if known | |
| Target work, unit or shot | |
| Creator requirements and exact prompt text | |
| Optional style, source, scope and overrides | |
| Unmapped wording and reason | |

Leave unspecified creative choices blank here. In exported JSON preserve unchanged fields, use only allowed values and request missing required inputs. Do not paste empty placeholders over a work. The files below are for the mapping step.

> Return original.md, outline.json, units.json, shots.json and unmapped.md. Keep every selected line verbatim. Start each JSON from its full exported document. Preserve untouched layers and rows. Do not save, generate or delete. Record the actual method and version, or mark manual interpretation.

## original.md

- Method and version, source, selected take and non-negotiable wording
- Additional author notes, if supplied
- Per unit and shot ID — exact visual text, subject continuity, lyric cue, timing, cut rationale, asset IDs

## Three JSON documents

Synthetic snapshots for offline practice only. All IDs and versions below are placeholders. Replace the documents with actual exports before editing. Use treatment for the concept, unit visual for the look, shot params for camera and lighting. For a card use its available field, level, id and version. Use custom text when chosen explicitly. Preserve inherit, off and unset choices. A still has only startFrame. Static video uses motionType static without action or endFrame. For action video write all three parts. Use absolute milliseconds.

### outline.json

```json
{
  "schemaVersion": 1,
  "workId": "wrk_demo0001",
  "expectedRevision": 6,
  "audioVersionHash": "aaaaaaaaaaaaaaaaaaaaaaaa",
  "catalogVersion": "demo",
  "scope": "outline",
  "data": {
    "treatment": {
      "kind": "mv",
      "conceptSummary": "窗上雨滴，远山如墨。",
      "visualMotifs": [
        "窗",
        "山"
      ]
    }
  }
}
```

### units.json

```json
{
  "schemaVersion": 1,
  "workId": "wrk_demo0001",
  "expectedRevision": 6,
  "audioVersionHash": "aaaaaaaaaaaaaaaaaaaaaaaa",
  "catalogVersion": "demo",
  "scope": "units",
  "data": {
    "units": [
      {
        "id": "uni_demo0001",
        "order": 0,
        "title": "窗前",
        "outline": "由近到远",
        "script": "指尖碰到水珠。",
        "audioStartMs": 0,
        "audioEndMs": 12000,
        "assetIds": [
          "ast_demo0001"
        ],
        "visual": {
          "color": {
            "mode": "custom",
            "text": "灰蓝色"
          }
        }
      }
    ],
    "deleteIds": []
  }
}
```

### shots.json

```json
{
  "schemaVersion": 1,
  "workId": "wrk_demo0001",
  "expectedRevision": 6,
  "audioVersionHash": "aaaaaaaaaaaaaaaaaaaaaaaa",
  "catalogVersion": "demo",
  "scope": "shots",
  "data": {
    "shots": [
      {
        "id": "sht_demo0001",
        "unitId": "uni_demo0001",
        "order": 0,
        "startMs": 0,
        "endMs": 4000,
        "productionMode": "still",
        "visualNotes": "窗框上的水珠",
        "assetIds": [
          "ast_demo0001"
        ],
        "params": {},
        "framePrompts": {
          "startFrame": "窗框上的水珠"
        }
      },
      {
        "id": "sht_demo0002",
        "unitId": "uni_demo0001",
        "order": 1,
        "startMs": 4000,
        "endMs": 8000,
        "productionMode": "video",
        "visualNotes": "指尖轻触玻璃",
        "assetIds": [
          "ast_demo0001"
        ],
        "params": {
          "camera": {
            "mode": "custom",
            "text": "pan_right"
          }
        },
        "framePrompts": {
          "motionType": "action",
          "startFrame": "指尖轻触玻璃",
          "action": "雨水顺着指尖滑下。",
          "endFrame": "水珠停在窗沿。"
        }
      },
      {
        "id": "sht_demo0003",
        "unitId": "uni_demo0001",
        "order": 2,
        "startMs": 8000,
        "endMs": 12000,
        "productionMode": "still",
        "visualNotes": "山脊渐亮",
        "assetIds": [
          "ast_demo0001"
        ],
        "params": {},
        "framePrompts": {
          "startFrame": "山脊渐亮"
        }
      }
    ],
    "deleteIds": []
  }
}
```

## unmapped.md

| Shot ID | Original wording | Missing field or reason | Sidecar location | Risk and next decision |
|---|---|---|---|---|
| Second shot | Hold one beat after the lyric | No separate lyricCueIds or intent in v1 | original.md | Check cut by hand |

Do not add arbitrary keys. Sidecar text is not saved by apply-table. Keep story explanations out of image prompts.

## Verify the handoff

Compare the original wording, the proposed fields and the re-export. Show any differences and check neighboring shots, timing and asset IDs. If an execution prompt is available, compare it separately. Otherwise mark it unverified. Count only re-exported fields as retained.

### Check generation inputs before rendering an MV

Set the work direction once. In the units table, set defaults in each row's `visual`, for example
`{"framing":{"mode":"custom","text":"medium two-shot"},"depthOfField":{"mode":"custom","text":"shallow"},"lighting":{"mode":"custom","text":"candlelight"}}`.
Use shot table `params` for exceptions. Use `{"mode":"inherit"}` to restore inheritance and `{"mode":"off"}` to suppress a default. Do not copy expanded display values back as overrides.

For each asset, use `prompt` for making the reference image (e.g. "empty room, no people, landscape") and `description` for continuity (e.g. "close white wall behind the window, bamboo shadows, desk against left wall"). Bind only the desired scene in shot `assetIds`. A unit may contain day and night sets.

With an active membership, run `reference-prompts --work-id WORK --unit-id UNIT --shot-id SHOT --stage firstFrame` and repeat for `lastFrame` and `motion` where applicable. Compare the same revision. Check `targets[].prompt`, `effectiveSettings`, ordered `references` and `referencePolicy`. Open thumbnails only with authorized same-site access. Over-limit image requests are rejected. Video routes may omit the end frame. This read does not invoke a model. Recheck after edits or uploads. A manual generation override replaces the default prompt.
