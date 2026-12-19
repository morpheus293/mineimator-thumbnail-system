# Spatial alignment and pre-render checks

Call these commands with saved files. Both return JSON and leave the input files and renderer alone.

```powershell
node "$skill/scripts/thumbnail.mjs" spatial-query Scene.miproject queries.json
node "$skill/scripts/thumbnail.mjs" preflight Scene.miproject checks.json
```

## Spatial queries

Supply `{"queries":[...]}` with up to 256 entries. Use a format-34 project to check effective terrain after editing. A scene manifest may supply a top-level `world` or a generated `environment`. The separate `terrain-query` command still supports the original environment-specific API.

| Query | Fields | Result |
|---|---|---|
| `world-to-scene` | `at`, optional `id`, `direction` | Scene point or vector |
| `scene-to-world` | Same fields | Continuous Minecraft point and floored cell, or vector |
| `occupancy` | `at` | `clear`, `blocked` or `unknown` with available cell, block, terrain ID and provenance |
| `support` | `at` | Highest encountered supported terrain surface below a clear point, or a null height with a status |
| `clearance` | `from`, `to` | Segment status and first known terrain blocker when blocked. `uncertainBefore` indicates possible earlier geometry. |

For conversion, choose the scenery timeline ID when there are multiple worlds. Source coordinates are Minecraft `[X,height,Z]`. Bounds are lower-inclusive and upper-exclusive. Put `world` at the scene’s top level. The block scale is 16 scene units.

For an unrotated root with a zero pivot and unit scale, compute the builder point `q = 16 × (x−fromX, z−fromZ, y−fromY)`. The legacy draw transform gives `r = (qY, 16×(toX−fromX)−qX, qZ)`, then the scene adds the scenery translation. The Minecraft positive X, Y and Z directions become scene negative Y, positive Z and positive X. Directions omit translations. A cell center adds 0.5 before conversion. The floor uses a support block’s upper Y boundary. Rotation belongs to the renderer’s legacy transform already.

With the historical bounds `[-439,69,-474]` to `[-429,73,-464]` and translation `[-88,-72,-32]`, the following queries return `[0,0,8]`, solid grass, then air over Z0.

```json
{"queries":[
  {"type":"world-to-scene","at":[-433.5,71.5,-468.5]},
  {"type":"occupancy","at":[0,0,8]},
  {"type":"occupancy","at":[-16,16,8]},
  {"type":"support","at":[-16,16,8]}
]}
```

Imported occupancy and clearance use the selected Anvil cells. Keep the region available. Partial or unclassified blocks, filtered worlds, unavailable chunks, unsupported terrain transforms and external scenery return uncertainty where applicable. The meshcache is a renderer dependency, and these checks do not treat it as evidence of a block’s state or certify that it matches the current region. Generated environments reuse their compiled cuboids. Project queries inspect native block timelines. Native geometry checks model recognized full blocks and their line intersections. Ordinary model and surface timelines are outside the terrain occlusion check.

## Preflight and revision receipts

### Screen queries

Run `node "$skill/scripts/thumbnail.mjs" screen-query Scene.miproject queries.json` on a saved format-34 project with a static camera. A camera-only draft is sufficient. The request is `{"queries":[...]}`. UV uses the full export frame with upper-left origin, independent of preview size. UV outside the frame is valid for intentional crops.

| Type | Fields | Result |
|---|---|---|
| `screen-to-scene` | `uv:[u,v]` and exactly one of `depth`, `planeZ`, or `span:{axis:"height" or "width",units,fraction}` | `status:"ok"` with scene `at`, `cameraPosition:[right,up,depth]`, and camera-forward `depth`. Parallel ground rays and points outside the saved depth range return a failure status. |
| `scene-to-screen` | `points:[[x,y,z],...]` in scene XYZ | `samples` with UV, forward depth and clip status, plus unclamped UV bounds for samples within the depth range. |

`depth` is measured along camera forward. `planeZ` is a flat world height. `span` matches an extent parallel to the image plane at the anchor depth, using its length in scene units and fraction of the full frame along the selected axis. Treat an angled or deep object's span solution as an estimate. Reproject its meaningful landmarks or use the existing mesh preflight to check actual projected dimensions. Check terrain support and visibility separately. When positioning an existing child, respect parent-local transforms and use the anchor operation only when camera parenting is intended.

Use `at` for a free-standing scene anchor. Pass `cameraPosition` directly to `placeCamera` or a camera-space build position only when the camera and its ancestors have unit scale. Projection normalizes the camera axes while child placement inherits their scales.

### Render preflight

```json
{
  "requireNativeDimensions": true,
  "subjects": [
    {"id":"scene_murasama","requireAir":true,"requireVisible":true,"margin":10},
    {"id":"scene_arm","allowCrop":true}
  ]
}
```

Use either `id` for a frame-zero object origin or `at` for a scene point. Specify `offsets` from that origin in scene XYZ to check more points, including known opaque sprite tips. The default offset set contains just the origin. Output includes sample pixels, depth, clipping, terrain visibility and the projected sample bounds. The CLI uses the saved camera, vertical FOV and render aspect ratio. `near` and `far` can override the format-34 defaults for a check. A margin is measured in pixels. Allowed crop covers the frame edge and margin. Near/far and behind-camera samples still fail the framing check.

Terrain proportion checks include repeated native blocks and scenery. Inspect `terrain` for distortion warnings. `requireNativeDimensions` makes those findings blocking and `allowDistortedTerrain` accepts intentionally stylized timeline IDs. Standalone `preflight` returns `ok:false` for a completed check with unmet requirements.

Terrain, camera, framing and subject edits require a top-level `preflight` with at least one subject, even when there is no PNG. This includes spatial `patch` edits and single-operation aliases. Choose subjects and requirements relevant to the edit. Failed checks stop before writing output files or contacting the renderer. Standalone `render` reruns the checks from explicit render options or a receipt whose project hash matches the saved file. Production uses frame 0 and the saved clipping planes. Use the standalone diagnostic command to explore alternate clipping planes.

Imported cache names depend on the selected bounds, filters and intersecting Anvil file contents. A render of a project with an older cache reference opens a temporary sibling with the current name. The original project and old caches stay in place. Keep the region files available and stable during export so freshness can be checked.

Use named fields in `revise` transforms, such as `position`, `rotation` and `scale`. Raw keyframe `values` belong to `patch`. The revision receipt includes the input and output project hashes, operation records, preflight request and result, intended supersampling and whether rendering ran. A project-only blob revision retains 2× sampling for a later `render`; an explicit render setting can select 1×.

Review the exported image and foreground crop for whole-silhouette clearance, lighting and texture. Sample clearance does not certify transparent edges, intervening props, partial blocks or effects that the renderer adds.

## Tests

Run `node --test "$skill/tests/*.test.mjs"`. Set `MURASAMA_RUN` to the original Murasama workspace root to include the saved-project replays. The historical replays read the original artifacts and verify the production CLI without opening the renderer.
