# Production commands (Method C)

Routine jobs use `thumbnail.mjs`, frame zero, cached assets and the existing background render bridge. All commands return one JSON result, fail nonzero, preserve the input project and require a distinct output project. No npm packages. PowerShell 7 is required for the existing inspection/conversion helpers; the new extraction/downsample helpers also work with Windows PowerShell 5.1.

## One revision, one structured batch

```powershell
$skill='C:/Users/anonc/.agents/skills/mine-imator-thumbnail'
node "$skill/scripts/thumbnail.mjs" doctor
node "$skill/scripts/thumbnail.mjs" inspect 'outputs/Pig Hearts Rebuild/Pig Hearts Rebuild.miproject'
node "$skill/scripts/thumbnail.mjs" revise 'outputs/Pig Hearts Rebuild/Pig Hearts Rebuild.miproject' "$skill/assets/pig-hearts-revision.json" 'outputs/Pig Hearts Revised/Scene.miproject' 'outputs/Pig Hearts Revised/thumbnail.png'
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render 'outputs/Pig Hearts Revised/thumbnail.png' -Output 'work/foreground.png'
```

Run in `C:/Users/anonc/Documents/Codex/2026-12-09/thu` for this installed working example. Use fresh output paths. `assets/pig-hearts-revision.json` contains the exact nine operations validated on this scene. IDs are scene-specific. For other projects, inspect once and replace IDs in a JSON file; do not generate a custom Node script.

General spec:

```json
{
  "schema":1,
  "size":[1920,1080],
  "preflight":{"subjects":[{"id":"t15"},{"id":"t138","allowCrop":true}]},
  "operations":[
    {"op":"orientWeapon","id":"t138","asset":"deserteagle","viewAim":{"side":"left","slopeDegrees":22.5,"depthRatio":1.7}},
    {"op":"texture","resource":"res_heart","asset":"minecraft/particle/damage"},
    {"op":"blobShadow","id":"t15","shadow":"t146","radius":[8,4],"opacity":0.42,"groundZ":0}
  ]
}
```

Omitting `PNG` saves the editable project. Spatial edits and renders require preflight with at least one subject. Render options support frame 0, `high_quality`, `overwrite`, `port` and `supersampling:1|2`. `overwriteProject:true` explicitly permits replacing the revision project. Keep the bridge's unsaved-work guard. Unknown operation fields and failed checks stop before output writes. Receipts record project hashes, check results, operation results and stage times.

## Operations and anchors

All vectors have three finite numbers. Native Z is up; 16 units = one block. `id` is an inspected native timeline ID. Existing fields and terrain caches are preserved.

| op | Parameters and behavior |
|---|---|
| `orientWeapon` | `asset` names a calibrated registry asset. Exactly one of `viewAim`, `target` (object ID), `forward` (world direction), `rotation` (absolute local XYZ degrees), or `rotationDelta` (local XYZ degrees). `up` overrides world up. Optional `targetAnchor` is target model-local XYZ. |
| `placeCamera` | `position:[screenRight,screenUp,forwardDepth]`, optional `rotation` (camera-local XYZ) and `anchor` (model-local point). Attaches the object to the render camera and places the anchor at the requested position. Do not apply it to the render camera itself. |
| `blobShadow` | Weapon/item `id`; optional existing surface ID `shadow`. Without it creates/reuses `blob_<id>`. `radius` is a number or `[radiusX,radiusY]` in scene units, `opacity` 0–1, `heading` world Z degrees, `groundZ` actual ground height (default 0), `bias` default .04. `position:[worldX,worldY,worldZ]` overrides automatic ground location. Cast shadows disabled on object and bodyparts; explicit `castShadow:true` overrides. |
| `texture` | `asset` registry texture ID and either `resource` (existing texture resource, all instances), or `id` (one surface object; clones its shared template). Authentic texture bytes copied unchanged. Use legacy `patch` for model diffuse texture replacement. |
| `transform` | `position`, `rotation`, `scale` in native parent-local XYZ. Camera objects can be moved this way. For held items, prefer `orientWeapon` so the grip is preserved. |
| `castShadow` | `id`, `enabled:true|false`; applies to root and all its bodyparts. |

`orientWeapon` preserves the existing **world grip point** automatically while computing the model origin. To snap to a player's hand, supply `gripObject` (arm timeline ID) and `handAnchor` (arm model-local point). Alternatively use `gripWorld` or `gripCamera:[right,up,depth]`; choose only one destination. `viewAim` sets the projected barrel angle, then solves the grip and barrel anchors iteratively inside the CLI. `depthRatio` controls foreshortening: larger values point further into the scene, exposing the rear; start 1.7. Positive slope is upward, side defaults left. The calculation uses a saved `barrelAnchor`, falling back to `gripAnchor` if absent; an uncalibrated barrel may need one visual refinement. No hand calculation is required.

Calibration fields: `muzzleDirection`, `upDirection`, `gripAnchor`, `barrelAnchor` (a point on the barrel centerline), `correctiveRotation`, all in converted model-local coordinates. Registry metadata `forward:1|-1` is used when muzzleDirection is absent. Per-operation `calibration` overrides saved fields. An uncalibrated grip is refused; select a calibrated model or prepare calibration in development mode. Nested normal transform chains are supported. Aimed objects require uniform parent scales; disabled transform inheritance or zero scales fail rather than silently misaligning. Camera placement moves one object; to move an arm and gun together, place their shared rig/group from the existing `firstPersonRigs` builder.

Single-operation aliases use a JSON options file containing just the corresponding operation parameters (without `op` or `id`):

```powershell
node "$skill/scripts/thumbnail.mjs" orient PROJECT.miproject t138 pose.json REVISION.miproject thumbnail.png
node "$skill/scripts/thumbnail.mjs" place-camera PROJECT.miproject t138 camera-position.json REVISION.miproject
node "$skill/scripts/thumbnail.mjs" blob PROJECT.miproject t15 blob-options.json REVISION.miproject
node "$skill/scripts/thumbnail.mjs" texture PROJECT.miproject t11 texture-options.json REVISION.miproject
```

Examples: `pose.json` = `{"asset":"deserteagle","viewAim":{"side":"left","slopeDegrees":22.5,"depthRatio":1.7}}`; camera position = `{"position":[25,-12,32],"anchor":[0,10,1.5]}`; blob = `{"radius":[8,4],"opacity":0.42,"groundZ":0}`; texture = `{"asset":"minecraft/particle/damage"}`.

## Asset registry and authentic particle retrieval

```powershell
node "$skill/scripts/thumbnail.mjs" assets-search weapon pointblank
node "$skill/scripts/thumbnail.mjs" assets-search particle damage
node "$skill/scripts/thumbnail.mjs" assets-get deserteagle
node "$skill/scripts/thumbnail.mjs" assets-get minecraft/particle/damage
# Exact source, no recursive search. Also accepts an extracted asset root or Minecraft client .jar.
node "$skill/scripts/thumbnail.mjs" assets-vanilla 'C:/Users/anonc/Documents/Codex/2026-12-09/thu/Mine-imator-extended/install/Mine-imator/Data/Minecraft/1.20.2.zip' damage
node "$skill/scripts/thumbnail.mjs" assets-import 'work/catalog.json'
node "$skill/scripts/thumbnail.mjs" assets-add 'work/asset.json'
```

Search returns custom registry entries and native selectors from the renderer's vanilla pack. Use a native selector in a new scene or pass an array to `assets-get --native SELECTORS.json` for variant details and exact texture retrieval. See [scene inputs](inputs.md). The existing `assets-get ID` verifies registered cache hashes and returns paths, provenance, metadata and calibration. `assets-import` registers an existing prepared catalog. `assets-add` takes `id`, `texture` path, optional `model`, `tags`, `metadata`, `calibration`, and `provenance`. Paths are relative to the shell working directory. A registered model's texture filename must match the supplied texture basename. Registration validates PNG headers and model parts, caches content by hash, and preserves calibration when the same model bytes are registered again.

For particles, `assets-vanilla ROOT NAME` first checks exact `assets/minecraft/textures/particle/NAME.png`, `minecraft/textures/particle/NAME.png`, or `textures/particle/NAME.png`; archives use the exact first entry path. No installed source? Report the missing source and request its path. **Retrieve `damage.png` before trying to redraw depleted hearts.** Never use the reference-sampled benchmark fixture in production. Installed registry includes authentic Minecraft 1.20.2 heart/damage textures, pig, Steve arm, seven authentic converted gun variants and a calibrated original Desert Eagle. New mod extraction remains `prepare-assets.ps1`, then `assets-import`.

## Validated material and rendering behavior

`assets/materials.json` caches the production blob defaults; `material/blob-shadow` is the hash-validated black radial alpha texture. Blob material keeps zero emission, neutral black, normal blend mode and a horizontal non-billboard surface. At Pig Hearts' low camera angle, the native blended transparency pass produced pale fringes despite those settings. Production blobs therefore use native **hashed alpha (alpha_mode=1)** plus a **2× native render followed by antialiased downsampling**. This avoids the pale blended result and reduces alpha stippling. It is coverage transparency rather than the legacy alpha_mode=0 blend. Texture lookup for Minecraft assets remains nearest-neighbor; final antialias downsampling only combines rendered pixels. Some fine stochastic grain remains at close inspection. Legacy build/preset/patch behavior and the earlier steep-camera blended material are retained.

The editable revision stays at the requested 1920×1080. `thumbnail.mjs render REVISION PNG` reruns the checks and uses the sampling factor from a matching receipt. Keep the receipt with the project for rerenders. The temporary render project is cleaned up and the PNG `.2x.png` is an inspection intermediate. The bridge stays running between exports.

For vanilla-style local contact under dropped objects, use these blobs. For directional silhouettes or elevated/uneven terrain, use native cast shadows. Omit blobs on first-person held items. Ground height must be supplied if it is not zero; the CLI does not raycast terrain.

## Acceptance and timing

The Pig Hearts revision was generated by one `revise` command: authentic damage texture, rear three-quarter held gun at projected 22.5°, zero measured world grip error, seven dark horizontal blobs and dropped-weapon bodypart shadows off. Camera, pig, terrain, arm, particle transforms and native render settings were structurally unchanged. A paired no-blob control measured 33.17% lower mean luminance in the tested contact region: 1,200 darker pixels, zero lighter pixels. The final 1920×1080 output was visually checked with no watermark. Reproduction/validation evidence is in the job folder `work/method-c-development`; source benchmark is `work/edit-method-benchmark/REPORT.md`.

The receipt distinguishes editing, dependency copying, serialization/write, rendering/downsampling and command total. These are software timings. Skill development, troubleshooting, LLM reasoning, tool waits, inspection and reporting belong to total task wall time and must be reported separately. Do not claim token savings without telemetry or that Luna itself was tested unless it was actually invoked. The acceptance smoke test is the documented one-command workflow; no model-specific run was performed in this session.
## Spatial checks

Use [spatial alignment and preflight](spatial.md) for command syntax, supported geometry, revision checks and receipt fields.


### Native block particles

Run `particle PROJECT ID OPTIONS.json OUTPUT.miproject` with a unique emitter ID. The same fields work in a `revise` operation with `"op":"particle"` and `"id":"burst"`.

```json
{"block":"minecraft:spruce_log","position":[0,0,10],"count":16,"size":[0.8,2.2],"radius":8,"preflight":{"subjects":[{"id":"subject"}]}}
```

Use a native Minecraft block ID with axis-aligned geometry. Position is world X/Y/Z. Size gives the minimum and maximum scaled block side lengths in scene units, and radius sets the spherical spawn region. Count accepts 1 to 256. In a batch revision, place preflight at the revision root.

The command embeds the reusable [Mine-imator preset](../assets/block-particles.miparticles) in the project. Rewind to 0 and play or advance to 1 after opening. The seeded burst regenerates there. Inspect and export that frame in Mine-imator. The production CLI still renders frame 0.
