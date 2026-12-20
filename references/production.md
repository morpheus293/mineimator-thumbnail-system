# Production commands (Method C)

Routine jobs use `thumbnail.mjs`, cached assets, PowerShell 7 (`pwsh`) and the warm Extended bridge. Commands return one JSON result and failures exit nonzero. Revisions preserve the input and require a distinct output project.

## One revision, one structured batch

```powershell
node "$skill/scripts/thumbnail.mjs" doctor
node "$skill/scripts/thumbnail.mjs" inspect INPUT.miproject
node "$skill/scripts/thumbnail.mjs" revise INPUT.miproject EDIT.json OUTPUT.miproject thumbnail.png
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render thumbnail.png -Output foreground.png
```

Set `$skill` to the skill checkout. Use inspected native timeline IDs in `EDIT.json`:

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

Vectors have three finite numbers. Native Z is up; 16 units = one block. For `poseModel` and `replaceItemModel`, use the [model pose reference](model-pose.md).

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

## Asset registry and authentic particle retrieval

```powershell
node "$skill/scripts/thumbnail.mjs" assets-search weapon pointblank
node "$skill/scripts/thumbnail.mjs" assets-get deserteagle
node "$skill/scripts/thumbnail.mjs" assets-cache
node "$skill/scripts/thumbnail.mjs" assets-cache 'C:/path/to/authorized/skill/assets/cache'
node "$skill/scripts/thumbnail.mjs" assets-vanilla 'C:/path/to/installed/1.20.2.zip' damage
node "$skill/scripts/thumbnail.mjs" assets-import 'work/catalog.json'
node "$skill/scripts/thumbnail.mjs" assets-add 'work/asset.json'
```

`assets-cache` reports missing and corrupt registry files. With an authorized source cache root, it restores bytes only from matching content directories after verifying every registered hash for that asset. It leaves unresolved files in the report. The registry is tracked; cache bytes and external sources are local. `assets-get ID` verifies cached bytes and returns paths, provenance, metadata and calibration.

Search returns custom assets and installed-pack selectors (see [scene inputs](inputs.md)). `assets-import` registers prepared model and sprite entries with catalog-relative directories. `assets-add` takes `id`, `texture`, optional `model`, `type`, `tags`, `metadata`, `calibration`, and `provenance`; paths are shell-relative. The model's diffuse filename must match the supplied texture basename. Registration preserves calibration when the same model bytes are registered again.

`assets-vanilla ROOT NAME` checks exact `assets/minecraft/textures/particle/NAME.png`, `minecraft/textures/particle/NAME.png`, or `textures/particle/NAME.png`. ZIP/JAR sources use the first path. Use the authentic `damage.png` and `heart.png` entries for particle textures. Report unavailable sources by ID.

## Validated material and rendering behavior

`assets/materials.json` defines production defaults. `material/blob-shadow` supplies the black radial mask. Production uses a horizontal, non-billboard surface with zero emission, hashed alpha (`alpha_mode=1`) and 2× native rendering with antialiased downsampling. This reduces pale fringes and stippling at grazing angles; some grain can remain. Minecraft texture sampling stays nearest-neighbor.

The editable revision stays at the requested 1920×1080. `thumbnail.mjs render REVISION PNG` reruns the checks and uses the sampling factor from a matching receipt. Keep the receipt with the project for rerenders. The temporary render project is cleaned up and the PNG `.2x.png` is an inspection intermediate. The bridge stays running between exports.

For vanilla-style local contact under dropped objects, use these blobs. For directional silhouettes or elevated/uneven terrain, use native cast shadows. Omit blobs on first-person held items. Ground height must be supplied if it is not zero; the CLI does not raycast terrain.

The [historical Pig Hearts acceptance](method-c-acceptance.md) documents the original `assets/pig-hearts-revision.json` workflow and paired no-blob measurement. See [spatial checks](spatial.md) for preflight and receipt details.

## Native block particles

Run `particle PROJECT ID OPTIONS.json OUTPUT.miproject` with a unique emitter ID. The same fields work in a `revise` operation with `"op":"particle"` and `"id":"burst"`.

```json
{"block":"minecraft:spruce_log","position":[0,0,10],"count":16,"size":[0.8,2.2],"radius":8,"preflight":{"subjects":[{"id":"subject"}]}}
```

Use a native Minecraft block ID with axis-aligned geometry. Position is world X/Y/Z. Size gives the minimum and maximum scaled block side lengths in scene units, and radius sets the spherical spawn region. Count accepts 1 to 256. In a batch revision, place preflight at the revision root.

The command embeds the reusable [Mine-imator preset](../assets/block-particles.miparticles) in the project. Rewind to 0 and play or advance to 1 after opening. The seeded burst regenerates there. Inspect and export that frame in Mine-imator. The production CLI still renders frame 0.
