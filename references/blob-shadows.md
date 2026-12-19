> Production update: use [Method C revision commands](production.md). The production contact material uses hashed alpha plus supersampling to avoid the pale low-angle blended result. Historical blended validation below remains useful at its tested camera angle.

# Blob contact shadows

Use `blobShadow` for a vanilla-style contact cue under a dropped item/weapon on a flat grass block. Use native casting when the shot needs a directional object silhouette or a shadow across slopes/steps. Do not add ground blobs beneath camera-mounted arms or held weapons. A blob is a flat overlay, not a terrain-conforming decal; position it over a flat patch and keep its footprint inside that patch.

## Per-object preset

```json
{
  "id":"dropped-pistol",
  "asset":"m1911a1",
  "position":[33,-37,1],
  "rotation":[0,0,-90],
  "length":24,
  "blobShadow":{"radius":[14,8],"opacity":0.4,"groundZ":0}
}
```

`blobShadow:true` uses radius `[12,6]`, opacity `.35`, groundZ `0`, heading `0`, bias `.04`. `false` adds no blob. An options object accepts:

| Field | Meaning |
|---|---|
| `radius` | Positive radius or `[radiusX,radiusY]` in world units. These are radii, not diameters. |
| `opacity` | Peak alpha from 0 to 1; start at .35–.4. |
| `groundZ` | World height of the ground top. Used with the object's world X/Y. |
| `position` | Explicit `[worldX,worldY,groundTopZ]`, required for parented/camera-space objects; overrides `groundZ`. |
| `heading` | Ellipse rotation on the ground, in degrees. Never copied from a pitched weapon. |
| `bias` | Small nonnegative lift above ground; default .04 prevents z-fighting. |

Object `castShadow` defaults to false when a blob is present. The builder applies it to all model bodyparts. Explicit true preserves native casting if wanted. A legacy `groundShadows` array remains supported with `position`, `radius`, `opacity`, `heading`, `bias`, and optional `name`; set `castShadow:false` separately on its weapon. Never specify both forms for the same item, which would duplicate the overlay. Blobs are constructed at world level and do not automatically follow subsequent native edits; rebuild the scene manifest after moving the object.

## Verified native material

`scripts/blob-shadow.mjs` exports `blobShadow(options)` and `expandBlobShadows(scene)`. The builder uses these functions for both forms. Native fields were checked against `project_load_timeline`, `project_save_template`, and `enums`: alpha BLEND is 0; shape.face_camera is false. The material uses:

```json
{
  "values":{"EMISSIVE":0,"METALLIC":0,"ROUGHNESS":1,"RGB_MUL":"#000000","MIX_COLOR":"#000000","MIX_PERCENT":1},
  "settings":{"alpha_mode":0,"blend_mode":"normal","shadows":false,"ssao":false,"fog":false,"texture_blur":true,"texture_filtering":false}
}
```

Rotation is `[90,0,heading]` on Mine-imator's native surface. Scaling is `[radiusX/8,1,radiusY/8]`. The RGBA PNG stores black in every RGB channel. Its normalized radial alpha is `1-smoothstep(0,1,r)` for `0<=r<=1`, and zero outside. Stretching the surface produces an ellipse. This replaces the old broad flat alpha center with continuous smooth falloff. Only the procedural shadow mask uses linear sampling; authentic model/terrain textures retain their existing pixel filtering.

The prior pipeline allowed emission and later ad hoc tinted overrides that produced pale surfaces. The shared preset now explicitly fixes the material fields rather than relying on inherited defaults. A native multiply-blend experiment produced a hard opaque oval, so it is intentionally not used. Standard black alpha-over is the tested darkening path. No app shaders, extraction code, converter, bridge, or rig math were changed.

## Reproduce the grass validation without GUI

The minimal seed contains one authentic imported weapon, an imported Minecraft grass terrain selection, a camera, and `blobShadow` options. Existing sources for this machine:

```powershell
$skill='C:/Users/anonc/.agents/skills/mine-imator-thumbnail'
$job='C:/Users/anonc/Documents/Codex/2026-12-09/thu'
node "$skill/scripts/validate-blob-shadow.mjs" "$skill/assets/blob-shadow-validation.example.json" "$job/work/skill-validation/catalog.json" "$job/work/blob-shadow-validation/recheck"
& "$skill/scripts/measure-shadow.ps1" -Control "$job/work/blob-shadow-validation/recheck/control.png" -Renders @("$job/work/blob-shadow-validation/recheck/opacity-02.png","$job/work/blob-shadow-validation/recheck/opacity-04.png","$job/work/blob-shadow-validation/recheck/opacity-065.png") -Output "$job/work/blob-shadow-validation/recheck/pixel-report.json"
```

For another machine, create the same scene shape using its authentic grass selection and weapon catalog; no re-extraction is required when those inputs are already cached. The validator writes four minimal editable projects/PNGs: no-shadow control, opacity .2, .4, .65. It verifies pure-black texture RGB, exact X/Y alpha symmetry, monotonic falloff, native material fields, horizontal/non-billboard placement, and disabled weapon-part casting. It disables wind, AA, AO, reflections, glow, indirect light and native casting only in its isolated validation projects to measure the overlay. Production render settings remain under scene control. The shader is not substituted with a mock.

`measure-shadow.ps1` accepts a pixel `-Box @(x,y,width,height)` for an exposed ground patch inside the ellipse, avoiding the weapon. Its default matches this seed. It checks positive mean luminance loss and increasing darkening across opacity values. Separate native exports exhibit small raster differences; individual darker/brighter pixel counts are retained in the report, and the measurement does not claim exact pixel identity or a zero count of brighter pixels.

On 2026-12-10, the measured ground region darkened 21.46%, 40.01%, 58.87% at .2/.4/.65. All exports were 1920×1080, using the real bridge and zero GUI interaction. The reviewed .4 render shows a soft semitransparent dark ellipse with visible grass texture and no pale rim or emissive appearance. Artifacts: `work/blob-shadow-validation/isolated/opacity-04.png`, `validation.json`, `pixel-report.json`. A separate render with the original scene render settings is `work/blob-shadow-validation/final/opacity-04.png` and was also visually reviewed.


