# Cuboid model positioning and replacement

Translate natural-language scene edits into a schema-1 revision. Resolve an exact timeline ID with `inspect` and use the native frame-0 Method C export. Read semantic calibration from the asset or author it from its geometry. Use the supplied numeric target when a reference image leaves a pose ambiguous. Do not assign a front or edge from a bounding box alone.

## Pose commands

- “Position the Claymore at 61% horizontal center and 50% vertical center, occupying 74% of image height.” Set `center:[0.61,0.50]` and `height:0.74`.
- “Rotate the Claymore to a projected inclination of 60 degrees.” Set `inclination:60`.
- “Twist the Claymore 20 degrees around its longitudinal axis while preserving center and inclination.” Set `twist:20` with the same calibration. Reverse it with `twist:-20`.
- Use `frontTilt` for a signed rotation about the calibrated edge axis. Use `rotation:{space:"local"|"world"|"camera", axis:[…], degrees:…}` for a right-handed axis-angle adjustment. The camera components are screen right, up and forward.
- “Replace the original item with its thicker model while preserving pose.” Use `replaceItemModel` with corresponding grip, tip and off-axis guard points. Use the atlas shipped with the replacement model. Thickness is controlled by the authored model and the fitted uniform scale.

`poseModel` also accepts several targets together. Unspecified center and height are preserved. Twist and front tilt preserve the measured inclination unless the revision supplies an explicit inclination. Image coordinates are normalized from the top-left. Inclination is directed from grip to tip, with rightward horizontal as 0° and up as +90°. Calibration uses unpivoted native `[X,Y,Z]` vectors. Map model file arrays `[x,y,z]` to `[x,z,y]` once. Supply `grip`, `tip`, `front` and `edge`, plus optional `guard`. The grip-to-tip axis and both normals must be mutually orthogonal.

```json
{
  "schema": 1,
  "size": [3840, 2160],
  "operations": [{
    "op": "poseModel",
    "id": "scene_claymore",
    "calibration": {
      "grip": [-1, -1, -15],
      "tip": [-31, -1, 15],
      "guard": [-8, -1, -6],
      "front": [0, -1, 0],
      "edge": [1, 0, 1]
    },
    "center": [0.61, 0.50],
    "height": 0.74,
    "inclination": 60
  }],
  "preflight": {"subjects": [{"id": "scene_claymore", "requireGeometry": true}]}
}
```

For explicit orientation acceptance, add `expect` to the operation or add `orientation:{calibration,expect}` to the preflight subject. Supported checks are `center`, `height`, `inclination`, `twist`, `frontFace` (front or back), `edgeFace` (edge or opposite), `edgeExposure:[min,max]` and `landmarks:{grip:[pixelX,pixelY],tip:[pixelX,pixelY],guard:[pixelX,pixelY]}`. All fields are strictly validated; null, malformed or unknown fields are errors. Solver-supplied center, height and an explicit inclination always take precedence over `expect` values. The reported exposure measures the magnitude of the dot product of the face normal and mid-axis view direction. It is a geometric facing measurement. Native raster area, external occlusion and which individual polygons are visible require rendered verification.

`replaceItemModel` takes `model` (path relative to the input project or absolute), `source:{grip,tip,guard}`, `target:{grip,tip,guard}` and optional `landmarkTolerancePx` (default 2). Confirm point correspondence before applying the swap. The replacement needs a valid `texture_size` and a sibling PNG atlas matching its internal texture name; part-level `texture`, `texture_material` and `texture_normal` overrides are rejected as unsupported single-atlas replacements. Run with a fresh revision project and PNG path.

Frame-0 evaluation follows native keyframe resolution: the last keyframe at or before frame 0, otherwise the first future keyframe, overlaid on `default_values`. Model cuboid evaluation rejects part bend objects, non-default shape bend disable flags, camera-facing shapes, non-block shapes and non-finite inflate. Static-root pose and replacement edits also reject animated child bodypart timelines. With semantic calibration, every model part must share the root render transform; child custom pivots, unused `inherit.rot_point:false` divergence, child rotations or authored part translations/scales that change the transform are rejected rather than measured with a root-only mapping.

## Verification and limits

Preflight reports cuboid or mesh coverage, surviving projected bounds, near-plane crossing, and whole-object framing. An unsupported object or intentional offset probe can be sampled at a point. Set `requireGeometry:true` to reject that fallback. `allowCrop:true` allows frame crop but leaves `wholeObjectInFrame:false`. This is used for the already-cropped lower Pig Hearts subject.

The new solver edits frame-0 root models at positive uniform scale. Static model geometry evaluation also covers ordinary cuboid part hierarchies, custom pivots, rotated and nonuniformly scaled ancestors, and resize versus inherited scaling. IK, inherited poses, animated cameras, paths, non-cuboid shapes and model-specific advanced geometry are outside this verified path. Replacement currently handles a static, root-level extruded item and an ordinary single-atlas model. Asset-specific guard and blade landmarks are required. An ambiguous screenshot can support a chosen front or edge assumption, with the assumption recorded in the receipt or brief.

Edit, export, geometry and visual verification are distinct receipt fields. The production export records visual verification as pending. Use an independent PNG mask or color-coded marker comparison to record native raster acceptance. Verify the final full scene separately when geometry can be obscured by another object.

