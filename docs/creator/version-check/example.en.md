# Can I review my draft now?

[简体中文](example.zh-CN.md)

Each dialogue uses the fictional draft `work-demo`. The check is for the CLI installed on the creator's machine. [Present](present.txt) and [missing](missing.txt) are simulated excerpts based on the [public help in `makucut.mjs`](../../../skills/makucut-creator/scripts/makucut.mjs) at revision `98f0558`. The omission in the second excerpt was made for this example. It does not describe a released version. See the [Creator guide](../../../skills/makucut-creator/SKILL.md) for authenticated Studio preview.

## 1. Help lists both commands

**Creator** “Can I review my draft now?”

**Agent** “Your installed help lists `state` and `preview-manifest`. With your current access, I can inspect readiness and the preview manifest for `work-demo`. The manifest lists playback inputs. Open this same draft in Studio and play its H5 preview to confirm the shots and sound.”

**Evidence and next step** The [simulated excerpt](present.txt) contains both usage lines. In a real session, check the result of `state --work-id work-demo` and `preview-manifest --work-id work-demo` for access or blockers before asking the creator to play it. Record playback only after the creator reports what they saw and heard.

## 2. Help only lists `state`

**Creator** “Can I review my draft now?”

**Agent** “This installed help lists `state`. Access to the preview-manifest command is unverified for this installation. Let's check the full installed help and the version shown by your installation, then open the same draft in Studio's documented H5 preview if you have access.”

**Evidence and next step** The [simulated excerpt](missing.txt) has the `state` line only. `state --work-id work-demo` can help identify blockers when the installation and access are confirmed. Use Studio for the playback check.

## 3. No installed help is available

**Creator** “Can I review my draft now?”

**Agent** “I haven't verified your installed commands. If you can access the installation, run its `--help` locally and share just the relevant usage lines, or the version shown by your launcher or installer. Remove account details, tokens, local paths and private URLs. If you already have access to this draft in Studio, open its H5 preview to check playback.”

**Evidence and next step** No local help or version is available in this simulation. Wait for a sanitized excerpt before advising a CLI command. A documented Studio preview remains an option for an authorized creator. No successful playback or live access has been established.
