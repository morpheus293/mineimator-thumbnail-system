> Production update: use [Method C revision commands](production.md). The production contact material uses hashed alpha plus supersampling to avoid the pale low-angle blended result. Historical blended validation below remains useful at its tested camera angle.

# Foreground rigs and contact shadows

Read this for camera-relative props, grip calibration, or deliberate contact shadows. The [rig example](../assets/foreground.example.json) shows the fields in combination.

## Hierarchy and camera space

An object may have an `id` and `parent` that references another object's id. Use `"type":"group"` for a transform without geometry. The id `camera` is reserved for the scene camera. A parent may appear later in the manifest. The builder rejects missing parents, duplicate ids, and cycles. Native hierarchy links persist when the project is opened and saved.

`"space":"camera"` attaches directly to the scene camera. Its position is `[screen right, screen up, forward depth]` in scene units. Positive depth goes into the shot. Rotation uses Mine-imator's local XYZ degrees. Children of other objects use the parent's native coordinates. Moving, rotating, or rolling the camera carries its children. The rendered near plane is one scene unit from the camera, so allow room for the entire model, including its muzzle.

## Reuse the cyan first-person arm

Add `{"id":"arm","asset":"arm.first_person_cyan"}` to a scene's `objects`. The thumbnail CLI loads its model and skin from the installed catalog, parents it to that scene's thumbnail camera, and applies its saved camera-local transform and arm pose.

## Save a calibration once

Save a local calibration JSON and reference it with `"calibrationFile":"calibration.json"` in scene manifests. Its `assets` map is keyed by catalog asset id. Use a stable id for the specific model variant the measurements describe. A scene object's `calibration` can override individual fields.

```json
{
  "schema": 1,
  "assets": {
    "mod-prop": {
      "muzzleDirection": [0, -1, 0],
      "upDirection": [0, 0, 1],
      "gripAnchor": [0, 13, 4.5],
      "correctiveRotation": [0, 0, 0]
    }
  }
}
```

The values above illustrate the format. The bundled example also includes the grip used in the native test with Point Blank 2.2.0's Desert Eagle and its optional attachments omitted. Measure a new calibration when the model changes. All directions and anchor points use Mine-imator model-local XYZ after conversion and origin normalization, before instance scaling. The converter's `metadata.forward` is a sign along model-local Y. An object with `aim` uses that sign when `muzzleDirection` is absent. An explicit direction overrides an incorrect heuristic. For assets without a forward sign, supply a muzzle direction.

`aim.forward` and `aim.up` describe the desired directions in the parent's native coordinates. Their defaults are +Y and +Z. The builder orthogonalizes the axes, then applies `correctiveRotation` in the aligned model basis. Use `rotation` for an uncalibrated placement or `aim` for calibrated placement. With `anchorGrip:true`, an aimed object's position denotes the grip destination rather than the model origin.

## Assemble a first-person rig

A `firstPersonRigs` entry requires `id`, `arm.asset`, `held.asset`, and `handAnchor`. Place the rig with Camera Space coordinates. `arm.position` and `arm.rotation` set its mount pose. `handAnchor` is the hand point in unscaled arm model coordinates. The socket follows the arm mount and respects the arm mesh scale. The held model snaps its calibrated grip to the socket. `held.offset` adjusts the grip destination in socket coordinates. Aim directions on the held item are also socket-local. Move the **arm mount** in the editor to move the hand and held item together.

Set `castShadow` on a renderable object to control native shadow casting, including its model parts. A rig's arm and held item default to off so foreground framing changes don't cast accidental shadows over the set.

## Add local ground shadows

Each `groundShadows` entry takes a world-space ground `position` and a `radius` in scene units. Use one number for a circle or `[radiusX,radiusY]` for an ellipse. Set optional `heading` in Mine-imator degrees, `opacity` from 0 to 1, and a small `bias` above the ground. The shared procedural alpha texture is rendered on a flat surface fixed to the ground plane. Set shadows only on approximately flat blocks and avoid stacking dark contact overlays over already strong native shadows.

Prefer the object-level `blobShadow` shorthand for dropped weapons: it uses the same corrected material and defaults `castShadow` to false for the entire weapon. Explicit `castShadow:true` overrides that default. See [blob shadows](blob-shadows.md) for the schema and programmatic grass validation. Ground shadow surfaces deliberately use linear filtering for their smooth opacity mask; model and terrain textures retain nearest-neighbor filtering.

## Check the finished render

```powershell
pwsh -NoProfile -File "$skill/scripts/inspect-foreground.ps1" -Render "outputs/thumbnail.png" -Output "work/foreground-check.png"
```

The default crops show the right-hand rig and the lower foreground. Pass `-Regions` with a JSON array of up to four `{"name":"Label","box":[x,y,width,height]}` entries in normalized image coordinates for other placements. Check the muzzle side and model roll, then examine the wrist and grip for gaps or interpenetration. Inspect intended frame-edge crops and unintended near-plane clipping separately. Check ground shadows for contact, scale, offset, and spill across block edges. Move the socket or correct calibration before shifting the entire composition.

