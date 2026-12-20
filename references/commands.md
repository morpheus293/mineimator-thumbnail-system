# Commands and schemas

Run in the job directory with PowerShell 7 (`pwsh`). `$skill` is the skill checkout. Quote paths with spaces; JSON uses forward slashes or escaped backslashes. For structured edits and asset-cache setup, see [production commands](production.md).

## Native edits

`node "$skill/scripts/thumbnail.mjs" inspect PROJECT.miproject` prints root objects, frame-zero values, camera ID, and resources. Exact IDs are required; names are not unique. Native timeline IDs differ from scene manifest IDs (`hero` becomes `scene_hero`). `inspect` excludes bodyparts to keep output small; the full JSON remains available for an explicit limb edit.

`node "$skill/scripts/thumbnail.mjs" patch INPUT.miproject PATCH.json OUTPUT.miproject`

Patch schema (all fields except `schema` optional):

```json
{
  "schema": 1,
  "preflight":{"subjects":[{"id":"scene_prop"}]},
  "objects": [
    {"id":"t1", "frame":0, "values":{"CAM_FOV":47.5,"POS_Y":-108}},
    {"id":"scene_prop", "castShadow":false, "values":{"ROT_Z":-90}}
  ],
  "project":{"video_width":1920,"video_height":1080},
  "background":{"sunlight_strength":1.33},
  "render":{"render_texture_filtering":false},
  "textures":[{"resource":"res_prop","file":"replacement.png"}]
}
```

Replace example IDs with inspected IDs. Patches with keyframe values, parenting, camera, framing or ground changes require preflight and use frame 0. `values` merges uppercase native fields such as POS_X/Y/Z, ROT_X/Y/Z, SCA_X/Y/Z, ALPHA and CAM_FOV. Use documented fields or fields from working native projects. `parent` accepts a native timeline ID or empty string. Coordinates remain local, so supply the new local transform. Missing parents and cycles fail before writing. `castShadow` applies to the root and its bodyparts.

`textures` replaces a texture resource or a model's diffuse atlas for all instances without changing UVs. Paths resolve relative to PATCH.json. Patch writes content-named assets and preserves unmodified project fields. For per-instance surfaces, use the production `texture` operation.

When patching or revising to a different directory, MIT stages declared local resources, `.mimodel` diffuse/material/normal files (including part and shape overrides), verified mesh bundles and available scenery/terrain caches for current resource names. Missing required files fail with their paths. Scenery caches can regenerate; imported worlds still require the Anvil source. Preview PNGs and unrelated siblings are excluded.

## New scenes and composition presets

```powershell
pwsh -NoProfile -File "$skill/scripts/prepare-assets.ps1" -Manifest 'work/assets.json' -Cache 'work/asset-cache' -Catalog 'work/catalog.json'
node "$skill/scripts/thumbnail.mjs" preset lineup 'work/seed.json' 'work/scene.json'
node "$skill/scripts/thumbnail.mjs" build 'work/scene.json' 'work/catalog.json' 'outputs/Scene/Scene.miproject'
```

Seed example, with asset IDs from your catalog:

```json
{"name":"Display","objects":[{"id":"left","asset":"m1911a1","length":24},{"id":"middle","asset":"m9","length":24},{"id":"right","asset":"glock17","length":24}]}
```

Preset names: `hero`, `lineup`, `first-person`. Presets set camera and default object slots; explicit input values win. Slots beyond the preset's count remain untouched. `lineup` supplies three spaced ground positions. `hero` supplies one central subject. `first-person` requires `firstPersonRigs` from assets/foreground.example.json, supplying the rig's default camera-relative position; calibration and authentic arm/held assets remain explicit. Presets do not extract assets, create fake terrain, or claim a reference match without visual review. `assets/compositions.json` contains the exact editable numbers.

See [scene inputs](inputs.md) and the [native](../assets/native-scene.example.json), [catalog](../assets/scene.example.json) and [foreground rig](../assets/foreground.example.json) examples. `build SCENE.json OUTPUT.miproject` can resolve registered models, meshes and sprites, including rig assets. Explicit catalog entries take precedence.

`build` hashes the scene, selected catalog entries and their files, calibration, scripts, scenery and intersecting Anvil data. Native and scenery builds also record the chosen pack's metadata and archive hashes. Cache hits verify the project and staged files before skipping serialization and copying. Keep current `.meshcache` files beside the project to avoid repeated meshing.

Build output reports `timelineCount`, `constructionMs`, `cacheCheckMs`, and `cacheHit`. Render output reports `projectOpenMs` for project loading and native mesh preparation and `nativeRenderMs` for the bridge export request. With supersampling, the native export time excludes downsampling.

A build with an `environment` also reports `environmentMs` and geometry statistics. Use `terrain-query SCENE.json QUERIES.json` to inspect bounds, surfaces, and occupied cells without an export. See the [environment manifest and query reference](environment.md).

## Rendering

`doctor [PORT]` probes loopback (default TCP 41234) or launches the configured Extended executable with `--bridge --background`, allowing up to 120 seconds for assets to load. Configure `assets/bridge.json` or override the executable with `MINEIMATOR_EXE`. Keep its `Data` assets together and use a single job per bridge.

```powershell
node "$skill/scripts/thumbnail.mjs" render 'outputs/Scene/Scene.miproject' 'outputs/thumbnail.png' 'work/render-options.json'
```

Supply render options with preflight or keep the matching revision receipt beside the project.

```json
{"port":41234,"frame":0,"high_quality":true,"overwrite":false,"preflight":{"subjects":[{"id":"scene_prop"}]}}
```

The client sends `get_status`, `project_open` with `discard:false`, `set_frame` to 0 and `export_image` with hidden objects off. Requests are `{id:1,cmd,args}` plus newline, with `{id:1,ok,result}` or `{id:1,ok,error}` replies. Open/export allow up to 600 seconds. The export must be a PNG at the requested dimensions. Existing outputs require `overwrite:true`.

The local Extended build uses `MINEIMATOR_BRIDGE_PORT` and `MINEIMATOR_BRIDGE_DATA_DIR`. Preserve the `AppHandler.cpp` data-directory override when rebuilding that version. If authorized to export through the GUI, open the exact generated project, select the scene camera, and export the requested resolution with high quality and hidden objects off.

## Image review and benchmarks

```powershell
pwsh -NoProfile -File "$skill/scripts/compare-render.ps1" -Reference 'reference.png' -Render 'outputs/thumbnail.png' -Output 'work/comparison.png'
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render 'outputs/thumbnail.png' -Output 'work/foreground.png'
node "$skill/scripts/benchmark.mjs" 'work/skill-before' 'work/scene.json' 'work/catalog.json' 'outputs/Scene/Scene.miproject' 'outputs/thumbnail.png' 'work/benchmark'
```

Benchmark uses five real before/after builds, byte comparison of generated projects/assets, warm-cache checks, damaged-output recovery, native patch/texture checks, and a socket fixture. `protocol-only.png` is copied by that fixture and is explicitly NOT a rendered after-image. Never use it to claim visual quality or rendering speed. For a live rendering comparison, render the same native project/settings in both workflows to distinct PNGs, compare them with compare-render.ps1, record total elapsed time and actual tool calls, and visually review foreground crops. No token-savings claim is justified without token telemetry.


