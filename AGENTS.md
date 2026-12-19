# MIT engineering instructions

## Entry points and scope

- `scripts/thumbnail.mjs` is the Node ESM CLI. Keep Method C: read and validate the format-34 project, apply a batch of structured operations, preflight, write a distinct project, then export frame 0 through the existing native Extended bridge. `scripts/production.mjs` owns `revise`, operation validation and receipts. No direct natural-language parser is present.
- Use `preflight.mjs` for screen projection, subject checks, occupancy/visibility and clipping; `model-geometry.mjs` for ordinary cuboids; `spatial.mjs` for terrain and specialized meshcache; `native-transform.mjs` for verified transform chains; `model-pose.mjs` and `replace-model.mjs` for supported edits.
- Use existing `build-project.mjs`, registry and renderer helpers. Keep source files, unrelated project fields and asset bytes intact. Never bypass unsaved-work, overwrite, Native HUD authenticity, frame-zero or version protections. Do not renumber a project format or substitute an incompatible one silently.

## Native transform conventions

- Runtime scene coordinates are Z-up. Camera-local +Y is forward, −X is screen right and +Z is up. Screen pixels are top-left origin, and FOV is vertical. Decode native model vectors and serialized pivot tuples from file `[x,y,z]` to runtime `[x,z,y]` once. Timeline `POS_*` and other named transform fields already use runtime axes.
- For column vectors, native Euler serialization evaluates `Rz(-z) · Rx(-x) · Ry(-y)`. Compose rotations with matrices and convert at the serialization boundary. Rotation fields are not interchangeable with local, world or camera axis-angle rotations.
- Keep world/pivot-position and render matrices distinct. The latter subtracts the resolved pivot before applying the linear transform. Resolve template versus custom pivots, part position/rotation, ancestor matrices, `inherit.rot_point`, and resize or inherited scale. For normal chaining, compose parent and local affine matrices. Resize normalizes ancestor basis columns for the linear part and reapplies component scales, with the full position chain retained. Native bodypart creation uses `scale_resize:false`. Derive face normals from transformed tangents under nonuniform scale.
- Use native source `value_get_point3D`, `tl_update_rot_point`, `tl_update_matrix` and `tl_new_part` to resolve uncertain cases. Account for unsupported advanced geometry and transforms explicitly. Current editable pose and replacement paths require static roots with positive uniform scale. An evaluable geometry chain does not imply the pose solver can edit it.

## Acceptance and regressions

- For whole-object framing, require cuboid or mesh samples and explicitly test near/far and frame clipping. A pivot or offset probe is partial coverage. Target center error ≤0.5 percentage points per axis, height error ≤1 point, inclination error ≤2°, controlled 4K landmark error ≤2 px, no unintended crop, and no unrelated modifications.
- Calibrate directed grip-to-tip axis, front/edge normals and an off-axis landmark. Confirm correct front and edge identity, declared side exposure, perspective and foreshortening. The production exposure value is angular, not a raster-area measurement. A matching box and diagonal are insufficient. State interpretation choices for ambiguous references.
- Add focused regressions for clipped tips with in-frame pivots, wrong twist, reversed front, wrong edge, bad pivot compensation, and rotated/nonuniform scale chains when affected. Preserve working calibrated grip workflows and compare unchanged source/project fields. Count meaningful failures and explicit skips.
- Verify geometric claims independently with native PNG masks or asymmetric color-coded fixtures. Record command execution, export, geometric checks and raster verification separately. Retain fixture inputs, expected tolerances and numerical outputs. Use the exact fixture variant and renderer version for regression comparisons.

## Blockbench and import

- `scripts/convert-bedrock.mjs` consumes a Bedrock JSON/PNG manifest through the preparation workflow. It supports cuboids, pivots, rotated/nested bones, box and per-face UVs and nearest-neighbor atlas remapping. It cannot generically import arbitrary `.bbmodel` meshes, authored animation, rotated face UVs, or material layers.
- For the historical Claymore, an authored cuboid-only Blockbench asset was converted through a separately verified per-face-to-box-UV atlas conversion and native export. The bundled `.bbmodel`, atlas and `.mimodel` are fixtures. Retain their provenance and validate the native result before generalizing. See [inputs](references/inputs.md) and [mesh import](references/mesh-import.md) for distinct routes.

## Efficient execution

- Read the handoff, file index and relevant functions. Use targeted searches and summarize JSON receipts by selected fields. Do not dump one-line scene, asset, mesh or image data into model context.
- Inspect once, batch operations, fit in project space, and make one comparison export when the geometry passes. Keep the bridge warm. Use saved receipts, crops and a small visual preview before commissioning another full render.
- Run affected tests and prerequisite native fixtures when behavior changes. Reuse established evidence for documentation-only work. Count commands, renders and elapsed time under comparable conditions. Keep caches, executable binaries, credentials, redundant outputs and oversized intermediates out of Git.

