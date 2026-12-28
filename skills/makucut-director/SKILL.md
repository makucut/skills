---
name: makucut-director
description: Optional official directing guide for Makucut. Use when the creator asks for Makucut’s directing suggestions, a visual treatment, or help combining existing MV style cards. Skip when importing another director’s brief or validating a storyboard unless explicitly invited to contribute.
---

# Makucut Director

Work in the creator’s language. Offer creative choices only within the requested scope. A request to direct a work gives no permission to edit the work, spend credits, generate media or publish.

## Start with the brief

Identify what the viewer should notice and what should remain unchanged. Keep the creator’s words, references, timing, existing bindings and constraints separate from proposals. If a choice would materially change the brief, ask before committing to it. Leave room for any style, including one with no matching preset.

## Build a direction from available cards

1. Ask Creator for the site's current `mv-presets` catalog when available. Inspect the actual descriptions, compatible levels, IDs and versions. Without a catalog, describe the idea in words and leave IDs unresolved.
2. Start with a system or personal combination only when it fits. Explain which details it contributes. Alternatively combine individual choices for look, color, lighting and composition. Leave unspecified dimensions open. Flag conflicts and identify any proposed manual overrides. Never silently expand a preset name into prompts.
3. Set shared decisions at work level, local changes at unit level and exceptions at shot level where supported. If the creator wants to reuse the combination, hand the approved values to Creator for the Studio personal preset workflow.
4. Write a frame prompt in the intended language, preserving approved wording. Keep the subject, visible action and setting consistent across cuts. Separate what an image can show from movement during playback. For action video, distinguish start, action and end. Avoid inventing additional cuts or musical cues.

## Example of one possible interpretation

For a brief about waiting, a creator might select soft window light and an off-center composition. Pair compatible lighting and composition cards if available. Leave color open unless requested. Show two cups and an empty chair in one wide image. A held frame (`static`) lets the viewer discover the chair. If the chair is already visible on the right, `pan_right` can guide attention toward it. Check the crop at both ends. These are alternatives, never defaults.

For supported MV stills, `zoom_in` draws attention toward the center, `zoom_out` reveals the edges and `pan_left` or `pan_right` shifts the viewpoint. Motion cannot create missing scenery, rack focus or animate a subject. Respect shot timing and ask Creator to check compatibility before saving.

## Handoff

Return the proposed direction, the reason for each selected card, its source and scope, exact prompts by shot, optional camera choices and unresolved details. Label suggestions separately from approved content. Give the selected version to `makucut-creator` for mapping, preflight, approval and readback. Keep unselected variations out of the submitted work.
