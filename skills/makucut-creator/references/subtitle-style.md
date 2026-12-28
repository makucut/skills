# MV subtitle styling

Use the current Creator CLI with the authorized creator account. Confirm whether changing the live link is intended. A style is work metadata. It does not generate lyrics or run ASR. A saved change can immediately affect an existing live share. Catalog releases keep their pinned version.

## Inspect

Run from the Skill folder. Use a new private directory for output. Set W to the verified work ID.

```sh
mc() { node scripts/makucut.mjs "$@"; }
mc whoami
mc patch-work --help
mc get-work --work-id "$W" > before.json
jq '.work | {id,title,revision,subtitleStyle,units:[.units[].id],subtitles:.audioMaster.subtitles | {enabled,cues:[.cues[]|{id,startMs,endMs,text}]}}' before.json
REV=$(jq -er '.work.revision' before.json)
jq '.work|{subtitleStyle,audioMaster:{subtitles:{enabled:.audioMaster.subtitles.enabled}}}' before.json > restore.json
```

Stop if timed cues are missing. Confirm the text and timestamps separately. Preserve existing credits, media, motion, sound, sharing and pending reviews. Read the original style before replacing it.

## Templates

Save a chosen object as patch.json. This vertical example explicitly enables subtitles. Omit audioMaster to preserve the current visibility setting. Setting subtitleStyle alone does not turn captions on.

```json
{
  "subtitleStyle": {
    "fontFamily":"noto-serif-sc",
    "fontSize":0.062,
    "color":"#F3E8CF",
    "opacity":0.96,
    "writingMode":"vertical-rl",
    "letterSpacing":0.12,
    "lineHeight":1.4,
    "position":{"x":0.9,"y":0.12,"anchor":"top-right"},
    "shadow":{"color":"#161C24","blur":6,"x":0,"y":2},
    "enter":{"effect":"blur_fade","durationMs":650},
    "exit":{"effect":"fade","durationMs":400}
  },
  "audioMaster":{"subtitles":{"enabled":true}}
}
```

Horizontal with outline and gentle lift

```json
{"subtitleStyle":{"fontFamily":"sans","fontSize":0.054,"fontWeight":"bold","color":"#FFFFFF","stroke":{"color":"#141414","width":3},"enter":{"effect":"rise","durationMs":260},"exit":{"effect":"fade","durationMs":180}}}
```

Handwritten, with characters revealed in sequence

```json
{"subtitleStyle":{"fontFamily":"ma-shan-zheng","writingMode":"vertical-rl","fontSize":0.07,"enter":{"effect":"typewriter","durationMs":900},"exit":{"effect":"blur_fade","durationMs":350}}}
```

## Adjust

- Fixed fontFamily options are sans (system), noto-serif-sc and ma-shan-zheng. The two site fonts load on demand. Missing characters use local fallback. No font uploads, external URLs, CSS or HTML.
- fontSize is 0.02–0.12 of the shorter frame dimension (default 0.055, minimum 10 display pixels). fontWeight is normal or bold. color uses #RRGGBB. opacity is 0–1. letterSpacing is 0–0.5 em and lineHeight is 1–2.
- writingMode is horizontal-tb or vertical-rl. Position x and y range from 0 to 1 from top left. Set anchor to top-left, top, top-right, left, center, right, bottom-left, bottom or bottom-right. Keep text inside the picture. Default positions are bottom center for horizontal and upper right for vertical.
- stroke width is 0–6. shadow blur is 0–20, optional x and y offsets are −20 to 20. Measurements use a 1080-pixel short side. Use shadow null to disable.
- enter and exit each take effect (none, fade, blur_fade, rise, typewriter) and durationMs (integer 0–5000). Combined transitions shrink to at most 80% of each cue. Reduced motion disables transitions. Typewriter uses the cue clock without vocal alignment.
- Optional units and cues are maps keyed by actual IDs from get-work. Each value overrides individual fields. The cue wins over the unit, then the work. Nested values such as position replace as a whole. For unbound cues the original cue start chooses the unit. Example using IDs already verified in before.json and a template in patch.json

```sh
jq --slurpfile w before.json '.subtitleStyle.units[$w[0].work.units[0].id] = {"color":"#FFF1CE"} | .subtitleStyle.cues[$w[0].work.audioMaster.subtitles.cues[0].id] = {"color":"#FFFFFF"}' patch.json > customized.json
```

## Apply and verify

Review the exact file, using customized.json instead if desired. The style is replaced in full. To clear only the style use `{"subtitleStyle":null}`. Use restore.json only after checking the latest revision and confirming restoration. On conflict re-read and merge. Never replay an uncertain write.

```sh
mc patch-work --work-id "$W" --revision "$REV" --json-file patch.json
mc get-work --work-id "$W" > after.json
jq -e --slurpfile p patch.json '.work.subtitleStyle == $p[0].subtitleStyle' after.json
jq -e --slurpfile b before.json '.work.audioMaster.subtitles.cues == $b[0].work.audioMaster.subtitles.cues' after.json
```

Verify Studio preview and the authorized H5 link with subtitles enabled. Check portrait and landscape, bright and dark frames, long lines, line breaks, pause, seek, replay and the CC switch. Check the selected font after loading. Never change sharing or approve media for this check.

For an authorized [video pack](shot-sfx.md), includeSubtitles defaults to true. Check render-manifest.json subtitleStylePath, subtitle-style.json (author settings and per-cue resolved styles with pack timestamps), subtitles.srt (timing and text), and subtitles.ass (approximate positioning, font, outline and fades). Install matching fonts in the editor. ASS approximates vertical text as stacked characters. It simplifies motion and escapes formatting characters. Preserve JSON for exact settings. Review MP4 and server rendering do not burn these custom styles in v1.
