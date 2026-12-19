# Minecraft HUD reconstruction

Always apply this rule to every HUD, including partial overlays and revisions. Never invent, approximate, redraw, trace, sample from the reference, or substitute any HUD art. Use the matching installed Minecraft resources or a verified version-matched Mine-imator library. Report the exact missing ID, version and source checked if unavailable. Stop the affected composition. Never silently omit a requested element.

## One screen-space pass

1. Confirm version, GUI scale, active slot (zero-based), inventory and counts, status values, level and progress from evidence. Keep unknowns explicit. Keep held objects in the native scene. Export the clean scene at final dimensions after all lighting, grading and supersampling. Preserve that export and the editable project.
2. Use the existing native resolver and PowerShell drawing functions below. Copy the example state into work and replace the test values. Use null for empty slots. Use an integer scale and even canvas width. For additional flat 16x16 inventory sprites add matching item/<id> texture selectors to a working copy of the manifest. Verify each item model uses that sprite in the GUI. Never flatten a 3D item, substitute a block face, or improvise glint, durability or a missing state.
3. Run from the task directory in PowerShell 7 with fresh paths. Check resolver success before composition.

~~~powershell
$skill="$HOME/.agents/skills/mine-imator-thumbnail"
node "$skill/scripts/thumbnail.mjs" assets-get --native "$skill/assets/hud-assets.json" > work/hud-receipt.json
if ($LASTEXITCODE) { throw 'HUD asset resolution failed' }
& "$skill/scripts/compose-hud.ps1" -Receipt work/hud-receipt.json -State work/hud-state.json -Scene work/clean.png -Output outputs/thumbnail.png
~~~

Omit -Scene for a transparent overlay at the same size. Use assets/hud-example.json as an unmodified test fixture only. The helper targets the verified installed Java 1.20.2 archive and standard static survival layout with a single health row. For other versions or unsupported states obtain verified resources and layout metrics first. Report unsupported cases. Never reuse this pack across versions by default.

## Placement and acceptance

Use final screen pixels with one common integer multiplier, nearest-neighbor sampling, original RGBA and source-over blending. No camera parenting, depth projection, lighting, shadows, fog, perspective, scene filters or subsequent resizing. Coordinates below are GUI units from bottom center, positive down.

- Place the 182x22 frame at (-91,-22), 24x23 selection at (-92+20i,-23), and 16x16 icons at (-88+20i,-19). Right-align counts above one to item X+17 at item Y+9 with a one-unit shadow.
- Use the verified ASCII sheet, digit cells 0x30 through 0x39, 8x8 with six-unit advance. Use glyph alpha for the game's text colors, shadow and level outline.
- Place ten 9x9 heart containers and food backgrounds at Y=-39, from X=-91 and X=82 inward at eight-unit intervals. Layer the correct fills. Armor starts at (-91,-49) when equipped. Place XP background at (-91,-29), clip progress from the left to floor(183 times progress) capped at 182 and center level text at Y=-35.
- Inspect final pixels and thumbnail readability. Verify selection bounds, slot centers, count anchors, icon layering, transparent margins and uniform texel blocks. Retain state, manifest, source hashes, receipt and clean render for reproduction. Deliver the composite alongside the clean native deliverables.
