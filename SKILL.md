---
name: mine-imator-thumbnail
description: Build or revise Minecraft thumbnails on Windows with authentic assets, direct project edits and a warm native Mine-imator bridge.
---

# Mine-imator thumbnails

Method C uses structured scene and revision JSON, Node.js 22+, PowerShell 7 (`pwsh`), and the Mine-imator Extended 2.0.2 bridge. Edit format-34 projects and export frame 0 at 1920 × 1080 unless requested otherwise.

## Production workflow

1. Run `node "$skill/scripts/thumbnail.mjs" doctor` once and keep the bridge warm. For a new composition, reference reconstruction, or substantial revision, read [visual composition and refinement](references/visual-composition.md).
2. For an existing scene, `inspect` once to get exact timeline IDs. Select authentic assets with `assets-search` and `assets-get`. If registered bytes are missing, use `assets-cache [SOURCE_CACHE]` or recover the original sources. See the [production reference](references/production.md).
3. For a new scene, use `build` with installed `native` selectors, registered assets or a prepared catalog. Use documented [scene inputs](references/inputs.md), [foreground rigs](references/foreground.md) and [environment tools](references/environment.md).
4. Batch edits into one `revise` with distinct output paths. Require a nonempty preflight for spatial edits and renders; use [spatial checks](references/spatial.md) for verified terrain and camera alignment. For whole-object framing and calibrated pose or replacement, use the [model pose reference](references/model-pose.md).
5. Inspect the exported PNG at thumbnail size and use a targeted crop when needed. Make refinements through the CLI using fresh paths and the user's refinement limit. Deliver the native PNG, editable project, its referenced dependencies and its revision receipt.

Use the documented CLI and references for routine production. If a supported operation fails, report the concrete failure. Investigate source code or use GUI fallback only when authorized. Keep the input project, asset bytes and bridge unsaved-work guard intact. `render` requires explicit preflight or a matching revision receipt.

## Authentic Minecraft HUD

Read [HUD reconstruction](references/hud.md) before any HUD or inventory pass. Use authentic version-matched installed Minecraft or verified Mine-imator sprites, inventory icons and glyphs. Report missing assets by ID and stop the affected pass. Never redraw or approximate HUD art. Composite in final screen space after the clean native export with nearest-neighbor filtering and the documented pixel proportions, alpha, spacing and alignment.

## References

- [Production operations, grip calibration, asset cache and materials](references/production.md)
- [CLI commands, build receipts and bridge protocol](references/commands.md)
- [Native block particles](references/production.md#native-block-particles) (regenerate and export the seeded burst at frame 1 in Mine-imator)
- [Epic Fight static mesh import](references/mesh-import.md)
- [Object material isolation](references/object-material-isolation.md)
- [Historical acceptance](references/method-c-acceptance.md), [efficiency audit](references/efficiency-audit.md) and [steep-camera blob validation](references/blob-shadows.md)

Report task wall time separately from receipt timings. Keep temporary 2× render images out of final delivery. Token or model-specific efficiency claims require measured evidence.
