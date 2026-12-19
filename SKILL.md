---
name: mine-imator-thumbnail
description: Build or revise Minecraft thumbnails in Mine-imator on Windows using authentic models, cached assets, direct project revisions and a warm native rendering bridge.
---

# Mine-imator thumbnails

Default production architecture is **Method C: direct project-file edits plus the existing Extended rendering bridge**. Use Node.js 22+ and PowerShell 7, Mine-imator 2.0.2 / format 34, 1920×1080 unless requested otherwise. Preserve authentic models, textures and imported worlds; Blockbench is optional.

For a new composition, reference reconstruction, or a substantial visual revision, open [Visual composition and refinement](references/visual-composition.md) before choosing scene values. Use the brief to set priorities, the CLI for projection and placement math, and the exported image to judge the result.

## Mandatory Minecraft HUD policy

For any HUD or inventory overlay read [HUD reconstruction](references/hud.md) first. Never invent, approximate, redraw or substitute HUD art. Require authentic version-matched installed Minecraft or verified Mine-imator GUI sprites, inventory icons and Minecraft glyphs. Report missing assets by ID and stop the affected pass. Preserve pixel proportions, colors, alpha, spacing, slot and count alignment. Composite only in final screen space with nearest-neighbor filtering using the documented procedure. This HUD pass follows the clean native export and is independent of all scene effects.


## Production mode: fixed execution protocol

1. Set `$skill`, run `doctor` once and retain the result. Keep the engine running between renders.
2. Existing scene: `inspect` once to select exact IDs. Search the registry for assets. Write one revision JSON and run `revise` once with the output PNG path. All positioning, grip math, texture replacement and blob construction belongs in this CLI.
3. Inspect the exported PNG at thumbnail size and use a targeted crop when details are unclear. Revise a visible discrepancy through the supported CLI and respect the user's refinement limit. Use new output paths. Deliver the native export.
4. In routine production, do not read implementation/source code, investigate engine internals, recursively search the filesystem, calculate geometry manually, write ad hoc Node/Python scripts, or use GUI interaction. Use `help` or the relevant command reference for missing syntax. If a documented capability fails or an asset is missing, report the concrete failure; switch to development/investigation only when authorized. Do not silently launch a GUI fallback.
5. Keep source projects intact. The validator supports native `parent:"root"` and legacy empty parents, while rejecting actual missing parents/cycles. Render refuses unsaved work and PNG overwrites; do not bypass the unsaved guard. `revise` defaults to a distinct new project path and preserves sibling terrain/model/texture dependencies.
6. Build new scenes from the installed vanilla pack with `native` selectors. Add a prepared catalog when the scene uses `asset` selectors for custom models or assets with calibrated grips. Use `repeat` and `corner` on native blocks for grid-aligned terrain, and `scenery.file` for existing `.schematic` or `.blocks` builds. Reuse composition presets and cached `build`. Run conversion for changed custom sources and apply production revisions afterward where needed.
7. Include a nonempty `preflight.subjects` list for terrain, camera, framing and subject edits, including project-only revisions and raw spatial patches. Production rendering uses frame 0 and reruns the checks from explicit render options or a matching revision receipt. For terrain-dependent shots, use `spatial-query` to confirm the target cell, support and approach. Resolve failed requirements and unknown terrain before spending the comparison render. See [spatial alignment and preflight](references/spatial.md).

## Exact routine commands

```powershell
$skill='C:/Users/anonc/.agents/skills/mine-imator-thumbnail'
node "$skill/scripts/thumbnail.mjs" doctor
node "$skill/scripts/thumbnail.mjs" inspect 'outputs/Pig Hearts Rebuild/Pig Hearts Rebuild.miproject'
node "$skill/scripts/thumbnail.mjs" assets-search particle damage
node "$skill/scripts/thumbnail.mjs" revise 'outputs/Pig Hearts Rebuild/Pig Hearts Rebuild.miproject' "$skill/assets/pig-hearts-revision.json" 'outputs/Pig Hearts Revised/Scene.miproject' 'outputs/Pig Hearts Revised/thumbnail.png'
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render 'outputs/Pig Hearts Revised/thumbnail.png' -Output 'work/foreground.png'
# Rerender: retains production supersampling when the adjacent revision receipt is present.
node "$skill/scripts/thumbnail.mjs" render 'outputs/Pig Hearts Revised/Scene.miproject' 'outputs/Pig Hearts Revised/another.png'
```

This working Pig Hearts example runs from `C:/Users/anonc/Documents/Codex/2026-12-09/thu`. Choose fresh output paths. For other scenes, inspect once and change IDs in JSON. All commands emit JSON; `help` lists aliases. Full [production schema and examples](references/production.md) cover every operation.

A revision file contains `schema:1`, optional `size:[1920,1080]`, and an `operations` array:

```json
{
  "schema":1,
  "size":[1920,1080],
  "preflight":{"subjects":[{"id":"t15","allowCrop":true},{"id":"t138","allowCrop":true}]},
  "operations":[
    {"op":"orientWeapon","id":"t138","asset":"deserteagle","viewAim":{"side":"left","slopeDegrees":22.5,"depthRatio":1.7}},
    {"op":"texture","resource":"res_heart","asset":"minecraft/particle/damage"},
    {"op":"blobShadow","id":"t15","shadow":"t146","radius":[8,4],"opacity":0.42,"groundZ":0}
  ]
}
```

`orientWeapon` preserves the calibrated world grip and computes the model origin automatically. `viewAim` specifies projected barrel slope and foreshortening; `target` aims at an object; `rotationDelta` gives a local adjustment. `gripObject` plus `handAnchor` snaps to an arm. `placeCamera` attaches an object/group to the camera with `[screenRight,screenUp,depth]` coordinates and an optional model-local anchor. `transform`, `texture`, `blobShadow` and `castShadow` are also supported. Use a calibrated registry asset for held items; do not guess grip coordinates. See the production reference for single-operation `orient`, `place-camera`, `blob`, and `texture` CLI aliases.

For screen-space framing, inclination, face tilt, longitudinal twist and supported item-to-model replacement, use `poseModel` and `replaceItemModel` through `revise`. Require geometry for whole-object checks. Follow the [cuboid model pose and replacement reference](references/model-pose.md) for natural-language examples, axis conventions and rendered verification.

## Authentic assets and cached materials

`assets-search WORDS` searches the renderer’s installed vanilla pack and the custom registry. A native result supplies a `selector` for a scene's `native` field and lists supported states and defaults where applicable. `assets-get --native SELECTORS.json` accepts an array of selectors and returns variant details, body-part hierarchies, and exact cached PNGs with archive provenance. `assets-get ID` validates registered cache hashes and returns provenance, paths, metadata and calibration. `assets-import CATALOG.json` registers existing converted assets. `assets-add SPEC.json` registers a verified local model/texture and calibration.

```powershell
node "$skill/scripts/thumbnail.mjs" assets-search spruce log
node "$skill/scripts/thumbnail.mjs" build "$skill/assets/native-scene.example.json" 'outputs/Native Sampler/Scene.miproject'
'{"preflight":{"subjects":[{"id":"scene_pig"}]}}' | Set-Content 'work/native-sampler-render.json'
node "$skill/scripts/thumbnail.mjs" render 'outputs/Native Sampler/Scene.miproject' 'outputs/Native Sampler/Sampler.png' 'work/native-sampler-render.json'
```

See the [scene input reference](references/inputs.md) for native selectors, aliases, and mixed scenes.

The [terrain example](assets/terrain.example.json) uses repetitions of grass, dirt, stone, and stairs to build an editable foundation and recessed area. The [scenery example](assets/scenery.example.json) imports a bundled fixture. Keep staged scenery files and their generated `.meshcache` siblings beside the project. Changing a scenery source in place or building with a different Minecraft pack creates a new staged filename.

For a new environment, describe the geometry in the scene's `environment` field. It supports palette layers, rectangular and polygon footprints, ramps, fills and cuts, seeded variation, and asset scatter. Use `ground.at` to plant a subject on the terrain, and `terrain-query` to check surface elevations, occupancy, or bounds before building. The [environment reference](references/environment.md) documents the schema, compilation, limits, and six renderable fixtures.

Use the [native `particle` command](references/production.md#native-block-particles) for block fragments. Require authentic Minecraft block textures, world-axis alignment and zero rotation and spin. Use the reusable `.miparticles` preset. On reopen, rewind to frame 0 and play or advance through frame 1 to regenerate the seeded burst. Verify alignment in the native render after playback and export that frame from Mine-imator.

Retrieve authentic particle textures before considering reconstruction. The installed registry includes **`minecraft/particle/damage`** and `minecraft/particle/heart` extracted from the installed Minecraft 1.20.2 archive. If missing, use the exact source command below, not filesystem searches or reference sampling:

```powershell
node "$skill/scripts/thumbnail.mjs" assets-vanilla 'C:/Users/anonc/Documents/Codex/2026-12-09/thu/Mine-imator-extended/install/Mine-imator/Data/Minecraft/1.20.2.zip' damage
node "$skill/scripts/thumbnail.mjs" assets-get minecraft/particle/damage
```

Use production `blobShadow` for compact vanilla-style contact under dropped weapons/items on flat ground. It uses a cached pure-black radial opacity mask, zero emission, a horizontal non-billboard surface, configurable radii/opacity and disabled object/bodypart casting. `groundZ` must be the actual ground height. Omit blobs for held items; use native casting for directional silhouettes or uneven/elevated surfaces.

The production material uses native hashed alpha plus 2× rendering/downsampling: the low camera in Pig Hearts exposed pale fringes in the older blended pass. This keeps contact shadows dark and reduces stippling. The final PNG and editable project remain 1920×1080. Some fine grain can remain; do not revert to additive/multiply blending. Keep `<project>.revision.json` so the `render` CLI repeats the quality path. Legacy builder/patch/preset workflows remain supported.

## References

- [Object material isolation](references/object-material-isolation.md): Phase 2C.1 native bridge copy-on-write semantics, undo/redo and regression commands.

- [Production CLI, schema, assets, materials and acceptance](references/production.md): first reference for routine edits.
- [Legacy commands, presets and bridge](references/commands.md): existing build/patch/render options.
- [Asset imports and scene inputs](references/inputs.md): development or genuinely new assets only.
- [Foreground rigs and calibration](references/foreground.md): reusable rig schema and asset preparation.
- [Earlier efficiency audit](references/efficiency-audit.md) and [steep-camera blob validation](references/blob-shadows.md): historical evidence; production behavior above supersedes the old blended material at grazing angles.

Report total task wall time separately from the receipt's editing and rendering times. No token savings claims without telemetry. Deliver the verified PNG and editable project with model/texture/terrain dependencies and its revision receipt; omit temporary 2× renders from final packaging.

- [Epic Fight static weapon meshes](references/mesh-import.md) describes mod JAR import, verified meshcache dependencies and Phase 3 framing.
