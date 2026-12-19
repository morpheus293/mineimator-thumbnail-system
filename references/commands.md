> Production update: use [Method C revision commands](production.md). The production contact material uses hashed alpha plus supersampling to avoid the pale low-angle blended result. Historical blended validation below remains useful at its tested camera angle.

# Commands and schemas

Run in the job directory using PowerShell 7 (`pwsh`), not CMD. Paths with spaces must be quoted. `$skill` is the installed skill directory. No npm packages are required. JSON uses forward slashes or escaped backslashes. CLI functions are also exported from `scripts/thumbnail.mjs` for batch callers.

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

`textures` replaces a texture resource or the diffuse texture of a model resource, affecting every instance of that resource. It does not alter UV layout. Paths resolve relative to PATCH.json. New content-named model and PNG files preserve the originals. For per-instance textures, use a separate catalog asset and scene object when assembling. Patch preserves all unmodified JSON fields and copies sibling model/PNG/material/scenery caches to a different output directory. Use a distinct output directory for revisions. External resource paths remain external; do not claim these projects are portable until external dependencies have been packaged.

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

Scene schema and asset options are in [inputs.md](inputs.md). Run `build SCENE.json OUTPUT.miproject` for a native-only scene, or include the catalog argument for scenes that use catalog assets. See [native-scene.example.json](../assets/native-scene.example.json), [scene.example.json](../assets/scene.example.json), and [foreground.example.json](../assets/foreground.example.json). Use `firstPersonRigs` with calibrated grip anchors instead of hand-authoring separate arm and weapon transforms. Ground shadows use `groundShadows`, with `castShadow:false` on the corresponding gun. Ground shadow surfaces never face the camera.

`build` hashes the scene, catalog, calibration, scripts, asset bytes and intersecting Anvil file contents. For native objects and file-based scenery, the receipt records the chosen renderer pack and hashes its metadata and archive. Unchanged builds verify staged dependencies and skip serialization and copying. Keep current `.meshcache` files beside the project to avoid repeated meshing. See the [terrain example](../assets/terrain.example.json) and [scenery example](../assets/scenery.example.json).

Build output reports `timelineCount`, `constructionMs`, `cacheCheckMs`, and `cacheHit`. Render output reports `projectOpenMs` for project loading and native mesh preparation and `nativeRenderMs` for the bridge export request. With supersampling, the native export time excludes downsampling.

A build with an `environment` also reports `environmentMs` and geometry statistics. Use `terrain-query SCENE.json QUERIES.json` to inspect bounds, surfaces, and occupied cells without an export. See the [environment manifest and query reference](environment.md).

## Rendering

`doctor [PORT]` probes loopback 127.0.0.1, default TCP port 41234. If needed, it starts the compiled Extended executable from `assets/bridge.json` with `--bridge --background`, waits up to 120 seconds for assets to load, and reports readiness. It sets `MINEIMATOR_BRIDGE_DATA_DIR` to the configured workspace location, so the app can create its temporary files without access to the roaming profile. This is the Extended native NDJSON bridge, not a Minecraft server MCP or stock Mine-imator CLI. The MCP plugin need not be installed to use this socket client.

```powershell
node "$skill/scripts/thumbnail.mjs" render 'outputs/Scene/Scene.miproject' 'outputs/thumbnail.png' 'work/render-options.json'
```

Supply render options with preflight or keep the matching revision receipt beside the project.

```json
{"port":41234,"frame":0,"high_quality":true,"overwrite":false,"preflight":{"subjects":[{"id":"scene_prop"}]}}
```

The client sends four requests in order: `get_status {}`, `project_open {path:absolute,discard:false}`, `set_frame {frame:0}`, `export_image {path:absolute,overwrite:false,high_quality:true,include_hidden:false,remove_background:false}`. Requests are `{id:1,cmd:string,args:object}` plus newline. Responses are `{id:1,ok:true,result:{...}}` or `{id:1,ok:false,error:{code,message}}`. Open/export wait up to 600 seconds; short commands up to 3 seconds. The bridge replies after load/export completes. PNG signature and requested dimensions are checked before success. Run long shell calls asynchronously and report progress; do not block conversational updates for ten minutes. No destructive discard or automatic retry loop is used.

A compatible Extended build supports `--bridge --background`, `MINEIMATOR_BRIDGE_PORT`, and this local build's `MINEIMATOR_BRIDGE_DATA_DIR` override. The compiled executable is installed separately from stock Mine-imator at the path in `assets/bridge.json`. Its user activation was copied locally into the separate install, so exports have no watermark. On 2026-12-10, a real 1920 × 1080 Pig Hearts export took 2.4–2.6 seconds with the renderer running. A single `render` invocation with Extended closed started it, waited for assets, opened the project, and wrote `work/bridge-validation/Pig-Hearts-cold-render.png` in 13.0 seconds. Both used zero GUI interaction. Reconfigure `assets/bridge.json` if the checkout moves. Startup handles a bounded number of transient connection resets while a previous process exits. Do not launch multiple concurrent jobs against the same port: the app has one open project.

For the existing Pig Hearts project, put `{"preflight":{"subjects":[{"id":"t15"}]}}` in `work/pig-hearts-render.json` and run the following command.

```powershell
node 'C:/Users/anonc/.agents/skills/mine-imator-thumbnail/scripts/thumbnail.mjs' render 'C:/Users/anonc/Documents/Codex/2026-12-09/thu/outputs/Pig Hearts Rebuild/Pig Hearts Rebuild.miproject' 'C:/Users/anonc/Documents/Codex/2026-12-09/thu/outputs/pig-hearts-new.png' 'work/pig-hearts-render.json'
```

The output must not already exist unless `overwrite:true` is supplied in the options file. Keep the installed folder and its `Data` assets together. Rebuilding from upstream requires preserving the local `AppHandler.cpp` data-directory override; the unmodified upstream executable does not read `MINEIMATOR_BRIDGE_DATA_DIR`. Build logs are retained in the job's `work/mineimator-build-deps` folder.

If the installed bridge cannot start or export, computer use remains a fallback for native open/export: open the exact generated project (avoid an already loaded stale copy), choose the scene camera, Render > Render image, FHD 1920×1080, high quality checked, hidden objects off, save the exact requested PNG. Inspect the saved file, not the dimmed modal background. No repeated editing of transforms through the UI.

## Image review and benchmarks

```powershell
pwsh -NoProfile -File "$skill/scripts/compare-render.ps1" -Reference 'reference.png' -Render 'outputs/thumbnail.png' -Output 'work/comparison.png'
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render 'outputs/thumbnail.png' -Output 'work/foreground.png'
node "$skill/scripts/benchmark.mjs" 'work/skill-before' 'work/scene.json' 'work/catalog.json' 'outputs/Scene/Scene.miproject' 'outputs/thumbnail.png' 'work/benchmark'
```

Benchmark uses five real before/after builds, byte comparison of generated projects/assets, warm-cache checks, damaged-output recovery, native patch/texture checks, and a socket fixture. `protocol-only.png` is copied by that fixture and is explicitly NOT a rendered after-image. Never use it to claim visual quality or rendering speed. For a live rendering comparison, render the same native project/settings in both workflows to distinct PNGs, compare them with compare-render.ps1, record total elapsed time and actual tool calls, and visually review foreground crops. No token-savings claim is justified without token telemetry.


